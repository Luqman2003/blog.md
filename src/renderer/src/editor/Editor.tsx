import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { markdownKeys, wrap } from './commands'
import { insertBlock, slashMenu, spotAt, type Spot } from './insert'
import { livePreview, postFolder } from './livePreview'

export interface EditorHandle {
  focus(): void
  goToLine(line: number): void
  measure(): void
  /** The line at a height on screen, or 0 when that is above the text. */
  lineAt(y: number): number
  /** Shows where files held over the page would land. Null when they have gone. */
  aim(y: number | null): void
  /** Puts files in the post, at a height on screen or else at the cursor. */
  insertFiles(files: File[], y?: number): Promise<void>
  insertText(text: string, y: number): void
}

interface Props {
  ref: Ref<EditorHandle>
  /** Changing this replaces the document and its undo history. */
  docId: string
  text: string
  folder: string
  placeholder: string
  deleteLocked: boolean
  onChange(text: string): void
  /** Takes a file into the library. Resolves to the markdown for it, or nothing when that failed. */
  addFile(file: File): Promise<string | undefined>
  onLink(address: string): void
}

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: 'var(--syn-purple)' },
  { tag: [t.string, t.number, t.bool, t.null], color: 'var(--syn-green)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.tagName], color: 'var(--syn-blue)' },
  { tag: [t.typeName, t.className, t.attributeName, t.operator], color: 'var(--syn-cyan)' },
  { tag: t.comment, color: 'var(--ink-3)' },
  { tag: [t.processingInstruction, t.url, t.contentSeparator], color: 'var(--ink-3)' },
])

/** The editor's own Mod-d selects the next matching word, which would swallow the shortcut for deleting. */
const findKeymap = searchKeymap.filter(({ key }) => key !== 'Mod-d')

export function Editor({ ref, docId, text, folder, placeholder: hint, deleteLocked, onChange, addFile, onLink }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const latest = useRef({ onChange, addFile, onLink, deleteLocked })
  latest.current = { onChange, addFile, onLink, deleteLocked }
  const marker = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const inFolder = useRef(new Compartment())

  const insertFiles = async (files: File[], y?: number): Promise<void> => {
    const editor = view.current
    if (!editor) return
    const { doc } = editor.state
    const spot = y === undefined ? null : spotNear(editor, y).spot
    const added: string[] = []
    for (const file of files) {
      const text = await latest.current.addFile(file)
      if (text) added.push(text)
    }
    // Copying a big video takes a moment, and the post may have changed or been closed since.
    if (!added.length || view.current !== editor) return
    const { state } = editor
    editor.dispatch(insertBlock(state, spot && state.doc.eq(doc) ? spot : spotAt(state, state.selection.main.head), added.join('\n\n'), !spot))
    editor.focus()
  }

  useImperativeHandle(ref, () => ({
    insertFiles,
    insertText(text, y) {
      const editor = view.current
      if (!editor) return
      editor.dispatch(insertBlock(editor.state, spotNear(editor, y).spot, text, false))
      editor.focus()
    },
    aim(y) {
      const editor = view.current
      if (!editor || !marker.current) return
      marker.current.hidden = y === null
      if (y !== null) marker.current.style.top = `${spotNear(editor, y).y - host.current!.getBoundingClientRect().top}px`
    },
    focus: () => view.current?.focus(),
    measure: () => view.current?.requestMeasure(),
    lineAt(y) {
      const editor = view.current
      if (!editor || y < editor.documentTop) return 0
      return editor.state.doc.lineAt(editor.lineBlockAtHeight(y - editor.documentTop).from).number
    },
    goToLine(number) {
      const editor = view.current
      if (!editor) return
      const { from, to } = editor.state.doc.line(Math.min(number, editor.state.doc.lines))
      editor.dispatch({ selection: { anchor: to }, effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: 24 }) })
      editor.focus()
    },
  }))

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: text,
        extensions: [
          history(),
          search({ top: true }),
          markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: false }),
          Prec.high(keymap.of(markdownKeys)),
          EditorView.inputHandler.of((view, _from, _to, typed) => {
            const tr = view.composing ? null : wrap(view.state, typed)
            if (tr) view.dispatch(tr)
            return tr !== null
          }),
          keymap.of([...findKeymap, ...historyKeymap, ...defaultKeymap]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', 'aria-label': 'Entry' }),
          EditorView.scrollMargins.of(() => ({ top: 60, bottom: 120 })),
          placeholder(hint),
          syntaxHighlighting(highlight),
          inFolder.current.of(postFolder.of(folder)),
          livePreview,
          slashMenu(() => picker.current?.click()),
          // With deleting off, the only way is forward: no backspace, cut or undo.
          // Undo skips transaction filters, so its key and its menu item are caught here.
          EditorState.transactionFilter.of((tr) => (latest.current.deleteLocked && tr.isUserEvent('delete') ? [] : tr)),
          Prec.highest([
            keymap.of([{ key: 'Mod-z', run: () => latest.current.deleteLocked }, { key: 'Mod-u', run: () => latest.current.deleteLocked }]),
            EditorView.domEventHandlers({
              beforeinput(event) {
                if (!latest.current.deleteLocked || event.inputType !== 'historyUndo') return false
                event.preventDefault()
                return true
              },
            }),
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) latest.current.onChange(update.state.doc.toString())
          }),
          EditorView.domEventHandlers({
            click(event) {
              const link = (event.target as HTMLElement).closest<HTMLElement>('[data-href]')
              if (!link || !(event.metaKey || event.ctrlKey)) return false
              latest.current.onLink(link.dataset.href!)
              return true
            },
            paste(event) {
              const files = [...(event.clipboardData?.files ?? [])]
              if (!files.length) return false
              // Spreadsheets and the like copy a picture of the text next to the text itself, which is what was meant.
              const text = event.clipboardData!.getData('text/plain').trim()
              if (text && !files.some(({ name }) => text.includes(name))) return false
              event.preventDefault()
              void insertFiles(files)
              return true
            },
          }),
        ],
      }),
    })
    view.current = editor
    const follow = (event: Event): void => latest.current.onLink((event as CustomEvent<string>).detail)
    editor.dom.addEventListener('follow-link', follow)
    return () => {
      view.current = null
      editor.destroy()
    }
    // The editor owns the text after this point; only a new document rebuilds it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId])

  // A post that moves to another folder keeps its editor, but finds its photos from the new place.
  useEffect(() => {
    view.current?.dispatch({ effects: inFolder.current.reconfigure(postFolder.of(folder)) })
  }, [folder])

  return (
    <div ref={host} className="editor">
      <div ref={marker} className="drop-line" hidden />
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = [...event.target.files!]
          event.target.value = ''
          void insertFiles(files)
        }}
      />
    </div>
  )
}

/** The gap between blocks nearest to a height on screen. */
function spotNear(view: EditorView, y: number): { spot: Spot; y: number } {
  const { left, width } = view.contentDOM.getBoundingClientRect()
  const pos = view.posAtCoords({ x: left + width / 2, y }, false)
  const after = spotAt(view.state, pos)
  const before = spotAt(view.state, pos, true)
  const edge = (at: number, side: 'top' | 'bottom'): number => view.documentTop + view.lineBlockAt(at)[side]
  const top = edge(before.from, 'top')
  const bottom = edge(after.to, 'bottom')
  if (after.side === 'here') return { spot: after, y: (top + bottom) / 2 }
  return before.side === 'before' && y < (top + bottom) / 2 ? { spot: before, y: top } : { spot: after, y: bottom }
}
