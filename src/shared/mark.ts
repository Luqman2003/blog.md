import type { Scheme } from './types'

/** The app's mark: one snowdrift under a plain sky, on a 1024 square with rounded corners. */
export const DRIFT = 'M0 640C200 480 330 480 512 610S830 740 1024 560V1024H0Z'
export const TILE = { x: 100, y: 100, width: 824, height: 824, rx: 185 }

export type MarkName = 'color' | 'mono'

export const MARKS: Record<MarkName, Record<Scheme, { sky: string; drift: string }>> = {
  color: { light: { sky: '#d97757', drift: '#faf9f5' }, dark: { sky: '#141413', drift: '#d97757' } },
  mono: { light: { sky: '#ffffff', drift: '#141414' }, dark: { sky: '#141414', drift: '#ffffff' } },
}
