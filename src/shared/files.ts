/** Files that go in a post: what they are, and how a post points at them. */

/** What the window can show by itself. Everything else becomes a link. */
const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  // A .mov is close enough to an .mp4 to play, but only when it is called one.
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac',
}

export const ASSETS = 'assets'
export const TEXT_FILE = /\.(md|markdown|mdx|txt)$/i

export const typeOf = (name: string): string | undefined => TYPES[/\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? '']
export const kindOf = (name: string): 'image' | 'video' | 'audio' | 'file' =>
  (typeOf(name)?.split('/')[0] as 'image' | 'video' | 'audio' | undefined) ?? 'file'

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part // A stray % in a file name; use it as written.
  }
}

/** The library path an address in a post points to, or null when it leads somewhere else, like the web. */
export function resolveAddress(address: string, folder: string): string | null {
  const clean = address.replace(/^<|>$/g, '')
  if (!clean || /^([a-z][\w+.-]*:|\/\/|#)/i.test(clean)) return null
  const parts = clean.startsWith('/') ? [] : folder.split('/').filter(Boolean)
  for (const part of clean.split('/').map(decode)) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

/** The address to write in a post in `folder` for a file in the library. */
export function addressOf(path: string, folder: string): string {
  const to = path.split('/')
  const from = folder.split('/').filter(Boolean)
  while (from.length && to.length > 1 && from[0] === to[0]) {
    from.shift()
    to.shift()
  }
  const encode = (part: string): string => encodeURIComponent(part).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`)
  return [...from.map(() => '..'), ...to.map(encode)].join('/')
}

/** The markdown that puts a file in a post. */
export function embed(path: string, folder: string, name: string): string {
  const address = addressOf(path, folder)
  const kind = kindOf(path)
  if (kind === 'image') return `![](${address})`
  if (kind === 'file') return `[${name.replace(/[[\]\\]/g, '\\$&')}](${address})`
  return `<${kind} src="${address}" controls></${kind}>`
}

const ADDRESS = /(\]\(\s*)(<[^>\n]+>|[^\s()<>]+(?:\([^\s()]*\)[^\s()]*)*)|(\b(?:src|href|srcset)=(["']))(.*?)\4/gi

/**
 * Keeps a post's files attached after it moves from one folder to another. `moved` says where a
 * path is now, as a whole folder can move along, or null for anything that isn't there.
 */
export async function relink(text: string, from: string, to: string, moved: (path: string) => Promise<string | null>): Promise<string> {
  let result = ''
  let last = 0
  for (const match of text.matchAll(ADDRESS)) {
    const address = match[2] ?? match[5]
    const before = resolveAddress(address, from)
    const now = before && (await moved(before))
    if (!now || resolveAddress(address, to) === now) continue
    const start = match.index + (match[1] ?? match[3]).length
    result += text.slice(last, start) + addressOf(now, to)
    last = start + address.length
  }
  return result + text.slice(last)
}
