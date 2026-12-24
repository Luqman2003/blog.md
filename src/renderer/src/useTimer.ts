import { useCallback, useEffect, useRef, useState } from 'react'

/** Counts down against the clock, so a sleeping laptop or a throttled window can't stretch it. */
export function useTimer(minutes: number) {
  const full = minutes * 60_000
  const [left, setLeft] = useState(full)
  const [running, setRunning] = useState(false)
  const end = useRef(0)

  useEffect(() => {
    if (!running) return
    end.current = Date.now() + left
    const tick = setInterval(() => {
      const next = Math.max(0, end.current - Date.now())
      setLeft(next)
      if (!next) setRunning(false)
    }, 200)
    return () => clearInterval(tick)
    // `left` is only the starting point for a run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running])

  const toggle = useCallback(() => {
    if (!running && !left) setLeft(full)
    setRunning(!running)
  }, [running, left, full])

  const reset = useCallback((toMinutes = minutes) => {
    setRunning(false)
    setLeft(toMinutes * 60_000)
  }, [minutes])

  const seconds = Math.ceil(left / 1000)
  const label = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
  return { label, running, finished: left === 0, fresh: left === full, toggle, reset }
}
