/**
 * Minimal frontmatter editing. It only touches the keys it is asked to change
 * and leaves every other line exactly as it was, so files from Astro, Hugo,
 * Obsidian and friends survive a round trip.
 */
export interface Post {
  /** Lines between the `---` fences, or null when the file has no frontmatter. */
  meta: string[] | null
  body: string
}

export function parsePost(text: string): Post {
  const match = /^---[ \t]*\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)/.exec(text)
  if (!match) return { meta: null, body: text }
  const meta = match[1] === undefined ? [] : match[1].split('\n')
  // A document can open with a horizontal rule, which is not frontmatter.
  const first = meta.find((line) => line.trim() && !line.trim().startsWith('#'))
  if (first !== undefined && !/^[\w-]+[ \t]*:/.test(first)) return { meta: null, body: text }
  return { meta, body: text.slice(match[0].length).replace(/^\n/, '') }
}

export function composePost({ meta, body }: Post): string {
  if (!meta) return body
  return ['---', ...meta, '---', '', body].join('\n')
}

function findKey(meta: string[], key: string): { start: number; end: number } | null {
  const start = meta.findIndex((line) => line.startsWith(key) && /^[ \t]*:/.test(line.slice(key.length)))
  if (start < 0) return null
  let end = start + 1
  while (end < meta.length && /^([ \t]+\S|- )/.test(meta[end])) end++
  return { start, end }
}

export function getMeta(meta: string[] | null, key: string): string {
  const at = meta && findKey(meta, key)
  if (!meta || !at) return ''
  const line = meta[at.start]
  const value = line.slice(line.indexOf(':') + 1).trim()
  if (at.end > at.start + 1) {
    const rest = meta.slice(at.start + 1, at.end).map((l) => l.trim())
    return [/^[|>][+-]?$/.test(value) ? '' : value, ...rest].filter(Boolean).join(' ')
  }
  if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return String(JSON.parse(value))
    } catch {
      return value.slice(1, -1)
    }
  }
  if (value.length > 1 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replaceAll("''", "'")
  return value.replace(/\s+#.*$/, '')
}

function quote(value: string): string {
  const plain = /^[\p{L}\p{N}][^:#"'[\]{}\\]*$/u.test(value)
    && !/^(true|false|null|yes|no|on|off|[\d._]+)$/i.test(value)
  return plain ? value : JSON.stringify(value)
}

export function setMeta(meta: string[] | null, key: string, value: string): string[] {
  const next = [...(meta ?? [])]
  const clean = value.replace(/\s*\n\s*/g, ' ').trim()
  const at = findKey(next, key)
  if (!clean) {
    if (at) next.splice(at.start, at.end - at.start)
    return next
  }
  const line = `${key}: ${quote(clean)}`
  if (at) next.splice(at.start, at.end - at.start, line)
  else next.push(line)
  return next
}
