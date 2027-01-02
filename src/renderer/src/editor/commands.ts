import { indentLess, indentMore } from '@codemirror/commands'
import { deleteMarkupBackward, insertNewlineContinueMarkupCommand, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { EditorSelection, type ChangeSet, type ChangeSpec, type EditorState, type SelectionRange, type StateCommand, type Transaction } from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { htmlRegions } from './html'
import { itemAbove, itemAt, nest, parse, renumber, sibling, unnest, type Item } from './lists'

/** What the keys do while writing markdown. */

type Dispatch = (tr: Transaction) => void

const inCode = (state: EditorState, pos: number): boolean => {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'HTMLBlock') return true
  }
  // An empty line in the middle of some HTML is not part of it in markdown, but it is to whoever is typing there.
  return !state.doc.lineAt(pos).text.trim() && htmlRegions(state).some(({ from, to }) => from <= pos && to >= pos)
}

const TASK = /^\[[ xX]\][ \t]?/

/** The list item whose marker is on the cursor's line. */
function itemOnLine(state: EditorState, pos: number): Item | null {
  const line = state.doc.lineAt(pos)
  // Most lines aren't in a list, and reading the whole post for each of them would be a waste.
  if (!/^[\s>]*(?:[-+*]|\d+[.)])(?:\s|$)/.test(line.text)) return null
  let found: SyntaxNode | null = null
  parse(state.doc).iterate({
    from: line.from,
    to: line.to,
    enter({ name, node }) {
      if (name === 'ListItem' && node.from >= line.from) found = node
    },
  })
  return found && itemAt(state.doc, found)
}

function restructure(state: EditorState, dispatch: Dispatch, changes: ChangeSet, userEvent = 'input'): void {
  // Moving an item isn't deleting any writing, so this works with deleting off as well.
  if (!changes.empty) dispatch(state.update({ changes, selection: state.selection.map(changes, 1), scrollIntoView: true, userEvent }))
}

/** Tab: deeper in a list, an indent in code, and nothing elsewhere, as leading spaces turn a paragraph into code. */
export const indent: StateCommand = ({ state, dispatch }) => {
  const { from, to } = state.selection.main
  if (inCode(state, from)) return indentMore({ state, dispatch })
  const changes = nest(state.doc, from, to)
  if (changes) restructure(state, dispatch, changes)
  return true
}

export const outdent: StateCommand = ({ state, dispatch }) => {
  const { from, to } = state.selection.main
  const changes = inCode(state, from) ? null : unnest(state.doc, from, to)
  // Outside a list this clears spaces that were pasted in or typed by hand.
  if (!changes) return indentLess({ state, dispatch }) || true
  restructure(state, dispatch, changes)
  return true
}

/** Turns the cursor's line into plain text, with the blank lines markdown needs to keep it apart from its neighbours. */
function leaveBlock(state: EditorState, dispatch: Dispatch, quote = ''): void {
  const { doc } = state
  const line = doc.lineAt(state.selection.main.head)
  const gapBefore = line.number > 1 && /[^\s>]/.test(doc.line(line.number - 1).text) ? `${quote.trimEnd()}\n` : ''
  const gapAfter = line.number < doc.lines && /[^\s>]/.test(doc.line(line.number + 1).text) ? `\n${quote.trimEnd()}` : ''
  const first = state.changes({ from: line.from, to: line.to, insert: gapBefore + quote + gapAfter })
  const changes = first.compose(renumber(first.apply(doc), line.from, line.from))
  dispatch(state.update({ changes, selection: { anchor: line.from + gapBefore.length + quote.length }, scrollIntoView: true, userEvent: 'input' }))
}

const continueMarkup = insertNewlineContinueMarkupCommand({ nonTightLists: false })

