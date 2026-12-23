import { CELL, dot, noise, type Scene } from './engine'

/** Fireflies: they wander on the grid and blink on their own clocks. */
export function summer(): Scene {
  let columns = 0
  let rows = 0
  return {
    resize(width, height) {
      columns = Math.ceil(width / CELL)
      rows = Math.ceil(height / CELL)
    },
    draw({ ctx, tick, ink, accent }) {
      const count = Math.round(columns * rows * 0.006)
      for (let i = 0; i < count; i++) {
        const t = tick / (50 + noise(i, 1) * 50)
        const column = Math.round(noise(i, 2) * columns + Math.sin(t + i) * 7 + Math.sin(t * 2.3 + i * 2) * 2)
        const row = Math.round(noise(i, 3) * rows + Math.cos(t * 1.3 + i) * 5)
        const blink = Math.sin(tick / (9 + noise(i, 4) * 12) + i * 3)
        ctx.fillStyle = blink > 0.35 ? accent : ink
        dot(ctx, column, row, blink > 0.75 ? 3 : blink > 0.35 ? 2.2 : 1.2)
      }
    },
  }
}
