import { useEffect, useRef } from 'react'
import type { Season } from '../../../shared/types'
import { startWeather } from '../weather/engine'

export function Weather({ season, words }: { season: Season; words: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const growth = useRef(0)
  growth.current = Math.min(1, words / 500)
  useEffect(() => startWeather(canvas.current!, season, () => growth.current), [season])
  return <canvas ref={canvas} className="weather" data-season={season} aria-hidden="true" />
}
