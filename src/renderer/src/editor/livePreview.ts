import { syntaxTree } from '@codemirror/language'
import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import type { SyntaxNode, SyntaxNodeRef } from '@lezer/common'
import { resolveImage } from './links'
import { label } from './lists'

/**
 * Renders markdown in place. Syntax is hidden with decorations, so the
 * document itself is always the plain text that ends up in the file, and it
 * reappears wherever the selection touches it.
 */

class Bullet extends WidgetType {
  constructor(readonly label: string, readonly depth: number) {
    super()
  }
  eq(other: Bullet): boolean {
    return other.label === this.label && other.depth === this.depth
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'md-bullet'
    span.textContent = this.label
    return span
  }
}

class Checkbox extends WidgetType {
  constructor(readonly checked: boolean) {
    super()
  }
  eq(other: Checkbox): boolean {
    return other.checked === this.checked
  }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = this.checked
    box.className = 'md-checkbox'
    box.setAttribute('aria-label', 'Done')
    box.addEventListener('mousedown', (event) => event.preventDefault())
    box.addEventListener('click', (event) => {
      event.preventDefault()
      const at = view.posAtDOM(box)
      view.dispatch({ changes: { from: at + 1, to: at + 2, insert: this.checked ? ' ' : 'x' }, userEvent: 'input' })
    })
    return box
  }
  ignoreEvent(): boolean {
    return true
  }
}

class Rule extends WidgetType {
  eq(): boolean {
    return true
  }
  toDOM(): HTMLElement {
    const rule = document.createElement('span')
    rule.className = 'md-rule'
    return rule
  }
}

class Picture extends WidgetType {
  constructor(readonly src: string, readonly alt: string) {
    super()
  }
  eq(other: Picture): boolean {
    return other.src === this.src && other.alt === this.alt
  }
  toDOM(view: EditorView): HTMLElement {
    const figure = document.createElement('span')
    figure.className = 'md-figure'
    const image = document.createElement('img')
    image.src = this.src
    image.alt = this.alt
    image.addEventListener('load', () => view.requestMeasure())
    image.addEventListener('error', () => {
      figure.classList.add('missing')
      figure.textContent = `Image not found: ${this.alt || this.src}`
      view.requestMeasure()
    })
    figure.append(image)
    if (this.alt) {
      const caption = document.createElement('span')
      caption.className = 'md-caption'
      caption.textContent = this.alt
      figure.append(caption)
    }
    return figure
  }
  ignoreEvent(): boolean {
    return false
  }
}

class CodeHeader extends WidgetType {
  constructor(readonly language: string, readonly code: string) {
    super()
  }
  eq(other: CodeHeader): boolean {
    return other.language === this.language && other.code === this.code
  }
  toDOM(): HTMLElement {
    const header = document.createElement('span')
    header.className = 'md-code-header'
    const label = document.createElement('span')
    label.textContent = this.language || 'code'
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.textContent = 'Copy'
    copy.addEventListener('mousedown', (event) => event.preventDefault())
    copy.addEventListener('click', () => {
      void window.api.copy(this.code)
      copy.textContent = 'Copied'
      setTimeout(() => (copy.textContent = 'Copy'), 1200)
    })
    header.append(label, copy)
    return header
  }
  ignoreEvent(event: Event): boolean {
    return event.target instanceof HTMLButtonElement
  }
}

class Table extends WidgetType {
  constructor(readonly source: string) {
    super()
  }
  eq(other: Table): boolean {
    return other.source === this.source
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'md-table'
    const table = document.createElement('table')
    const [head, align, ...rows] = this.source.split('\n').map(cells)
    const sides = align.map((cell) => (/^:-+:$/.test(cell) ? 'center' : /^-+:$/.test(cell) ? 'right' : 'left'))
    const addRow = (parent: HTMLElement, tag: 'th' | 'td', values: string[]): void => {
      const row = parent.appendChild(document.createElement('tr'))
      head.forEach((_, index) => {
        const cell = row.appendChild(document.createElement(tag))
        cell.style.textAlign = sides[index] ?? 'left'
        appendInline(cell, values[index] ?? '')
      })
    }
    addRow(table.appendChild(document.createElement('thead')), 'th', head)
    const body = table.appendChild(document.createElement('tbody'))
    rows.forEach((row) => addRow(body, 'td', row))
    wrap.append(table)
    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault()
      const row = (event.target as HTMLElement).closest('tr')
      const index = row ? [...table.querySelectorAll('tr')].indexOf(row) : 0
      const first = view.state.doc.lineAt(view.posAtDOM(wrap)).number
      // Skip the |---| line, which has no row of its own.
      const line = view.state.doc.line(first + (index > 0 ? index + 1 : 0))
      view.dispatch({ selection: { anchor: line.to } })
      view.focus()
    })
    return wrap
  }
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|'))
}

