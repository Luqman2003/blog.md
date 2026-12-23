import { paint } from './autumn'
import { noise, type Scene } from './engine'

const PIXEL = 3
const FLOWERS = [
  ['.#.#.', '#####', '.###.', '#####', '.#.#.'],
  ['#.#.#', '#####', '.###.', '..#..', '.....'],
  ['..#..', '.###.', '#####', '.###.', '..#..'],
]

/** A meadow along the bottom edge that comes up as the word count does. */
export function spring(): Scene {
  let plants = 0
  let grown = 0
  return {
    resize(width) {
      plants = Math.floor(width / 13)
    },
    draw({ ctx, width, height, tick, ink, accent, growth }) {
      const target = 0.3 + growth * 0.7
      grown += (target - grown) * 0.04
      const wind = Math.sin(tick / 22) + Math.sin(tick / 9) * 0.4
      for (let i = 0; i < plants; i++) {
        const x = Math.floor(((i + noise(i, 1)) * width) / plants / PIXEL) * PIXEL
        const tall = Math.floor((5 + noise(i, 2) * 26) * Math.max(0, Math.min(1, grown * 1.3 - noise(i, 3) * 0.3)))
        ctx.fillStyle = ink
        let lean = 0
        for (let p = 0; p < tall; p++) {
          lean = Math.round(((p / 26) ** 2) * wind * (2 + noise(i, 4) * 2))
          ctx.fillRect(x + lean * PIXEL, height - (p + 1) * PIXEL, PIXEL, PIXEL)
          if (p > 3 && p % 6 === Math.floor(noise(i, 5) * 6)) {
            ctx.fillRect(x + (lean + (p % 12 < 6 ? 1 : -1)) * PIXEL, height - (p + 2) * PIXEL, PIXEL, PIXEL)
          }
        }
        if (tall > 11 && noise(i, 6) < 0.45) {
          ctx.fillStyle = noise(i, 7) < 0.55 ? accent : ink
          paint(ctx, FLOWERS[i % FLOWERS.length], x + (lean - 2) * PIXEL, height - (tall + 4) * PIXEL)
        }
      }
    },
  }
}
