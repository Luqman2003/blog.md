import { createReadStream, promises as fs } from 'node:fs'
import { Readable } from 'node:stream'
import { typeOf } from '../shared/files'

/** Serves a photo or video to the window, in pieces when asked, which is what lets a video skip ahead. */
export async function serveFile(request: Request, resolve: (file: string) => Promise<string>): Promise<Response> {
  try {
    const file = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, '')
    const type = typeOf(file)
    if (!type) return new Response(null, { status: 403 })
    const full = await resolve(file)
    const { size } = await fs.stat(full)
    const headers: Record<string, string> = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }
    if (!size) return new Response(null, { headers })

    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
    let start = 0
    let end = size - 1
    if (range && (range[1] || range[2])) {
      if (range[1]) start = Number(range[1])
      else start = Math.max(0, size - Number(range[2]))
      if (range[1] && range[2]) end = Math.min(end, Number(range[2]))
      if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    }
    headers['Content-Length'] = String(end - start + 1)
    const body = Readable.toWeb(createReadStream(full, { start, end })) as unknown as ReadableStream
    return new Response(body, { status: range ? 206 : 200, headers })
  } catch {
    return new Response(null, { status: 404 })
  }
}
