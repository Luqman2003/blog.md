import { acceptCompletion, autocompletion, pickedCompletion, type Completion } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { Prec, type EditorState, type Extension, type Text, type TransactionSpec } from '@codemirror/state'
import { keymap, type EditorView } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { htmlRegions } from './html'
import { itemAt } from './lists'

/** Putting things into a post: dropped and pasted files, and the menu behind "/". */

/** Where a new block goes: in place of an empty line, or against the edge of an existing block. */
export interface Spot {
  from: number
  to: number
  side: 'here' | 'before' | 'after'
  /** In a list, what the new line starts with to stay part of the item. */
  indent?: string
}

const isBlank = (doc: Text, line: number): boolean => line < 1 || line > doc.lines || !doc.line(line).text.trim()

/** The place for a new block nearest to a position. Blocks are never split. */
export function spotAt(state: EditorState, pos: number, before = false): Spot {
  const { doc } = state
  const line = doc.lineAt(pos)
  const region = htmlRegions(state).find(({ from, to }) => from <= pos && to >= pos)
  let { from, to } = region ?? line
  if (!region) {
    if (!line.text.trim() && !inFence(state, pos)) return { from, to, side: 'here' }
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.from + /^\s*/.exec(line.text)![0].length, 1)
    let item: SyntaxNode | null = null
    for (; node?.parent?.parent; node = node.parent) if (node.name === 'ListItem') item ??= node
    if (item) {
      const { prefix, marker } = itemAt(doc, item)
      return { from: to, to, side: 'after', indent: prefix + ' '.repeat(marker.length + 1) }
    }
    if (node?.parent) {
      from = doc.lineAt(node.from).from
      to = doc.lineAt(node.to).to
    }
  }
  return before ? { from, to: from, side: 'before' } : { from: to, to, side: 'after' }
}

function inFence(state: EditorState, pos: number): boolean {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) if (node.name === 'FencedCode') return true
  return false
}

/**
 * Adds a block with the blank lines markdown needs around it. With `goOn` the cursor ends up on an
 * empty line below, ready to write; otherwise it stays with the words it was at.
 */
export function insertBlock(state: EditorState, { from, to, side, indent }: Spot, text: string, goOn = true): TransactionSpec {
  const { doc } = state
  const first = doc.lineAt(from).number
  const last = doc.lineAt(to).number
  if (indent !== undefined) {
    const insert = text.split(/\n+/).map((row) => `\n${indent}${row}`).join('')
    return { changes: { from, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: 'input.drop' }
  }
  const lead = side === 'after' ? '\n\n' : isBlank(doc, first - 1) ? '' : '\n'
  const tail = side === 'before' ? '\n\n' : isBlank(doc, last + 1) ? '' : '\n'
  const atEnd = !doc.sliceString(to).trim()
  const { main } = state.selection
  if (!goOn && !atEnd && !(side === 'here' && main.from <= to && main.to >= from)) {
    const changes = state.changes({ from, to, insert: lead + text + tail })
    return { changes, selection: state.selection.map(changes, side === 'before' ? 1 : -1), userEvent: 'input.drop' }
  }
  const anchor = from + lead.length + text.length + 2
  return { changes: { from, to, insert: `${lead}${text}\n\n${tail}` }, selection: { anchor }, scrollIntoView: true, userEvent: 'input.drop' }
}

/** «» marks where the cursor goes, around whatever is selected. */
const BLOCKS: [label: string, hint: string, text: string][] = [
  ['Heading', '##', '## «»'],
  ['Small heading', '###', '### «»'],
  ['Bullets', '-', '- «»'],
  ['Numbers', '1.', '1. «»'],
  ['To-do', '[ ]', '- [ ] «»'],
  ['Quote', '>', '> «»'],
  ['Code', '```', '```\n«»\n```'],
  ['Table', '| |', '| «Column» | Column |\n| --- | --- |\n|  |  |'],
  ['HTML', '</>', '<div>\n  «»\n</div>'],
  ['Divider', '---', '---\n\n«»'],
]

function template(text: string): Completion['apply'] {
  return (view, completion, _from, to) => {
    const { doc } = view.state
    const line = doc.lineAt(to)
    const lead = isBlank(doc, line.number - 1) ? '' : '\n'
    const tail = isBlank(doc, line.number + 1) ? '' : '\n'
    const [before, selected, after] = text.split(/[«»]/)
    const start = line.from + lead.length + before.length
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: lead + before + selected + after + tail },
      selection: { anchor: start, head: start + selected.length },
      scrollIntoView: true,
      userEvent: 'input.complete',
      annotations: pickedCompletion.of(completion),
    })
  }
}

/** Typing "/" on an empty line offers everything a post can hold. */
export function slashMenu(pickFiles: (view: EditorView) => void): Extension {
  const options: Completion[] = [
    {
      label: 'Photo, video or file',
      detail: '↥',
      boost: 1,
      apply(view, completion, _from, to) {
        const line = view.state.doc.lineAt(to)
        view.dispatch({ changes: { from: line.from, to: line.to }, annotations: pickedCompletion.of(completion), userEvent: 'input.complete' })
        pickFiles(view)
      },
    },
    ...BLOCKS.map(([label, detail, text]) => ({ label, detail, apply: template(text) })),
  ]
  return [
    autocompletion({
      icons: false,
      override: [
        ({ state, pos }) => {
          const line = state.doc.lineAt(pos)
          const typed = /^\/(\w*(?: \w*)*)$/.exec(line.text)
          if (!typed || pos !== line.to || inFence(state, pos)) return null
          return { from: line.from + 1, options, validFor: /^\w*(?: \w*)*$/ }
        },
      ],
      compareCompletions: (a, b) => options.findIndex((o) => o.label === a.label) - options.findIndex((o) => o.label === b.label),
    }),
    Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
  ]
}