export const enter: StateCommand = ({ state, dispatch }) => {
  const { main, ranges } = state.selection
  if (ranges.length > 1 || !main.empty) return false
  const pos = main.head
  const line = state.doc.lineAt(pos)

  // An opening fence gets its closing one, or the rest of the post would turn into code.
  const fence = /^([ \t>]*)(`{3,}|~{3,})[^`]*$/.exec(line.text)
  if (fence && pos === line.to) {
    const node = parse(state.doc).resolveInner(line.from + fence[1].length, 1)
    const block = node.name === 'FencedCode' ? node : node.parent
    if (block?.name === 'FencedCode' && block.from === line.from + fence[1].length && block.getChildren('CodeMark').length === 1) {
      const insert = `\n${fence[1]}`
      dispatch(state.update({
        changes: { from: pos, insert: `${insert}${insert}${fence[2]}` },
        selection: { anchor: pos + insert.length },
        scrollIntoView: true,
        userEvent: 'input',
      }))
      return true
    }
  }
  if (inCode(state, pos)) return false

  const item = itemOnLine(state, pos)
  if (item && pos >= item.textFrom && /^(\[[ xX]\])?\s*$/.test(state.sliceDoc(item.textFrom, line.to))) {
    // Enter on an empty item steps out of the list, one level at a time.
    const changes = itemAbove(item.node) && unnest(state.doc, pos, pos)
    if (changes && !changes.empty) restructure(state, dispatch, changes)
    else leaveBlock(state, dispatch, item.prefix.includes('>') ? item.prefix : '')
    return true
  }
  if (!item && /^\s*>[\s>]*$/.test(line.text) && line.number > 1 && markdownLanguage.isActiveAt(state, pos, -1)) {
    leaveBlock(state, dispatch)
    return true
  }

  if (item && pos >= item.textFrom) {
    // The new item starts with this one's number, and counting up from there also shifts what is below.
    const neighbour = sibling(item.node, 'prevSibling') ?? item.node
    const after = sibling(neighbour, 'nextSibling')
    const between = after ? state.sliceDoc(itemAt(state.doc, neighbour).textFrom, after.from) : ''
    const gap = /\n[\s>]*\n[\s>]*$/.test(between) ? `\n${item.prefix.trimEnd()}` : ''
    const task = TASK.test(state.sliceDoc(item.textFrom, line.to)) ? '[ ] ' : ''
    const insert = `${gap}\n${item.prefix}${item.marker} ${task}`
    const from = item.textFrom + state.sliceDoc(item.textFrom, pos).trimEnd().length
    const to = pos + /^ */.exec(state.sliceDoc(pos, line.to))![0].length
    const first = state.changes({ from, to, insert })
    const doc = first.apply(state.doc)
    const numbers = renumber(doc, from, from + insert.length)
    dispatch(state.update({
      changes: first.compose(numbers),
      selection: { anchor: numbers.mapPos(from + insert.length, 1) },
      scrollIntoView: true,
      userEvent: 'input',
    }))
    return true
  }

  // Further lines of an item, and quotes.
  return continueMarkup({
    state,
    dispatch: (tr) => {
      const at = tr.newSelection.main.head
      if (!/^[\s>]*\d/.test(tr.newDoc.lineAt(at).text)) return dispatch(tr)
      const numbers = renumber(tr.newDoc, at, at)
      dispatch(state.update({
        changes: tr.changes.compose(numbers),
        selection: tr.newSelection.map(numbers, 1),
        scrollIntoView: true,
        userEvent: 'input',
      }))
    },
  })
}

/** Shift-Enter: a new line in the same list item. */
export const softBreak: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection
  if (inCode(state, main.from)) return false
  let node: SyntaxNode | null = parse(state.doc).resolveInner(main.from, -1)
  while (node && node.name !== 'ListItem') node = node.parent
  if (!node) return false
  const item = itemAt(state.doc, node)
  if (main.from < item.textFrom) return false
  dispatch(state.update(state.replaceSelection(`\n${item.prefix}${' '.repeat(item.marker.length + 1)}`), { scrollIntoView: true, userEvent: 'input' }))
  return true
}

/** Backspace right after a marker: the checkbox if there is one, then out one level, then out of the list. */
export const backspace: StateCommand = ({ state, dispatch }) => {
  const { main, ranges } = state.selection
  if (ranges.length > 1 || !main.empty || inCode(state, main.head)) return false
  const item = itemOnLine(state, main.head)
  const task = item && TASK.exec(state.sliceDoc(item.textFrom, state.doc.lineAt(main.head).to))?.[0]
  if (item && task && main.head === item.textFrom + task.length) {
    // The checkbox goes first, leaving an ordinary item.
    dispatch(state.update({ changes: { from: item.textFrom, to: main.head }, scrollIntoView: true, userEvent: 'delete.backward' }))
    return true
  }
  if (!item || main.head !== item.textFrom) return deleteMarkupBackward({ state, dispatch })
  const changes = itemAbove(item.node) && unnest(state.doc, main.head, main.head)
  if (changes && !changes.empty) {
    restructure(state, dispatch, changes, 'delete.dedent')
    return true
  }
  const first = state.changes({ from: item.markFrom, to: item.textFrom })
  const all = first.compose(renumber(first.apply(state.doc), item.markFrom, item.markFrom))
  restructure(state, dispatch, all, 'delete.backward')
  return true
}

