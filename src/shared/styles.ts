import type { Scheme } from './types'

/**
 * The designs you can switch between. Each has a CSS file of the same name in
 * styles/themes. The backgrounds repeat its --bg, because the window itself is
 * painted before any CSS loads.
 */
export const STYLES: { id: string; name: string; background: Record<Scheme, string> }[] = [
  { id: 'claude', name: 'Claude', background: { dark: '#141413', light: '#faf9f5' } },
  { id: 'medium', name: 'Medium', background: { dark: '#171717', light: '#ffffff' } },
  { id: 'openai', name: 'OpenAI', background: { dark: '#000000', light: '#ffffff' } },
]

/** Falls back to the first style when settings name one that no longer exists. */
export const styleNamed = (id: string) => STYLES.find((style) => style.id === id) ?? STYLES[0]
