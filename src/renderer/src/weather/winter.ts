import { CELL, dot, noise, type Scene } from './engine'

export function winter(): Scene {
  let columns = 0
  let rows = 0
  return {
    resize(width, height) {
      columns = Math.ceil(width / CELL)
      rows = Math.ceil(height / CELL) + 2
    },
    draw({ ctx, tick, ink }) {
      ctx.fillStyle = ink
      const count = Math.round(columns * rows * 0.0145)
      for (let i = 0; i < count; i++) {
        const big = noise(i, 1) < 0.2
        // Flakes hold each cell for a few frames, and bigger ones fall faster.
        const hold = big ? 3 : 4 + Math.floor(noise(i, 2) * 4)
        const steps = Math.floor(tick / hold + noise(i, 3) * rows)
        const lap = Math.floor(steps / rows)
        const sway = Math.round(Math.sin(steps / 7 + i) * 0.9)
        const column = (Math.floor(noise(i, lap + 4) * columns) + sway + columns) % columns
        dot(ctx, column, (steps % rows) - 1, big ? 2.4 : 1.35)
      }
    },
  }
}
