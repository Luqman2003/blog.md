import { DRIFT, MARK, TILE } from '../../../shared/mark'
import type { Scheme } from '../../../shared/types'

/** The app icon, in the page's light or dark version. */
export function Logo({ scheme }: { scheme: Scheme }) {
  const { sky, drift } = MARK[scheme]
  return (
    <svg viewBox={`${TILE.x} ${TILE.y} ${TILE.width} ${TILE.height}`} aria-hidden="true">
      <clipPath id="tile">
        <rect {...TILE} />
      </clipPath>
      <g clipPath="url(#tile)">
        <rect width="1024" height="1024" fill={sky} />
        <path d={DRIFT} fill={drift} />
      </g>
    </svg>
  )
}
