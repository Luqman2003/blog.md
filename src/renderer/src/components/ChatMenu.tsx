import { useEffect, useRef, useState } from 'react'

const PROMPT = `Below is something I just wrote without stopping to edit. Read it like a friend who knows me well, not a therapist or an editor.

Tell me what you think I am really getting at, including anything I seem to be circling without saying. Connect the parts that belong together. Be warm and direct, disagree where you honestly do, and skip the summary: I know what I wrote. Finish with the one question you would most want to ask me.

Here it is:

`

const PLACES = [
  { name: 'Claude', url: 'https://claude.ai/new' },
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
]

/** Copies the entry with a prompt, then opens a chat to paste it into. The text itself never goes in the address. */
export function ChatMenu({ text, words }: { text: string; words: number }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const dismiss = (event: Event): void => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false)
    }
    addEventListener('pointerdown', dismiss)
    addEventListener('keydown', dismiss)
    return () => {
      removeEventListener('pointerdown', dismiss)
      removeEventListener('keydown', dismiss)
    }
  }, [open])

  const send = (url?: string): void => {
    void window.drift.copy(PROMPT + text)
    if (url) void window.drift.openExternal(url)
    setOpen(false)
  }

  return (
    <div className="chat" ref={root}>
      <button type="button" className="solid" aria-expanded={open} onClick={() => setOpen(!open)}>
        Talk it over
        <svg viewBox="0 0 12 8" width="12" aria-hidden="true"><path d="M1 1.5 6 6.5l5-5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      </button>
      {open && (
        <div className="chat-menu">
          {words ? (
            <>
              <p>Copies this entry with a prompt. Paste it into the chat that opens.</p>
              {PLACES.map(({ name, url }) => (
                <button key={name} type="button" onClick={() => send(url)}>{name}</button>
              ))}
              <button type="button" onClick={() => send()}>Just copy it</button>
            </>
          ) : (
            <p>Write something first, then talk it over with an AI.</p>
          )}
        </div>
      )}
    </div>
  )
}