/** Just enough inline markdown for table cells, built from text nodes so nothing is ever parsed as HTML. */
function appendInline(parent: HTMLElement, text: string): void {
  const pattern = /`([^`]+)`|\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\([^)]*\)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    parent.append(text.slice(last, match.index))
    const [whole, code, strong, em, link] = match
    const tag = code ? 'code' : strong ? 'strong' : em ? 'em' : 'u'
    const child = parent.appendChild(document.createElement(tag))
    child.textContent = code ?? strong ?? em ?? link
    last = match.index + whole.length
  }
  parent.append(text.slice(last))
}

const hidden = Decoration.replace({})
const line = (name: string, attributes?: Record<string, string>) => Decoration.line({ class: name, attributes })

function touches(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((range) => range.from <= to && range.to >= from)
}

function touchesLines(state: EditorState, from: number, to: number): boolean {
  return touches(state, state.doc.lineAt(from).from, state.doc.lineAt(to).to)
}

const INLINE: Record<string, string> = {
  StrongEmphasis: 'md-strong',
  Emphasis: 'md-em',
  Strikethrough: 'md-strike',
  InlineCode: 'md-code',
}
const INLINE_MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark'])

interface Built {
  all: DecorationSet
  atomic: DecorationSet
}

function build(view: EditorView, folder: string): Built {
  const { state } = view
  const { doc } = state
  const active = (from: number, to: number): boolean => view.hasFocus && touches(state, from, to)
  const activeLines = (from: number, to: number): boolean => view.hasFocus && touchesLines(state, from, to)
  const out: Range<Decoration>[] = []
  const atomic: Range<Decoration>[] = []
  const replace = (from: number, to: number, decoration = hidden): void => {
    if (from >= to) return
    out.push(decoration.range(from, to))
    atomic.push(decoration.range(from, to))
  }
  const eachLine = (from: number, to: number, fn: (lineFrom: number, n: number, last: number) => void): void => {
    const first = doc.lineAt(from).number
    const last = doc.lineAt(to).number
    for (let n = first; n <= last; n++) fn(doc.line(n).from, n - first, last - first)
  }

  // Numbers count up from the first one, whatever the file says, which is how markdown reads everywhere else.
  const numbers = new Map<number, number>()
  const numberOf = (item: SyntaxNode): number => {
    if (!numbers.has(item.from)) {
      const items = item.parent!.getChildren('ListItem')
      const first = parseInt(doc.sliceString(items[0].from, items[0].from + 9))
      items.forEach((each, index) => numbers.set(each.from, first + index))
    }
    return numbers.get(item.from)!
  }

  const visit = (node: SyntaxNodeRef): boolean | void => {
    const { name, from, to } = node

    const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name)
    if (heading) {
      const start = doc.lineAt(from)
      // A lone dash under a line is the start of a bullet, not yet a heading.
      if (name.startsWith('Setext') && /^[\s>]*[-=]\s*$/.test(doc.lineAt(to).text)) return
      out.push(line(`md-h md-h${heading[1]}${from === 0 ? ' md-first' : ''}`).range(start.from))
      if (name.startsWith('ATX') && !activeLines(from, to)) {
        for (const mark of node.node.getChildren('HeaderMark')) {
          const opening = mark.from === from
          let end = mark.to
          while (opening && end < to && /[ \t]/.test(doc.sliceString(end, end + 1))) end++
          replace(mark.from, end)
        }
      }
      return
    }

    if (INLINE[name]) {
      out.push(Decoration.mark({ class: INLINE[name] }).range(from, to))
      if (!active(from, to)) {
        for (let child = node.node.firstChild; child; child = child.nextSibling) {
          if (INLINE_MARKS.has(child.name)) replace(child.from, child.to)
        }
      }
      return
    }

    switch (name) {
      case 'Link': {
        const [open, close] = node.node.getChildren('LinkMark')
        const url = node.node.getChild('URL')
        if (!url || !open || !close || open.to >= close.from) return
        const href = doc.sliceString(url.from, url.to)
        out.push(
          Decoration.mark({ class: 'md-link', attributes: { 'data-href': href, title: href } }).range(open.to, close.from),
        )
        if (!active(from, to)) {
          replace(open.from, open.to)
          replace(close.from, to)
        }
        return
      }
      case 'Autolink':
        return
      case 'URL': {
        if (node.node.parent?.name === 'Link' || node.node.parent?.name === 'Image') return
        const href = doc.sliceString(from, to)
        out.push(Decoration.mark({ class: 'md-link', attributes: { 'data-href': href, title: href } }).range(from, to))
        return
      }
      case 'Image': {
        const url = node.node.getChild('URL')
        if (!url || active(from, to) || doc.lineAt(from).number !== doc.lineAt(to).number) return false
        const alt = /^!\[([^\]]*)\]/.exec(doc.sliceString(from, to))?.[1] ?? ''
        const src = resolveImage(doc.sliceString(url.from, url.to), folder)
        replace(from, to, Decoration.replace({ widget: new Picture(src, alt) }))
        return false
      }
      case 'ListItem': {
        const mark = node.node.getChild('ListMark')
        if (!mark) return
        let depth = 0
        let level = -1 // Numbered lists around this item, which decide between 1, i and a.
        for (let up = node.node.parent; up; up = up.parent) {
          if (up.name === 'ListItem') depth++
          if (up.name === 'OrderedList') level++
        }
        const start = doc.lineAt(from)
        const roman = node.node.parent?.name === 'OrderedList' && level % 3 === 1 ? ' md-roman' : '' // ii. needs more room than 2.
        out.push(line(`md-li${roman}`, { style: `--depth:${depth}` }).range(start.from))
        const contentStart = Math.min(start.to, mark.to + 1)
        const inMark = view.hasFocus && state.selection.ranges.some((r) => r.from < contentStart && r.to >= start.from)
        // Nested items inside a quote keep their raw indent, which holds the quote marks.
        const lead = /^\s*$/.test(doc.sliceString(start.from, mark.from)) ? start.from : mark.from
        if (!inMark && contentStart > mark.to) {
          const raw = doc.sliceString(mark.from, mark.to)
          const text = /\d/.test(raw) ? label(numberOf(node.node), level) + raw.slice(-1) : depth % 2 ? '◦' : '•'
          replace(lead, contentStart, Decoration.replace({ widget: new Bullet(text, depth) }))
        }
        // Further lines of the same item line up with its text.
        for (const part of node.node.getChildren('Paragraph')) {
          eachLine(part.from, part.to, (at) => {
            if (at === start.from) return
            out.push(line(`md-li-more${roman}`, { style: `--depth:${depth}` }).range(at))
            const space = /^\s*/.exec(doc.lineAt(at).text)![0].length
            if (!(view.hasFocus && state.selection.ranges.some((r) => r.from < at + space && r.to >= at))) replace(at, at + space)
          })
        }
        return
      }
      case 'TaskMarker': {
        const checked = /x/i.test(doc.sliceString(from, to))
        if (!active(from, to - 1)) replace(from, to, Decoration.replace({ widget: new Checkbox(checked) }))
        if (checked) {
          const end = doc.lineAt(from).to
          if (to + 1 < end) out.push(Decoration.mark({ class: 'md-done' }).range(to + 1, end))
        }
        return
      }
      case 'Blockquote':
        if (node.node.parent?.name !== 'Blockquote') eachLine(from, to, (at) => out.push(line('md-quote').range(at)))
        return
      case 'QuoteMark':
        if (!activeLines(from, to)) {
          replace(from, doc.sliceString(to, to + 1) === ' ' ? to + 1 : to)
        }
        return
      case 'HorizontalRule':
        if (!activeLines(from, to)) replace(from, to, Decoration.replace({ widget: new Rule() }))
        return
      case 'FencedCode': {
        const marks = node.node.getChildren('CodeMark')
        const closed = marks.length > 1
        eachLine(from, to, (at, n, last) => {
          const edge = n === 0 ? ' md-pre-top' : n === last && closed ? ' md-pre-end' : ''
          out.push(line(`md-pre${edge}${n === last ? ' md-pre-last' : ''}`).range(at))
        })
        const top = doc.lineAt(from)
        // Fences nested in a list or quote stay visible; their first line holds other syntax too.
        if (from === top.from && !activeLines(from, from)) {
          const info = node.node.getChild('CodeInfo')
          const text = node.node.getChildren('CodeText').map((t) => doc.sliceString(t.from, t.to)).join('')
          const language = info ? doc.sliceString(info.from, info.to).split(/\s/)[0] : ''
          replace(from, top.to, Decoration.replace({ widget: new CodeHeader(language, text) }))
        }
        if (closed && !activeLines(to, to)) replace(marks[marks.length - 1].from, to)
        return // Keep going so syntax highlighting inside the block is untouched.
      }
      case 'Table':
        return false
    }
  }

  for (const { from, to } of view.visibleRanges) syntaxTree(state).iterate({ from, to, enter: visit })

  // Paragraph spacing: the blank line between two blocks is a gap, not a full row.
  for (const { from, to } of view.visibleRanges) {
    for (let at = from; at <= to; ) {
      const row = doc.lineAt(at)
      if (!row.length && row.number > 1 && row.number < doc.lines && doc.line(row.number - 1).length) {
        const inside = syntaxTree(state).resolveInner(row.from, 1)
        let code = false
        for (let up: typeof inside | null = inside; up; up = up.parent) if (up.name === 'FencedCode') code = true
        if (!code) out.push(line('md-gap').range(row.from))
      }
      at = row.to + 1
    }
  }

  // Visible ranges can split a node, which would otherwise decorate it twice.
  const unique = (ranges: Range<Decoration>[]): Range<Decoration>[] => {
    const seen = new Set<string>()
    return ranges.filter((r) => {
      const key = `${r.from}:${r.to}:${r.value.spec.class ?? ''}:${r.value.spec.widget ? 'w' : ''}`
      return !seen.has(key) && seen.add(key)
    })
  }
  return { all: Decoration.set(unique(out), true), atomic: Decoration.set(unique(atomic), true) }
}

function inlinePreview(folder: string): Extension {
  return ViewPlugin.fromClass(
    class {
      built: Built
      constructor(view: EditorView) {
        this.built = build(view, folder)
      }
      update(update: ViewUpdate): void {
        if (
          update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged
          || syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.built = build(update.view, folder)
        }
      }
    },
    {
      decorations: (plugin) => plugin.built.all,
      provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.built.atomic ?? Decoration.none),
    },
  )
}

/** Tables replace whole lines, which CodeMirror only allows from a state field. */
const tables = StateField.define<DecorationSet>({
  create: buildTables,
  update(value, tr) {
    const changed = tr.docChanged || tr.selection || syntaxTree(tr.startState) !== syntaxTree(tr.state)
    return changed ? buildTables(tr.state) : value
  },
  provide: (field) => EditorView.decorations.from(field),
})

function buildTables(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = []
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === 'Document') return
      // Only top-level tables; one inside a list or quote stays as text.
      if (node.name === 'Table') {
        const from = state.doc.lineAt(node.from).from
        const to = state.doc.lineAt(node.to).to
        if (touches(state, from, to)) {
          for (let at = from; at <= to; at = state.doc.lineAt(at).to + 1) out.push(line('md-table-source').range(state.doc.lineAt(at).from))
        } else {
          out.push(Decoration.replace({ widget: new Table(state.sliceDoc(from, to)), block: true }).range(from, to))
        }
      }
      return false
    },
  })
  return Decoration.set(out, true)
}

export function livePreview(folder: string): Extension {
  return [inlinePreview(folder), tables]
}
