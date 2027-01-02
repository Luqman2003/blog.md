import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { EditorView, WidgetType } from '@codemirror/view'
import { marked } from 'marked'
import { mediaUrl } from './links'

/** HTML inside a post, shown the way GitHub shows it in a README. */

const VOID = /^(area|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi

/** The tags still open at the end of some HTML, given the ones open before it. */
export function unclosed(html: string, open: string[] = []): string[] {
  const stack = [...open]
  for (const [, close, tag, rest] of html.matchAll(TAG)) {
    const name = tag?.toLowerCase()
    if (!name || VOID.test(name) || rest.endsWith('/')) continue
    if (!close) stack.push(name)
    else if (stack.includes(name)) stack.length = stack.lastIndexOf(name)
  }
  return stack
}

/** Whether there is anything to see once the tags are gone. Without that, the code stays on screen. */
export const showsSomething = (html: string): boolean =>
  /<(img|hr|svg|picture|video|audio|table)\b/i.test(html) || html.replace(TAG, '').trim() !== ''

/**
 * The stretches of a post that are HTML. A blank line ends HTML in markdown, so a <div> around some
 * paragraphs is really several blocks; these belong together from the opening tag to the closing one.
 */
export function htmlRegions(state: EditorState): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = []
  const text = (from: number, to: number): string => state.sliceDoc(from, to)
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    if (node.name !== 'HTMLBlock') continue
    let end = node
    let open = unclosed(text(node.from, node.to))
    for (let next = node.nextSibling; open.length && next; next = next.nextSibling) {
      if (next.name !== 'HTMLBlock' && next.name !== 'Paragraph') continue
      open = unclosed(text(next.from, next.to).replace(/`[^`\n]*`/g, ''), open)
      if (!open.length) end = next
    }
    found.push({ from: state.doc.lineAt(node.from).from, to: state.doc.lineAt(end.to).to })
    node = end
  }
  return found
}

const TEXT_TAGS = [
  'abbr', 'address', 'article', 'aside', 'b', 'big', 'blockquote', 'br', 'center', 'cite', 'code', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt',
  'em', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'ins', 'kbd', 'li', 'main', 'mark', 'nav', 'ol', 'p',
  'picture', 'pre', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'section', 'small', 'span', 'strike', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'tt', 'u', 'ul', 'var', 'wbr',
]
const DRAWING = ['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath']

/**
 * Takes out everything that could run code or reach outside the post: scripts, event handlers, frames,
 * forms, page-wide styles. The browser's own sanitizer does the work, so this is only the list of what stays.
 */
let allowed: Sanitizer | undefined
const sanitizer = (): Sanitizer => (allowed ??= new Sanitizer({
  elements: [
    'html', 'head', 'body', ...TEXT_TAGS,
    { name: 'a', attributes: ['href'] },
    { name: 'img', attributes: ['src', 'srcset', 'alt'] },
    { name: 'source', attributes: ['src', 'srcset', 'media', 'type'] },
    { name: 'video', attributes: ['src', 'poster', 'controls', 'loop', 'muted', 'autoplay', 'playsinline'] },
    { name: 'audio', attributes: ['src', 'controls', 'loop'] },
    { name: 'input', attributes: ['type', 'checked'] },
    ...DRAWING.map((name) => ({ name, namespace: 'http://www.w3.org/2000/svg' })),
  ],
  attributes: [
    'align', 'valign', 'width', 'height', 'title', 'dir', 'lang', 'style', 'open', 'start', 'reversed', 'value', 'colspan', 'rowspan', 'border', 'cellpadding', 'cellspacing', 'bgcolor', 'color', 'datetime',
    'viewBox', 'd', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'points', 'transform', 'offset', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'fill-rule', 'clip-rule', 'text-anchor', 'font-size', 'font-family', 'font-weight', 'stop-color', 'gradientUnits', 'preserveAspectRatio',
  ],
  replaceWithChildrenElements: ['font', 'form', 'label', 'button', 'noscript'],
  comments: false,
} as SanitizerConfig))

/** The app's own look for each element, so HTML matches the markdown around it in every style. */
const LOOKS: Record<string, string> = {
  h1: 'md-h md-h1', h2: 'md-h md-h2', h3: 'md-h md-h3', h4: 'md-h md-h4', h5: 'md-h md-h5', h6: 'md-h md-h6',
  b: 'md-strong', strong: 'md-strong', i: 'md-em', em: 'md-em', s: 'md-strike', del: 'md-strike', strike: 'md-strike',
  code: 'md-code', tt: 'md-code', samp: 'md-code', blockquote: 'md-quote', hr: 'md-rule', kbd: 'md-kbd', mark: 'md-mark',
}

/** Newer than TypeScript's own list of what browsers can do. */
interface SafeParser {
  parseHTML(html: string, options: { sanitizer: Sanitizer }): Document
}

function render(source: string, folder: string): DocumentFragment {
  // Parsed in a separate, lifeless page first, so nothing loads before its address has been checked.
  const page = (Document as unknown as SafeParser).parseHTML(marked.parse(source, { async: false }), { sanitizer: sanitizer() })
  for (const element of page.body.querySelectorAll<HTMLElement>('*')) {
    const tag = element.localName
    if (LOOKS[tag] && !(tag === 'code' && element.parentElement?.localName === 'pre')) element.className = LOOKS[tag]
    // Out of the flow it would leave its own line empty, with nothing left to click.
    if (element.style?.position === 'fixed') element.style.position = ''
    for (const name of ['src', 'poster']) {
      const address = element.getAttribute(name)
      if (address) element.setAttribute(name, mediaUrl(address, folder))
    }
    const set = element.getAttribute('srcset')
    if (set) element.setAttribute('srcset', set.replace(/(^|,\s*)([^\s,]+)/g, (_, gap: string, address: string) => gap + mediaUrl(address, folder)))
    if (tag === 'a' && element.hasAttribute('href')) {
      element.className = 'md-link'
      element.dataset.href = element.title = element.getAttribute('href')!
      element.removeAttribute('href')
    }
    if (tag === 'input') {
      if (element.getAttribute('type') !== 'checkbox') element.remove()
      element.className = 'md-checkbox'
      element.setAttribute('disabled', '')
    }
    if (tag === 'table') {
      const box = page.createElement('div')
      box.className = 'md-table'
      element.replaceWith(box)
      box.append(element)
    }
  }
  const all = page.createDocumentFragment()
  all.append(...page.body.childNodes)
  return document.importNode(all, true)
}

/** Finds the same words in the code as were clicked on the page. */
function clickedAt(event: MouseEvent, source: string): number {
  const caret = document.caretPositionFromPoint(event.clientX, event.clientY)
  const words = caret?.offsetNode.nodeType === Node.TEXT_NODE ? caret.offsetNode.textContent!.trim() : ''
  const at = words ? source.indexOf(words) : -1
  if (at < 0) return 0
  return at + Math.min(words.length, Math.max(0, caret!.offset - caret!.offsetNode.textContent!.search(/\S/)))
}

export class Html extends WidgetType {
  constructor(readonly source: string, readonly folder: string, readonly inline = false) {
    super()
  }
  eq(other: Html): boolean {
    return other.source === this.source && other.folder === this.folder && other.inline === this.inline
  }
  toDOM(view: EditorView): HTMLElement {
    const box: HTMLElement = document.createElement(this.inline ? 'span' : 'div')
    box.className = this.inline ? 'md-html-inline' : 'md-html'
    const content = render(this.source, this.folder)
    // One line of HTML needs no paragraph around it.
    if (this.inline && content.firstElementChild?.localName === 'p') content.firstElementChild.replaceWith(...content.firstElementChild.childNodes)
    box.append(content)

    const edit = (offset: number): void => {
      view.dispatch({ selection: { anchor: view.posAtDOM(box) + offset }, scrollIntoView: true })
      view.focus()
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'md-edit'
    button.textContent = '</>'
    button.title = 'Edit the HTML'
    button.addEventListener('click', () => edit(0))
    box.append(button)

    box.addEventListener('mousedown', (event) => {
      const target = event.target as Element
      // These do something of their own when clicked; the button is there for editing them.
      if (event.button !== 0 || target.closest('summary, video, audio, .md-edit')) return
      event.preventDefault()
      const link = target.closest<HTMLElement>('[data-href]')
      if (link && (event.metaKey || event.ctrlKey)) link.dispatchEvent(new CustomEvent('follow-link', { bubbles: true, detail: link.dataset.href }))
      else edit(clickedAt(event, this.source))
    })
    // None of these bubble, so they are caught on the way down.
    for (const name of ['load', 'loadedmetadata', 'toggle']) box.addEventListener(name, () => view.requestMeasure(), true)
    box.addEventListener('error', ({ target }) => {
      const media = (target as Element).closest('img, video, audio')
      if (!media) return
      const note = document.createElement('span')
      note.className = 'md-missing'
      note.textContent = `Not found: ${media.getAttribute('alt') || decodeURIComponent(media.getAttribute('src') ?? '').split('/').pop()}`
      media.replaceWith(note)
      view.requestMeasure()
    }, true)
    return box
  }
}

/** Inline tags that only change how the words between them look. */
export const INLINE_TAGS: Record<string, string> = {
  ...Object.fromEntries(['sub', 'sup', 'u', 'ins', 'small', 'q', 'cite', 'var', 'abbr', 'span', 'dfn', 'big'].map((tag) => [tag, ''])),
  ...Object.fromEntries(['b', 'strong', 'i', 'em', 's', 'del', 'strike', 'code', 'tt', 'samp', 'kbd', 'mark'].map((tag) => [tag, LOOKS[tag]])),
}

/** The colours and type an inline tag asks for. Anything that could move it around the window is left out. */
export function textStyle(tag: string): string {
  const style = /\sstyle=(?:"([^"]*)"|'([^']*)')/i.exec(tag)
  return (style?.[1] ?? style?.[2] ?? '')
    .split(';')
    .filter((rule) => /^\s*(color|background(-color)?|font(-\w+)?|text-decoration|letter-spacing)\s*:/i.test(rule) && !/url\(/i.test(rule))
    .join(';')
}
