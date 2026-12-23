import { mkdtempSync, promises as fs, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Library } from '../../src/main/library'

let base: string
let root: string
let library: Library
beforeEach(async () => {
  base = mkdtempSync(path.join(tmpdir(), 'drift-unit-'))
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
