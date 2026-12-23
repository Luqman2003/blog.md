import { useState, type KeyboardEvent } from 'react'
import { getMeta } from '../../../shared/frontmatter'
import { PIXELGRAM_NAMES, PIXELGRAMS, pixelgramFor } from '../pixelgrams'
import { Pixels } from './Pixels'

interface Props {
  meta: string[]
  path: string
  /** Styles without labels show each detail's name as its placeholder. */
  plain: boolean
  onChange(key: string, value: string): void
  onTitleDone(): void
  onLeave(): void
}

/** `2026-12-21` reads as `Dec 21, 2026`; anything else is shown as typed. */
function prettyDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return value
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function PostHeader({ meta, path, plain, onChange, onTitleDone, onLeave }: Props) {
  const icon = pixelgramFor(getMeta(meta, 'icon'), path)

  // Enter walks from the title to the description and then into the text.
  const next = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    const fields = [...event.currentTarget.closest('header')!.querySelectorAll<HTMLElement>('textarea')]
    const following = fields[fields.indexOf(event.currentTarget) + 1]
    if (following) following.focus()
    else onLeave()
  }

  return (
    <header className="post-header">
      <button
        type="button"
        className="tile"
        title="Change the picture"
        aria-label={`Picture: ${icon}. Change it`}
        onClick={() => onChange('icon', PIXELGRAM_NAMES[(PIXELGRAM_NAMES.indexOf(icon) + 1) % PIXELGRAM_NAMES.length])}
      >
        <Pixels rows={PIXELGRAMS[icon]} />
      </button>
      <Field className="title" label="Title" metaKey="title" {...{ meta, onChange, next }} onBlur={onTitleDone} />
      <Field className="standfirst" label="What is it about?" metaKey="description" {...{ meta, onChange, next }} />
      <dl>
        <Detail label="author" metaKey="author" {...{ meta, plain, onChange, next }} />
        <Detail label="category" metaKey="category" {...{ meta, plain, onChange, next }} />
        <Detail label="published" metaKey="date" format={prettyDate} {...{ meta, plain, onChange, next }} />
      </dl>
    </header>
  )
}

interface FieldProps {
  label: string
  metaKey: string
  meta: string[]
  onChange(key: string, value: string): void
  next(event: KeyboardEvent<HTMLElement>): void
}

/**
 * Stored values are trimmed, so while a field has focus it shows its own draft.
 * Without that, typing a space at the end of a word would lose the space.
 */
function useDraft({ meta, metaKey, onChange }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const stored = getMeta(meta, metaKey)
  return {
    editing: draft !== null,
    value: draft ?? stored,
    onFocus: () => setDraft(stored),
    onBlur: () => setDraft(null),
    onChange: (event: { target: { value: string } }) => {
      setDraft(event.target.value)
      onChange(metaKey, event.target.value)
    },
  }
}

function Field({ className, onBlur, ...props }: FieldProps & { className: string; onBlur?(): void }) {
  const { editing: _editing, ...draft } = useDraft(props)
  return (
    <textarea
      {...draft}
      className={className}
      rows={1}
      aria-label={props.label}
      placeholder={props.label}
      onKeyDown={props.next}
      onBlur={() => {
        draft.onBlur()
        onBlur?.()
      }}
    />
  )
}

function Detail({ format = (value) => value, plain, ...props }: FieldProps & { plain: boolean; format?(value: string): string }) {
  const { editing, ...draft } = useDraft(props)
  return (
    <div className={props.label}>
      <dt>{props.label}</dt>
      <dd>
        <input {...draft} value={editing ? draft.value : format(draft.value)} aria-label={props.label} title={props.label} placeholder={plain ? props.label : '—'} onKeyDown={props.next} />
      </dd>
    </div>
  )
}
