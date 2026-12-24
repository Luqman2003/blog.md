import type { Scheme } from './types'

/**
 * The app's mark: "b." for blog.md, on a 1024 square with rounded corners. One filled path: the stem,
 * the bowl, the hole in the bowl (drawn the other way round, so it stays empty) and the dot.
 */
export const GLYPH = [
  'M274 280H357V742H274Z',
  'M283 562a180 180 0 1 1 360 0a180 180 0 1 1-360 0Z',
  'M366 562a97 97 0 1 0 194 0a97 97 0 1 0-194 0Z',
  'M646 690a52 52 0 1 1 104 0a52 52 0 1 1-104 0Z',
].join('')
export const TILE = { x: 100, y: 100, width: 824, height: 824, rx: 185 }

export type MarkName = 'color' | 'mono'

export const MARKS: Record<MarkName, Record<Scheme, { tile: string; glyph: string }>> = {
  color: { light: { tile: '#d97757', glyph: '#faf9f5' }, dark: { tile: '#141413', glyph: '#d97757' } },
  mono: { light: { tile: '#ffffff', glyph: '#141414' }, dark: { tile: '#141414', glyph: '#ffffff' } },
}
