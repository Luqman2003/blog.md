import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { search, searchKeymap } from '@codemirror/search'
import { EditorSelection, EditorState, Prec, type StateCommand } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { livePreview } from './livePreview'

export interface EditorHandle {
  focus(): void
  goToLine(line: number): void
  measure(): void
  /** The line at a height on screen, or 0 when that is above the text. */
  lineAt(y: number): number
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

/** Wraps the selection in a marker, or unwraps it when it is already there. */
function toggleMark(mark: string): StateCommand {
  return ({ state, dispatch }) => {
    const size = mark.length
    dispatch(
      state.update(
        state.changeByRange((range) => {
          const wrapped = state.sliceDoc(range.from - size, range.from) === mark && state.sliceDoc(range.to, range.to + size) === mark
          if (wrapped) {
            return {
              changes: [{ from: range.from - size, to: range.from }, { from: range.to, to: range.to + size }],
              range: EditorSelection.range(range.from - size, range.to - size),
            }
          }
          return {
            changes: [{ from: range.from, insert: mark }, { from: range.to, insert: mark }],
            range: EditorSelection.range(range.from + size, range.to + size),
          }
        }),
        { userEvent: 'input', scrollIntoView: true },
      ),
    )
    return true
  }
}

export function Editor({ ref, docId, text, folder, placeholder: hint, deleteLocked, onChange }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const latest = useRef({ onChange, deleteLocked })
  latest.current = { onChange, deleteLocked }

  useImperativeHandle(ref, () => ({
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
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          Prec.high(keymap.of([{ key: 'Mod-b', run: toggleMark('**') }, { key: 'Mod-i', run: toggleMark('*') }])),
          keymap.of([...markdownKeymap, ...findKeymap, indentWithTab, ...historyKeymap, ...defaultKeymap]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', 'aria-label': 'Entry' }),
          EditorView.scrollMargins.of(() => ({ top: 60, bottom: 120 })),
          placeholder(hint),
          syntaxHighlighting(highlight),
          livePreview(folder),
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
              void window.api.openExternal(link.dataset.href!)
              return true
            },
          }),
        ],
      }),
    })
    view.current = editor
    return () => editor.destroy()
    // The editor owns the text after this point; only a new document rebuilds it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId])

  return <div ref={host} className="editor" />
}
