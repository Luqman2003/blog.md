import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { composePost, getMeta, parsePost, setMeta } from '../../src/shared/frontmatter'
import { STYLES } from '../../src/shared/styles'
import { countWords, fileNameFrom, outline } from '../../src/shared/text'
import { addressOf, embed, relink, resolveAddress } from '../../src/shared/files'
import { mediaUrl } from '../../src/renderer/src/editor/links'
import { seasonOf } from '../../src/renderer/src/weather/engine'

describe('frontmatter', () => {
  const text = '---\ntitle: "A: b"\ntags:\n  - one\n  - two\ndraft: true\n---\n\nHello\n'

  it('round-trips a file untouched', () => {
    expect(composePost(parsePost(text))).toBe(text)
  })
  it('changes one key and leaves the rest alone', () => {
    const post = parsePost(text)
    const next = composePost({ ...post, meta: setMeta(post.meta, 'title', 'New') })
    expect(next).toBe(text.replace('"A: b"', 'New'))
  })
  it('replaces a multi-line value whole', () => {
    expect(setMeta(['a: >', '  x', '  y', 'b: 1'], 'a', 'z')).toEqual(['a: z', 'b: 1'])
    expect(getMeta(['a: >', '  x', '  y'], 'a')).toBe('x y')
  })
  it('does not confuse keys that share a prefix', () => {
    expect(getMeta(['title_short: no', 'title: yes!'], 'title')).toBe('yes!')
  })
  it.each(['it’s: tricky', '"quoted"', '# hash', 'true', '42', '- dash', 'back\\slash', "o'clock"])('stores %s faithfully', (value) => {
    expect(getMeta(setMeta([], 'title', value), 'title')).toBe(value)
  })
  it('treats an opening horizontal rule as text', () => {
    const rule = '---\nJust a line\n---\nmore'
    expect(parsePost(rule)).toEqual({ meta: null, body: rule })
  })
  it('handles empty frontmatter and no frontmatter', () => {
    expect(parsePost('---\n---\nhi')).toEqual({ meta: [], body: 'hi' })
    expect(parsePost('hi').meta).toBeNull()
  })
})

describe('text', () => {
  it('finds headings but not ones in code', () => {
    expect(outline('# A\n```\n# no\n```\n## B **bold** ##\n#no')).toEqual([
      { level: 1, text: 'A', line: 1 },
      { level: 2, text: 'B bold', line: 5 },
    ])
  })
  it('counts words', () => expect(countWords("It's a well-known fact, 3.5 times — ok")).toBe(7))
  it('makes names safe on Windows too', () => {
    expect(fileNameFrom('What/why: a "test"?')).toBe('What why a test')
    expect(fileNameFrom('CON')).toBe('_CON')
    expect(fileNameFrom('..hidden. ')).toBe('hidden')
  })
  it('keeps image paths inside the library', () => {
    expect(mediaUrl('../img/a b.png', 'posts/one')).toBe('library-file://library/posts/img/a%20b.png')
    expect(mediaUrl('../../../../x.png', 'a')).toBe('library-file://library/x.png')
    expect(mediaUrl('https://x.y/z.png', '')).toBe('https://x.y/z.png')
  })
  it('knows the season', () => {
    expect([0, 3, 6, 9, 11].map((m) => seasonOf(new Date(2026, m, 15)))).toEqual(['winter', 'spring', 'summer', 'autumn', 'winter'])
  })
})

it.each(STYLES)('the $name window is painted the same color as its page', ({ id, background }) => {
  const css = readFileSync(`src/renderer/src/styles/themes/${id}.css`, 'utf8')
  for (const [scheme, color] of Object.entries(background)) {
    const block = css.split(`[data-style='${id}'][data-scheme='${scheme}'] {`)[1].split('}')[0]
    expect(/--bg: (.+);/.exec(block)![1]).toBe(color)
  }
})

describe('files in a post', () => {
  it('writes addresses that read back as the same file', () => {
    for (const path of ['assets/a b.png', 'assets/50% (new) #1?.png', 'x.png', 'posts/deep/assets/é.png']) {
      for (const folder of ['', 'posts', 'posts/deep', 'other/one']) expect(resolveAddress(addressOf(path, folder), folder)).toBe(path)
    }
    expect(addressOf('posts/assets/a.png', 'posts')).toBe('assets/a.png')
    expect(addressOf('assets/a.png', 'posts')).toBe('../assets/a.png')
  })
  it('leaves addresses outside the library alone', () => {
    for (const address of ['https://a.b/c.png', 'mailto:a@b.c', '//a.b/c', '#part', 'data:x']) expect(resolveAddress(address, 'posts')).toBe(null)
  })
  it('shows what can be shown and links the rest', () => {
    expect(embed('assets/a.PNG', '', 'a.PNG')).toBe('![](assets/a.PNG)')
    expect(embed('assets/a.mp4', '', 'a.mp4')).toBe('<video src="assets/a.mp4" controls></video>')
    expect(embed('assets/a.pdf', '', 'a [1].pdf')).toBe('[a \\[1\\].pdf](assets/a.pdf)')
  })
  it('keeps files attached to a post that moves, and touches nothing else', async () => {
    const there = new Set(['assets/a.png', 'assets/b.mp4', 'two.md'])
    const text = '![x](assets/a.png) <video src="assets/b.mp4"> [two](two.md) ![](https://a.b/c.png) `![](assets/example.png)` [t](#top)'
    expect(await relink(text, '', 'posts', async (path) => (there.has(path) ? path : null)))
      .toBe('![x](../assets/a.png) <video src="../assets/b.mp4"> [two](../two.md) ![](https://a.b/c.png) `![](assets/example.png)` [t](#top)')
  })
})
