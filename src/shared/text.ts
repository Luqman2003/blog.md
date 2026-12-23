export interface Heading {
  level: number
  text: string
  line: number
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/

/** Headings outside code fences, with 1-based line numbers. */
export function outline(body: string): Heading[] {
  const found: Heading[] = []
  let fence = ''
  body.split('\n').forEach((line, index) => {
    const mark = FENCE.exec(line)
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = ''
      return
    }
    if (mark) {
      fence = mark[1]
      return
    }
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line)
    if (heading) found.push({ level: heading[1].length, text: plain(heading[2]), line: index + 1 })
  })
  return found
}

function plain(markdown: string): string {
  return markdown.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`~]/g, '')
}

export function countWords(body: string): number {
  return body.match(/[\p{L}\p{N}]+(?:['’\-.][\p{L}\p{N}]+)*/gu)?.length ?? 0
}

export function minutesToRead(words: number): number {
  return Math.max(1, Math.round(words / 230))
}

/** Makes a title safe as a file name on both macOS and Windows. */
export function fileNameFrom(title: string): string {
  const name = title
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .replace(/^\.+|[. ]+$/g, '')
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? `_${name}` : name
}
