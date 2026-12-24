import { useEffect, useRef, useState } from 'react'

/** A menu that closes on Escape or a click anywhere outside it. */
export function useMenu() {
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

  return { open, setOpen, root }
}