/** The parts of a selection that can be styled: each line's words, without list markers and the like. */
function pieces(state: EditorState, range: SelectionRange): { from: number; to: number }[] {
  if (range.empty) return [state.wordAt(range.head) ?? range]
  const found: { from: number; to: number }[] = []
  for (let n = state.doc.lineAt(range.from).number; n <= state.doc.lineAt(range.to).number; n++) {
    const line = state.doc.line(n)
    const lead = /^[\s>]*(?:#{1,6}\s+|(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/.exec(line.text)![0].length
    let from = Math.max(range.from, line.from + lead)
    let to = Math.min(range.to, line.to)
    // Markers only count when they touch a word, so spaces at the ends stay outside.
    while (from < to && /\s/.test(state.sliceDoc(from, from + 1))) from++
    while (to > from && /\s/.test(state.sliceDoc(to - 1, to))) to--
    if (from < to) found.push({ from, to })
  }
  return found
}

/** How many marker characters sit on both sides of a piece, or just inside its ends. */
function marksAround(state: EditorState, { from, to }: { from: number; to: number }, char: string): { inside: boolean; count: number } {
  const text = state.sliceDoc(from, to)
  const run = (next: (i: number) => string): number => {
    let count = 0
    while (next(count) === char) count++
    return count
  }
  const inner = Math.min(run((i) => text[i]), run((i) => text[text.length - 1 - i]))
  if (inner && inner * 2 < text.length && !text.slice(inner, -inner).includes(char)) return { inside: true, count: inner }
  const before = run((i) => state.sliceDoc(Math.max(0, from - i - 1), from - i))
  const after = run((i) => state.sliceDoc(to + i, to + i + 1))
  return { inside: false, count: Math.min(before, after) }
}

/** Adds bold, italic and so on to the selection or the word at the cursor, or takes it off again. */
export function toggleMark(mark: string): StateCommand {
  return ({ state, dispatch }) => {
    const size = mark.length
    const char = mark[0]
    // *** is bold and italic together, so one star is there when the count is odd and two when it is at least two.
    const has = (count: number): boolean => (char === '*' ? (size === 1 ? count % 2 === 1 : count >= 2) : count >= size)
    dispatch(
      state.update(
        state.changeByRange((range) => {
          const parts = pieces(state, range).map((part) => ({ ...part, ...marksAround(state, part, char) }))
          if (!parts.length) return { range }
          const remove = parts.every(({ count }) => has(count))
          const changes: ChangeSpec[] = []
          for (const { from, to, inside, count } of parts) {
            if (remove) {
              const [a, b] = inside ? [from, to - size] : [from - size, to]
              changes.push({ from: a, to: a + size }, { from: b, to: b + size })
            } else if (!has(count)) {
              changes.push({ from, insert: mark }, { from: to, insert: mark })
            }
          }
          const set = state.changes(changes)
          // Keep the same words selected, with the markers outside.
          return {
            changes,
            range: range.empty
              ? EditorSelection.cursor(set.mapPos(range.head, range.head === parts[0].to && parts[0].from < parts[0].to ? -1 : 1) + (parts[0].from === parts[0].to && !remove ? -size : 0))
              : EditorSelection.range(set.mapPos(parts[0].from, 1), set.mapPos(parts.at(-1)!.to, -1)),
          }
        }),
        { userEvent: 'input', scrollIntoView: true },
      ),
    )
    return true
  }
}

/** Turns the selection into a link and waits for the address. */
export const link: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection
  const { from, to } = main.empty ? state.wordAt(main.head) ?? main : main
  const text = state.sliceDoc(from, to)
  const isAddress = /^(https?:\/\/|mailto:)\S+$/.test(text)
  const insert = isAddress ? `[](${text})` : `[${text}]()`
  dispatch(state.update({
    changes: { from, to, insert },
    selection: { anchor: from + (isAddress || !text ? 1 : insert.length - 1) },
    scrollIntoView: true,
    userEvent: 'input',
  }))
  return true
}

const WRAPS: Record<string, string> = { '*': '*', _: '_', '`': '`', '~': '~', '[': ']', '(': ')' }

/** Typing one of these over a selection goes around it instead of replacing it. */
export function wrap(state: EditorState, typed: string): Transaction | null {
  const close = WRAPS[typed]
  if (!close || state.selection.ranges.some((range) => range.empty)) return null
  return state.update(
    state.changeByRange(({ from, to }) => ({
      changes: [{ from, insert: typed }, { from: to, insert: close }],
      range: EditorSelection.range(from + 1, to + 1),
    })),
    { userEvent: 'input', scrollIntoView: true },
  )
}

export const markdownKeys: KeyBinding[] = [
  { key: 'Mod-b', run: toggleMark('**') },
  { key: 'Mod-i', run: toggleMark('*') },
  { key: 'Mod-k', run: link },
  { key: 'Enter', run: enter, shift: softBreak },
  { key: 'Backspace', run: backspace },
  { key: 'Tab', run: indent, shift: outdent },
]
