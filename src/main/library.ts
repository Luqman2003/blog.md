import { randomBytes } from 'node:crypto'
import { constants, promises as fs } from 'node:fs'
import path from 'node:path'
import { fileNameFrom } from '../shared/text'
import type { TreeNode, WriteResult } from '../shared/types'

const TEXT_FILE = /\.(md|markdown|mdx|txt)$/i
const SKIP = new Set(['node_modules'])
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Every file operation, confined to one folder on disk. */
export class Library {
  constructor(readonly root: string) {}

  /** Resolves a library path, refusing anything that leaves the root (including through symlinks). */
  async resolve(relative: string): Promise<string> {
    const full = path.resolve(this.root, relative)
    if (!within(this.root, full)) throw new Error('That path is outside your library.')
    const root = await fs.realpath(this.root)
    let existing = full
    for (;;) {
      const real = await fs.realpath(existing).catch(() => null)
      if (real) {
        if (!within(root, real)) throw new Error('That path is outside your library.')
        return full
      }
      existing = path.dirname(existing)
    }
  }

  private relative(full: string): string {
    return path.relative(this.root, full).split(path.sep).join('/')
  }

  async list(folder = this.root): Promise<TreeNode[]> {
    const entries = await fs.readdir(folder, { withFileTypes: true })
    const nodes = await Promise.all(
      entries.map(async (entry): Promise<TreeNode | null> => {
        if (entry.name.startsWith('.') || SKIP.has(entry.name)) return null
        const full = path.join(folder, entry.name)
        const base = { name: entry.name, path: this.relative(full) }
        if (entry.isDirectory()) {
          return { ...base, kind: 'folder', children: await this.list(full).catch(() => []) }
        }
        return entry.isFile() && TEXT_FILE.test(entry.name) ? { ...base, kind: 'file' } : null
      }),
    )
    return nodes
      .filter((node) => node !== null)
      .sort((a, b) => (a.kind === b.kind ? byName.compare(a.name, b.name) : a.kind === 'folder' ? -1 : 1))
  }

  async read(file: string): Promise<string> {
    this.assertText(file)
    const bytes = await fs.readFile(await this.resolve(file))
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    } catch {
      // Opening it anyway would destroy the original bytes on the next save.
      throw new Error('This file is not UTF-8 text, so it was left alone.')
    }
  }

  /**
   * Saves through a temporary file so a crash can't leave half a post behind.
   * `expected` is what the editor last saw on disk; if another app has changed
   * the file since, nothing is written and the newer text is returned.
   */
  async write(file: string, text: string, expected: string | null): Promise<WriteResult> {
    this.assertText(file)
    const full = await this.resolve(file)
    const target = await fs.realpath(full).catch(() => full)
    const stat = await fs.stat(target).catch(() => null)
    if (stat && expected !== null) {
      const diskText = await this.read(file)
      if (diskText === text) return { ok: true }
      if (diskText !== expected) return { ok: false, diskText }
    }
    await fs.mkdir(path.dirname(target), { recursive: true })
    const temporary = path.join(path.dirname(target), `.blog-${randomBytes(6).toString('hex')}.tmp`)
    try {
      await fs.writeFile(temporary, text, { flag: 'wx', mode: stat?.mode })
      await fs.rename(temporary, target)
    } catch (error) {
      await fs.rm(temporary, { force: true })
      throw error
    }
    return { ok: true }
  }

  async create(folder: string, name: string, text: string): Promise<string> {
    const base = fileNameFrom(name) || 'Untitled'
    const directory = await this.resolve(folder)
    for (let n = 1; ; n++) {
      const full = path.join(directory, `${base}${n > 1 ? ` ${n}` : ''}.md`)
      try {
        await fs.writeFile(full, text, { flag: 'wx' })
        return this.relative(full)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }

  async createFolder(parent: string, name: string): Promise<string> {
    const base = fileNameFrom(name) || 'New folder'
    const directory = await this.resolve(parent)
    for (let n = 1; ; n++) {
      const full = path.join(directory, `${base}${n > 1 ? ` ${n}` : ''}`)
      try {
        await fs.mkdir(full)
        return this.relative(full)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }

  /** Renames in place. A file keeps its extension unless the new name has a text one. */
  async rename(from: string, name: string): Promise<string> {
    const source = await this.resolve(from)
    this.assertNotRoot(source)
    const clean = fileNameFrom(name)
    if (!clean) throw new Error('A name can’t be empty.')
    const isFile = (await fs.stat(source)).isFile()
    const next = isFile && !TEXT_FILE.test(clean) ? clean + path.extname(source) : clean
    return this.relocate(source, path.join(path.dirname(source), next))
  }

  async move(from: string, folder: string): Promise<string> {
    const source = await this.resolve(from)
    this.assertNotRoot(source)
    const directory = await this.resolve(folder)
    if (within(source, directory)) throw new Error('A folder can’t go inside itself.')
    return this.relocate(source, path.join(directory, path.basename(source)))
  }

  private async relocate(source: string, target: string): Promise<string> {
    if (source === target) return this.relative(source)
    const [a, b] = await Promise.all([fs.stat(source), fs.stat(target).catch(() => null)])
    // On case-insensitive disks "post" -> "Post" finds itself; that is still a valid rename.
    const itself = b && a.ino === b.ino && a.dev === b.dev
    if (b && !itself) throw new Error(`“${path.basename(target)}” already exists there.`)
    await fs.rename(source, target)
    return this.relative(target)
  }

  private assertText(file: string): void {
    if (!TEXT_FILE.test(file)) throw new Error('Only markdown and text files can be opened here.')
  }

  assertNotRoot(full: string): void {
    if (full === path.resolve(this.root)) throw new Error('That is the library folder itself.')
  }
}

function within(parent: string, child: string): boolean {
  const relative = path.relative(parent, child)
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}

export const canWrite = (folder: string): Promise<boolean> =>
  fs.access(folder, constants.W_OK).then(() => true, () => false)
