import { mkdtempSync, promises as fs, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Library } from '../../src/main/library'

let base: string
let root: string
let library: Library
beforeEach(async () => {
  base = mkdtempSync(path.join(tmpdir(), 'blog-unit-'))
  root = path.join(base, 'library')
  await fs.mkdir(path.join(root, 'posts'), { recursive: true })
  await fs.writeFile(path.join(root, 'a.md'), 'one')
  library = new Library(root)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

it('lists folders first, hides dotfiles and other formats', async () => {
  await fs.writeFile(path.join(root, '.secret.md'), '')
  await fs.writeFile(path.join(root, 'photo.png'), '')
  await fs.writeFile(path.join(root, 'posts', 'post 10.md'), '')
  await fs.writeFile(path.join(root, 'posts', 'post 2.md'), '')
  const tree = await library.list()
  expect(tree.map((n) => n.name)).toEqual(['posts', 'a.md'])
  expect(tree[0].children!.map((n) => n.path)).toEqual(['posts/post 2.md', 'posts/post 10.md'])
})

it('saves, and refuses to overwrite a change from another app', async () => {
  expect(await library.write('a.md', 'two', 'one')).toEqual({ ok: true })
  await fs.writeFile(path.join(root, 'a.md'), 'theirs')
  expect(await library.write('a.md', 'mine', 'two')).toEqual({ ok: false, diskText: 'theirs' })
  expect(await library.read('a.md')).toBe('theirs')
  expect((await fs.readdir(root)).filter((n) => n.endsWith('.tmp'))).toEqual([])
})

it('never leaves the library', async () => {
  await fs.writeFile(path.join(base, 'outside.md'), 'private')
  await fs.symlink(base, path.join(root, 'escape'))
  await expect(library.read('../outside.md')).rejects.toThrow('outside')
  await expect(library.read('escape/outside.md')).rejects.toThrow('outside')
  await expect(library.write('escape/new.md', 'x', null)).rejects.toThrow('outside')
  await expect(library.move('a.md', '..')).rejects.toThrow('outside')
})

it('numbers new files instead of replacing one', async () => {
  expect(await library.create('', 'a', '')).toBe('a 2.md')
  expect(await library.read('a.md')).toBe('one')
})

it('renames without overwriting, including a change of case', async () => {
  await library.create('', 'b', 'b')
  await expect(library.rename('b.md', 'a')).rejects.toThrow('already exists')
  expect(await library.rename('a.md', 'A')).toBe('A.md')
  expect(await library.rename('A.md', 'v1.2 notes')).toBe('v1.2 notes.md')
  expect(await library.rename('posts', 'v2.0')).toBe('v2.0')
})

it('will not move a folder into itself or touch the root', async () => {
  await library.createFolder('posts', 'inner')
  await expect(library.move('posts', 'posts/inner')).rejects.toThrow('inside itself')
  await expect(library.rename('', 'x')).rejects.toThrow('library folder itself')
})

it('refuses files that are not UTF-8 rather than corrupting them', async () => {
  await fs.writeFile(path.join(root, 'latin.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9]))
  await expect(library.read('latin.txt')).rejects.toThrow('UTF-8')
})

it('finds a file another app renamed or moved, and never brings the old name back', async () => {
  const text = await library.read('a.md')
  await fs.rename(path.join(root, 'a.md'), path.join(root, 'b.md'))
  expect(await library.write('a.md', 'two', text)).toEqual({ ok: false, movedTo: 'b.md' })
  expect(await library.write('b.md', 'two', text)).toEqual({ ok: true })
  // Saving replaces the file, so it has to be recognised again afterwards.
  await fs.rename(path.join(root, 'b.md'), path.join(root, 'posts', 'c.md'))
  await fs.rename(path.join(root, 'posts'), path.join(root, 'essays'))
  expect(await library.find('b.md')).toBe('essays/c.md')
  expect(await library.read('essays/c.md')).toBe('two')
  expect(await fs.readdir(root)).toEqual(['essays'])
})

it('follows a file renamed here first and elsewhere second', async () => {
  await fs.writeFile(path.join(root, 'posts', 'in.md'), 'x')
  await library.read('posts/in.md')
  await library.rename('posts', 'essays')
  await fs.rename(path.join(root, 'essays', 'in.md'), path.join(root, 'out.md'))
  expect(await library.find('essays/in.md')).toBe('out.md')
})

it('notices a new name even when another file has taken the old one', async () => {
  const text = await library.read('a.md')
  await fs.rename(path.join(root, 'a.md'), path.join(root, 'b.md'))
  await fs.writeFile(path.join(root, 'a.md'), 'someone else')
  expect(await library.write('a.md', 'two', text)).toEqual({ ok: false, movedTo: 'b.md' })
})

it('says when a file is gone, and can put it back', async () => {
  const text = await library.read('a.md')
  await fs.rm(path.join(root, 'a.md'))
  expect(await library.write('a.md', 'two', text)).toEqual({ ok: false, movedTo: null })
  expect(await library.write('a.md', 'two', null)).toEqual({ ok: true })
  expect(await library.read('a.md')).toBe('two')
})

it('treats a file saved by replacing it as the same file', async () => {
  await library.read('a.md')
  await fs.writeFile(path.join(root, 'new.tmp'), 'theirs')
  await fs.rename(path.join(root, 'new.tmp'), path.join(root, 'a.md'))
  expect(await library.find('a.md')).toBe('a.md')
  expect(await library.write('a.md', 'mine', 'one')).toEqual({ ok: false, diskText: 'theirs' })
})

it('copies a file in beside the post, once, under a name that is easy to link', async () => {
  const photo = path.join(base, 'My (best) photo.PNG')
  await fs.writeFile(photo, 'pixels')
  expect(await library.addFile('posts', 'My (best) photo.PNG', photo)).toBe('posts/assets/My-best-photo.png')
  expect(await library.addFile('posts', 'My (best) photo.PNG', photo)).toBe('posts/assets/My-best-photo.png')
  expect(await library.addFile('posts', 'My (best) photo.PNG', new TextEncoder().encode('others'))).toBe('posts/assets/My-best-photo-2.png')
  expect(await fs.readFile(path.join(root, 'posts/assets/My-best-photo-2.png'), 'utf8')).toBe('others')
  expect(await fs.readFile(photo, 'utf8')).toBe('pixels')
  // Nothing to write in there, so it stays out of the tree.
  expect((await library.list())[0].children).toEqual([])
})

it('links a file that is already in the library where it is, and refuses folders', async () => {
  await fs.writeFile(path.join(root, 'posts/map.png'), 'x')
  expect(await library.addFile('', 'map.png', path.join(root, 'posts/map.png'))).toBe('posts/map.png')
  await expect(library.addFile('', 'posts', path.join(root, 'posts'))).rejects.toThrow('is a folder')
  await expect(library.addFile('..', 'a.png', new Uint8Array(1))).rejects.toThrow('outside your library')
})

it('keeps photos attached when a post or its folder moves', async () => {
  await library.addFile('', 'a.png', new Uint8Array(1))
  await library.addFile('posts', 'b.png', new Uint8Array(2))
  await fs.writeFile(path.join(root, 'a.md'), '![](assets/a.png)\r\n')
  await fs.writeFile(path.join(root, 'posts/b.md'), '![](assets/b.png) ![](../assets/a.png)')
  await fs.mkdir(path.join(root, 'old'))
  await library.move('a.md', 'old')
  expect(await library.read('old/a.md')).toBe('![](../assets/a.png)\r\n')
  await library.move('posts', 'old')
  expect(await library.read('old/posts/b.md')).toBe('![](assets/b.png) ![](../../assets/a.png)')
})
