import type { Scheme } from './types'

/** Drift's mark: one snowdrift under a plain sky, on a 1024 square with rounded corners. */
export const DRIFT = 'M0 640C200 480 330 480 512 610S830 740 1024 560V1024H0Z'
export const TILE = { x: 100, y: 100, width: 824, height: 824, rx: 185 }

export const MARK: Record<Scheme, { sky: string; drift: string }> = {
  light: { sky: '#d97757', drift: '#faf9f5' },
  dark: { sky: '#141413', drift: '#d97757' },
}
