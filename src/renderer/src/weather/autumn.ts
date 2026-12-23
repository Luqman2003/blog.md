import { CELL, noise, type Scene } from './engine'

const PIXEL = 3
// One leaf, turning as it falls.
const LEAF = [
  ['..##.', '.####', '####.', '.##..', '#....'],
  ['..#..', '.###.', '.###.', '.###.', '..#..'],
  ['.##..', '####.', '.####', '..##.', '....#'],
  ['.....', '.###.', '#####', '.###.', '.....'],
]

export function autumn(): Scene {
  let columns = 0
  let rows = 0
  return {
    resize(width, height) {
      columns = Math.ceil(width / CELL)
      rows = Math.ceil(height / CELL) + 6
    },
    draw({ ctx, tick, ink, accent }) {
      const count = Math.round(columns * rows * 0.0032)
      for (let i = 0; i < count; i++) {
        const hold = 3 + Math.floor(noise(i, 2) * 3)
        const steps = Math.floor(tick / hold + noise(i, 3) * rows)
        const lap = Math.floor(steps / rows)
        const swing = steps / 5 + i
        const column = Math.floor(noise(i, lap + 4) * columns) + Math.round(Math.sin(swing) * 3)
        const sprite = LEAF[((Math.round(swing / 1.6) % LEAF.length) + LEAF.length) % LEAF.length]
        ctx.fillStyle = noise(i, 5) < 0.4 ? accent : ink
        paint(ctx, sprite, column * CELL, ((steps % rows) - 3) * CELL)
      }
    },
  }
}

export function paint(ctx: CanvasRenderingContext2D, sprite: string[], x: number, y: number): void {
  sprite.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) if (row[c] === '#') ctx.fillRect(x + c * PIXEL, y + r * PIXEL, PIXEL, PIXEL)
  })
}
