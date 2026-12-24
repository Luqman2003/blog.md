/** Turns an image address in a post into something the window may load. */
export function resolveImage(address: string, folder: string): string {
  const clean = address.replace(/^<|>$/g, '')
  if (/^(https?|data):/i.test(clean)) return clean
  let decoded = clean
  try {
    decoded = decodeURI(clean)
  } catch {
    // A stray % in a file name; use it as written.
  }
  const parts = decoded.startsWith('/') ? [] : folder.split('/').filter(Boolean)
  for (const part of decoded.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return `library-image://library/${parts.map(encodeURIComponent).join('/')}`
}
