import type { Season } from '../../../shared/types'
import { autumn } from './autumn'
import { spring } from './spring'
import { summer } from './summer'
import { winter } from './winter'

/** Everything sits on this grid and moves this often. The low rate is the look. */
export const CELL = 9
export const FPS = 12

export interface Frame {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  tick: number
  ink: string
  accent: string
  /** 0 to 1: how much has been written. Spring uses it to grow. */
  growth: number
}

export interface Scene {
  resize(width: number, height: number): void
  draw(frame: Frame): void
}

const scenes: Record<Season, () => Scene> = { winter, spring, summer, autumn }

export function seasonOf(date: Date): Season {
  const month = date.getMonth()
  if (month === 11 || month < 2) return 'winter'
  if (month < 5) return 'spring'
  if (month < 8) return 'summer'
  return 'autumn'
}

export function startWeather(canvas: HTMLCanvasElement, season: Season, growth: () => number): () => void {
  const ctx = canvas.getContext('2d')!
  const scene = scenes[season]()
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let tick = 200
  let width = 0
  let height = 0

  const draw = (): void => {
    const style = getComputedStyle(canvas)
    ctx.clearRect(0, 0, width, height)
    scene.draw({
      ctx, width, height, tick, growth: growth(),
      ink: style.getPropertyValue('--weather-ink'),
      accent: style.getPropertyValue('--weather-accent'),
    })
  }
  const observer = new ResizeObserver(() => {
    width = canvas.clientWidth
    height = canvas.clientHeight
    canvas.width = width * devicePixelRatio
    canvas.height = height * devicePixelRatio
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    scene.resize(width, height)
    draw()
  })
  observer.observe(canvas)
  const timer = setInterval(() => {
    if (document.hidden || still.matches) return
    tick++
    draw()
  }, 1000 / FPS)
  return () => {
    clearInterval(timer)
    observer.disconnect()
  }
}

/** Stable pseudo-random number from 0 to 1. */
export function noise(a: number, b = 0): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return x - Math.floor(x)
}

export function dot(ctx: CanvasRenderingContext2D, column: number, row: number, radius: number): void {
  ctx.beginPath()
  ctx.arc((column + 0.5) * CELL, (row + 0.5) * CELL, radius, 0, Math.PI * 2)
  ctx.fill()
}
