import { useEffect, useRef, useState } from 'react'
import { useMenu } from '../useMenu'
import type { useTimer } from '../useTimer'

const [SHORTEST, LONGEST] = [1, 180]
const PRESETS = [5, 10, 15, 25, 45, 60]
const fit = (minutes: number): number => Math.min(LONGEST, Math.max(SHORTEST, minutes))
/** The next multiple of five in either direction. */
const step = (minutes: number, up: boolean): number => fit(up ? (Math.floor(minutes / 5) + 1) * 5 : (Math.ceil(minutes / 5) - 1) * 5)

interface Props {
  timer: ReturnType<typeof useTimer>
  minutes: number
  hint: string
  onToggle(): void
  onMinutes(minutes: number): void
}

/** The countdown. Click it to set a time and start, or to pause while it runs. */
export function TimerMenu({ timer, minutes, hint, onToggle, onMinutes }: Props) {
  const { open, setOpen, root } = useMenu()
  const button = useRef<HTMLButtonElement>(null)
  const [typed, setTyped] = useState(String(minutes))
  useEffect(() => setTyped(String(minutes)), [minutes, open])
  useEffect(() => {
    if (timer.running) setOpen(false)
  }, [timer.running, setOpen])

  // Scrolling over the timer also sets it, five minutes a notch.
  useEffect(() => {
    const el = button.current!
    let turned = 0
    const wheel = (event: WheelEvent): void => {
      event.preventDefault()
      turned += event.deltaY
      if (Math.abs(turned) < 30) return
      onMinutes(step(minutes, turned < 0))
      turned = 0
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [minutes, onMinutes])

  const started = !timer.finished && !timer.fresh

  return (
    <div className="timer" ref={root}>
      <button
        ref={button}
        type="button"
        className={`nav-item${timer.finished ? ' lit' : ''}`}
        title={timer.running ? 'Pause' : 'Set the timer'}
        aria-label={`Timer ${timer.label}, ${timer.running ? 'running' : 'paused'}`}
        aria-expanded={open}
        onClick={() => (timer.running ? onToggle() : setOpen(!open))}
      >
        <i>[{hint}]</i> {timer.finished ? 'Time' : timer.label}
      </button>
      {open && (
        <div className="menu">
          <form
            className="minutes"
            onSubmit={(event) => {
              event.preventDefault()
              onToggle()
            }}
          >
            <button type="button" aria-label="Less time" disabled={minutes <= SHORTEST} onClick={() => onMinutes(step(minutes, false))}>−</button>
            <label>
              <input
                autoFocus
                inputMode="numeric"
                aria-label="Minutes"
                value={typed}
                onFocus={(event) => event.target.select()}
                onChange={(event) => {
                  const digits = event.target.value.replace(/\D/g, '').slice(0, 3)
                  setTyped(digits)
                  if (Number(digits)) onMinutes(fit(Number(digits)))
                }}
                onBlur={() => setTyped(String(minutes))}
              />
              min
            </label>
            <button type="button" aria-label="More time" disabled={minutes >= LONGEST} onClick={() => onMinutes(step(minutes, true))}>+</button>
          </form>
          <div className="presets">
            {PRESETS.map((preset) => (
              <button key={preset} type="button" aria-pressed={preset === minutes} onClick={() => onMinutes(preset)}>{preset}</button>
            ))}
          </div>
          <div className="timer-actions">
            <button type="button" className="solid" onClick={onToggle}>{started ? 'Resume' : 'Start'}</button>
            {started && <button type="button" onClick={() => timer.reset()}>Reset</button>}
          </div>
        </div>
      )}
    </div>
  )
}
