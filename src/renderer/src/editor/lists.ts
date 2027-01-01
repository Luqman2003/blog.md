import { markdownLanguage } from '@codemirror/lang-markdown'
import { ChangeSet, type ChangeSpec, type Text } from '@codemirror/state'
import type { SyntaxNode, Tree } from '@lezer/common'

/**
 * Restructures lists in the markdown itself. Each step reads the text afresh, because moving one item
 * can change which list the lines around it belong to.
 */

export interface Item {
  node: SyntaxNode
  /** Everything before the marker on its line: spaces, tabs, and the `>` of a quote. */
  prefix: string
  marker: string
  markFrom: number
  /** Where the writing starts, after the marker and its space. */
  textFrom: number
}

export const parse = (doc: Text): Tree => markdownLanguage.parser.parse(doc.toString())

export function itemAt(doc: Text, node: SyntaxNode): Item {
  const mark = node.getChild('ListMark')!
  const line = doc.lineAt(mark.from)
  const space = /^[ \t]?/.exec(doc.sliceString(mark.to, line.to))![0].length
  return {
    node,
    prefix: doc.sliceString(line.from, mark.from),
    marker: doc.sliceString(mark.from, mark.to),
    markFrom: mark.from,
    textFrom: mark.to + space,
  }
}

const isList = (node: SyntaxNode | null): node is SyntaxNode => node?.name === 'OrderedList' || node?.name === 'BulletList'
const numbered = (marker: string, n: number): string => marker.replace(/\d+/, String(n))

/** The nearest list item around a node, leaving out the node itself. */
export function itemAbove(node: SyntaxNode): SyntaxNode | null {
  for (let up = node.parent; up; up = up.parent) if (up.name === 'ListItem') return up
  return null
}

/** The item before or after this one in the same list. In a quote there are quote marks in between. */
export function sibling(node: SyntaxNode, side: 'prevSibling' | 'nextSibling'): SyntaxNode | null {
  let next = node[side]
  while (next && next.name !== 'ListItem') next = next[side]
  return next
}

/** The items whose first line is in the range, or else the one the range starts in. Nested ones come along with their parent. */
function itemsIn(doc: Text, tree: Tree, from: number, to: number): SyntaxNode[] {
  const first = doc.lineAt(from)
  const end = doc.lineAt(to).to
  const found: SyntaxNode[] = []
  let around: SyntaxNode | null = null
  tree.iterate({
    from: first.from,
    to: end,
    enter({ name, node }) {
      if (name !== 'ListItem') return
      if (node.from < first.from) around = node
      else if (node.from <= end) {
        found.push(node)
        return false
      }
    },
  })
  return found.length ? found : around ? [around] : []
}

/** Gives an item a new indent and marker, and shifts the lines under it to match. */
function place(doc: Text, item: Item, prefix: string, marker: string): ChangeSpec[] {
  const changes: ChangeSpec[] = []
  const edit = (from: number, before: string, after: string): void => {
    if (before === after) return
    // Keep to the part that differs, so the cursor stays with its word.
    let same = 0
    while (same < before.length && before[same] === after[same]) same++
    changes.push({ from: from + same, to: from + before.length, insert: after.slice(same) })
  }
  const first = doc.lineAt(item.markFrom)
  edit(first.from, item.prefix + item.marker, prefix + marker)
  const wider = marker.length - item.marker.length
  const last = doc.lineAt(item.node.to).number
  for (let n = first.number + 1; n <= last; n++) {
    const { text, from } = doc.line(n)
    if (!text.trim() || !text.startsWith(item.prefix)) continue
    const inner = /^ */.exec(text.slice(item.prefix.length))![0]
    // Lines that were never indented belong to the item anyway, so they stay as they are.
    if (!inner && prefix === item.prefix) continue
    const spaces = inner ? ' '.repeat(Math.max(0, inner.length + wider)) : ''
    edit(from, item.prefix + inner, prefix + spaces)
  }
  return changes
}

/** Collects edits that each depend on the one before. */
class Steps {
  changes: ChangeSet
  constructor(public doc: Text) {
    this.changes = ChangeSet.empty(doc.length)
  }
  apply(spec: ChangeSpec[]): void {
    const next = ChangeSet.of(spec, this.doc.length)
    this.changes = this.changes.compose(next)
    this.doc = next.apply(this.doc)
  }
  at(pos: number): number {
    return this.changes.mapPos(pos, 1)
  }
}

