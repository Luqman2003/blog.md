import type { ReactNode } from 'react'

/** A window with a side panel, drawn the way each style draws things. */
const ICONS: Record<string, ReactNode> = {
  // Square pixels, two units thick.
  claude: (
    <g fill="currentColor" shapeRendering="crispEdges">
      <path fillRule="evenodd" d="M3 3H21V5H23V19H21V21H3V19H1V5H3ZM3 5V19H21V5Z" />
      <rect className="pane" x="5" y="7" width="4" height="10" />
    </g>
  ),
  // A fine line, like the rest of Medium's icons.
  medium: (
    <g fill="none" stroke="currentColor">
      <rect x="2.5" y="4.5" width="19" height="15" rx="1.5" />
      <path d="M8.5 4.5v15" />
      <path className="pane" d="M4.5 8h2M4.5 10.5h2M4.5 13h2" strokeLinecap="round" />
    </g>
  ),
  // Heavier and rounder, with a loose bar inside.
  openai: (
    <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <rect x="2.5" y="4" width="19" height="16" rx="5" />
      <path className="pane" d="M7.5 8.5v7" />
    </g>
  ),
}

export function SidebarButton({ style, open, hint, onClick }: { style: string; open: boolean; hint: string; onClick: () => void }) {
  return (
    <button type="button" className="sidebar-button" title={`${open ? 'Hide' : 'Show'} files (${hint})`} aria-label="Files" aria-expanded={open} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[style]}</svg>
    </button>
  )
}
