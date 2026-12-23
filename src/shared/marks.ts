/**
 * One pen nib, drawn in the manner of each style. `icon` fills a 1024 square
 * and becomes the app icon; `logo` is the same nib on its own for the top
 * corner of the window, where it takes its colors from the page.
 */
export interface Mark {
  background: string
  icon: string
  logo: { viewBox: string; art: string }
}

const CELL = 824 / 24
const NIB = [
  '..dddddd..', '..dddddd..', '..cccccc..', '.cccccccc.', '.cccccccc.', 'cccc..cccc', 'cccc..cccc', 'ccccddcccc', 'ccccddcccc',
  '.cccddccc.', '.cccddccc.', '..ccddcc..', '..ccddcc..', '...cddc...', '...cddc...', '....cc....', '....cc....',
]
const CLAY: Record<string, string> = { c: '#d97757', d: '#b85c3e' }

/** Turns rows of letters into rectangles, one per run of the same letter. */
function pixels(rows: string[], left: number, top: number, cell: number, colors: Record<string, string>): string {
  return rows
    .flatMap((row, y) =>
      [...row.matchAll(/([a-z])\1*/g)].map(
        (run) =>
          `<rect x="${left + run.index * cell}" y="${top + y * cell}" width="${run[0].length * cell}" height="${cell}" fill="${colors[run[1]]}"/>`,
      ),
    )
    .join('')
}

const box = (x: number, y: number, w: number, h: number, fill: string): string =>
  `<rect x="${100 + x * CELL}" y="${100 + y * CELL}" width="${w * CELL}" height="${h * CELL}" fill="${fill}"/>`
const flakes = [[4, 5], [5, 2], [3, 11], [18, 4], [20, 13], [5, 15]].map(([x, y]) => box(x, y, 1, 1, '#4a4945')).join('')
  + [[5, 8], [19, 8]].map(([x, y]) => box(x, y, 1, 1, '#87867f')).join('')
const drift = box(0, 21, 24, 3, '#faf9f5') + box(2, 20, 20, 1, '#faf9f5') + box(5, 19, 5, 1, '#faf9f5') + box(14, 19, 4, 1, '#faf9f5')

/** A solid nib with its slit cut out, as if printed. */
const inkNib = `<path fill-rule="evenodd" d="M424 214h176a10 10 0 0 1 10 10v44a10 10 0 0 1-10 10H424a10 10 0 0 1-10-10v-44a10 10 0 0 1 10-10ZM420 302h184c10 74 66 112 66 194 0 92-104 156-151 262V534a36 36 0 1 0-14 0v224c-47-106-151-170-151-262 0-82 56-120 66-194Z"/>`
const inkDots = [416, 512, 608].map((x) => `<circle cx="${x}" cy="826" r="19"/>`).join('')

/** The same nib as a single line of even weight. */
const lineNib = `<path d="M436 262h152M428 340h168l68 158-152 244-152-244ZM512 548v194"/><circle cx="512" cy="506" r="42"/>`

export const MARKS: Record<string, Mark> = {
  claude: {
    background: '#141413',
    icon: `<g shape-rendering="crispEdges">${flakes}${drift}${pixels(NIB, 100 + 7 * CELL, 100 + 3 * CELL, CELL, CLAY)}</g>`,
    logo: { viewBox: '0 0 10 17', art: `<g shape-rendering="crispEdges">${pixels(NIB, 0, 0, 1, CLAY)}</g>` },
  },
  medium: {
    background: '#ffffff',
    icon: `<g fill="#191919">${inkNib}${inkDots}</g>`,
    logo: { viewBox: '340 200 344 572', art: `<g fill="currentColor">${inkNib}</g>` },
  },
  openai: {
    background: '#000000',
    icon: `<g fill="none" stroke="#fff" stroke-width="38" stroke-linecap="round" stroke-linejoin="round">${lineNib}<path d="M330 814c62-44 122-44 182 0s120 44 182 0"/></g>`,
    logo: {
      viewBox: '330 232 364 540',
      art: `<g fill="none" stroke="currentColor" stroke-width="40" stroke-linecap="round" stroke-linejoin="round">${lineNib}</g>`,
    },
  },
}