/** Counts the ordered lists around a stretch of text up from their first number. */
export function renumber(doc: Text, from: number, to: number): ChangeSet {
  const steps = new Steps(doc)
  for (let round = 0; round < 50; round++) {
    const simple: ChangeSpec[] = []
    let wider: ChangeSpec[] | null = null
    const tree = parse(steps.doc)
    // The whole block the change was in, as one list can hold many.
    const block = (pos: number, side: -1 | 1): SyntaxNode | null => {
      let node: SyntaxNode | null = tree.resolveInner(pos, side)
      while (node?.parent?.parent) node = node.parent
      return node?.parent ? node : null
    }
    const start = Math.min(steps.at(from), block(steps.at(from), -1)?.from ?? Infinity)
    const end = Math.max(steps.at(to), block(steps.at(to), 1)?.to ?? 0)
    tree.iterate({
      from: start,
      to: end,
      enter({ name, node }) {
        if (wider) return false
        if (name !== 'OrderedList') return
        const nodes = node.getChildren('ListItem')
        const base = parseInt(itemAt(steps.doc, nodes[0]).marker)
        nodes.forEach((child, index) => {
          const item = itemAt(steps.doc, child)
          const marker = numbered(item.marker, base + index)
          if (wider || marker === item.marker) return
          const change = place(steps.doc, item, item.prefix, marker)
          // Going from 9 to 10 shifts the lines below too, which could overlap with other edits.
          if (marker.length === item.marker.length) simple.push(change)
          else wider = change
        })
      },
    })
    if (!wider && !simple.length) break
    steps.apply(wider ?? simple)
  }
  return steps.changes
}

function finish(steps: Steps, from: number, to: number): ChangeSet {
  return steps.changes.compose(renumber(steps.doc, steps.at(from), steps.at(to)))
}

/** Puts items inside the one above them. Returns null outside a list. */
export function nest(doc: Text, from: number, to: number): ChangeSet | null {
  const steps = new Steps(doc)
  const originals = itemsIn(doc, parse(doc), from, to)
  if (!originals.length) return null
  for (const original of originals) {
    const node = nodeAt(steps, original)
    const above = node && sibling(node, 'prevSibling')
    if (!node || !above) continue
    const item = itemAt(steps.doc, node)
    const parent = itemAt(steps.doc, above)
    const list = above.lastChild
    if (isList(list)) {
      const last = itemAt(steps.doc, list.getChildren('ListItem').at(-1)!)
      steps.apply(place(steps.doc, item, last.prefix, last.marker))
    } else {
      const indent = parent.prefix + ' '.repeat(parent.marker.length + 1)
      steps.apply(place(steps.doc, item, indent, numbered(item.marker, 1)))
    }
  }
  return finish(steps, from, to)
}

/** Moves items out to the level of the one they are in. Returns null outside a list. */
export function unnest(doc: Text, from: number, to: number): ChangeSet | null {
  const steps = new Steps(doc)
  const originals = itemsIn(doc, parse(doc), from, to)
  if (!originals.length) return null
  // From the bottom up, so that an item never picks up the next one as its child on the way.
  for (const original of originals.reverse()) {
    const node = nodeAt(steps, original)
    const outer = node && itemAbove(node)
    if (!node || !outer) continue
    const item = itemAt(steps.doc, node)
    const parent = itemAt(steps.doc, outer)
    const changes = place(steps.doc, item, parent.prefix, parent.marker)
    const next = sibling(node, 'nextSibling')
    if (next) {
      // What came after it is now inside it, and starts a count of its own.
      const following = itemAt(steps.doc, next)
      changes.push(...place(steps.doc, following, following.prefix, numbered(following.marker, 1)))
    }
    steps.apply(changes)
  }
  return finish(steps, from, to)
}

function nodeAt(steps: Steps, original: SyntaxNode): SyntaxNode | null {
  for (let node: SyntaxNode | null = parse(steps.doc).resolveInner(steps.at(original.from), 1); node; node = node.parent) {
    if (node.name === 'ListItem') return node
  }
  return null
}

const ROMAN: [number, string][] = [[100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]

/** How a number reads at each level, as on GitHub: 1, then i, then a. Markdown itself only has digits. */
export function label(n: number, level: number): string {
  const style = level % 3
  if (n < 1 || n > 399 || style === 0) return String(n)
  if (style === 1) {
    let out = ''
    for (const [value, letters] of ROMAN) for (; n >= value; n -= value) out += letters
    return out
  }
  let out = ''
  for (; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(97 + ((n - 1) % 26)) + out
  return out
}
