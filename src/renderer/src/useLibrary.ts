import { useCallback, useEffect, useRef, useState } from 'react'
import { composePost, getMeta, parsePost, setMeta, type Post } from '../../shared/frontmatter'
import { embed, resolveAddress, TEXT_FILE } from '../../shared/files'
import { fileNameFrom } from '../../shared/text'
import type { Settings, TreeNode } from '../../shared/types'

const SAVE_DELAY = 400

export interface OpenPost extends Post {
  path: string
  /** Changes whenever the editor must start over with new text. */
  id: string
}

/** What the open file looked like the last time we read or wrote it. */
interface OnDisk {
  text: string
  crlf: boolean
}

const folderOf = (path: string): string => path.split('/').slice(0, -1).join('/')
const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`)
/** Whether a file is still named after this title, give or take the number that keeps names apart. */
const namedAfter = (title: string, path: string): boolean => {
  const name = path.split('/').pop()!.replace(/\.[^.]+$/, '')
  return [fileNameFrom(title), 'Untitled'].some((base) => base && name.startsWith(base) && /^(?: \d+)?$/.test(name.slice(base.length)))
}
const today = (): string => {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

/** The file tree, the open post, and getting one safely into the other. */
export function useLibrary(initial: Settings) {
  const [tree, setTree] = useState<TreeNode[]>([])
  const [post, setPostState] = useState<OpenPost | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const missingNow = useRef(missing)
  missingNow.current = missing
  const [error, setError] = useState<string | null>(null)

  // The live values. Saving reads these, never a render's stale copy.
  const open = useRef<OpenPost | null>(null)
  const disk = useRef<OnDisk>({ text: '', crlf: false })
  const dirty = useRef(false)
  const blocked = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const version = useRef(0)
  const author = useRef(initial.author)
  /** The title the open file was last seen or named with. */
  const titled = useRef('')

  const report = useCallback((reason: unknown): undefined => {
    const message = reason instanceof Error ? reason.message : String(reason)
    setError(message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, ''))
  }, [])

  /** Runs file operations one at a time so a save can never race a rename or a move. */
  const serial = useCallback(<T>(work: () => Promise<T>): Promise<T | undefined> => {
    const run = queue.current.then(work).catch(report)
    queue.current = run
    return run
  }, [report])

  const show = useCallback((path: string, raw: string) => {
    const crlf = raw.includes('\r\n')
    disk.current = { text: raw, crlf }
    dirty.current = false
    blocked.current = false
    setConflict(null)
    setMissing(false)
    open.current = { path, id: `${path}#${++version.current}`, ...parsePost(crlf ? raw.replaceAll('\r\n', '\n') : raw) }
    titled.current = getMeta(open.current.meta, 'title')
    setPostState(open.current)
  }, [])

  const close = useCallback(() => {
    clearTimeout(timer.current)
    open.current = null
    dirty.current = false
    blocked.current = false
    setConflict(null)
    setMissing(false)
    setPostState(null)
    void window.api.setSettings({ lastFile: null })
  }, [])

  const refresh = useCallback(async () => setTree(await window.api.list()), [])

  /** Points the open post at its new address after it, or a folder above it, moved. */
  const follow = useCallback((from: string, to: string) => {
    if (from === to || !open.current || !inside(open.current.path, from)) return
    open.current = { ...open.current, path: to + open.current.path.slice(from.length) }
    setPostState(open.current)
    void window.api.setSettings({ lastFile: open.current.path })
  }, [])

  const lose = useCallback(() => {
    blocked.current = true
    setMissing(true)
  }, [])

  /** Writes the open post if it changed. Resolves true once nothing is left unsaved. Call inside `serial`. */
  const saveNow = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current)
    while (dirty.current && open.current) {
      if (blocked.current) return false
      const current = open.current
      let text = composePost(current)
      if (disk.current.crlf) text = text.replaceAll('\n', '\r\n')
      dirty.current = false
      try {
        const result = await window.api.write(current.path, text, disk.current.text)
        if (result.ok) {
          disk.current = { ...disk.current, text }
        } else if ('movedTo' in result) {
          dirty.current = true
          if (!result.movedTo) {
            lose()
            return false
          }
          follow(current.path, result.movedTo)
        } else {
          dirty.current = true
          blocked.current = true
          setConflict(result.diskText)
          return false
        }
      } catch (reason) {
        dirty.current = true
        throw reason
      }
    }
    return true
  }, [follow, lose])

  const save = useCallback(async () => (await serial(saveNow)) ?? false, [serial, saveNow])

  const edit = useCallback((change: Partial<Post>) => {
    if (!open.current) return
    open.current = { ...open.current, ...change }
    dirty.current = true
    setPostState(open.current)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(), SAVE_DELAY)
  }, [save])

  const editMeta = useCallback((key: string, value: string) => {
    if (!open.current) return
    edit({ meta: setMeta(open.current.meta, key, value) })
    if (key === 'author') author.current = value.trim()
  }, [edit])

  const load = useCallback(async (path: string) => {
    show(path, await window.api.read(path))
    void window.api.setSettings({ lastFile: path })
  }, [show])

  const openFile = useCallback((path: string) => serial(async () => {
    if (path === open.current?.path) return
    if (await saveNow()) await load(path)
  }), [serial, saveNow, load])

  const create = useCallback((folder: string) => serial(async () => {
    if (!(await saveNow())) return
    let meta = setMeta(['title: '], 'author', author.current)
    meta = setMeta(meta, 'date', today())
    void window.api.setSettings({ author: author.current })
    const path = await window.api.create(folder, 'Untitled', composePost({ meta, body: '' }))
    await load(path)
    await refresh()
  }), [serial, saveNow, load, refresh])

  const createFolder = useCallback((parent: string) => serial(async () => {
    const path = await window.api.createFolder(parent, 'New folder')
    await refresh()
    return path
  }), [serial, refresh])

  const relocate = useCallback((from: string, work: () => Promise<string>) => serial(async () => {
    if (open.current && inside(open.current.path, from) && !(await saveNow())) return
    const to = await work()
    const current = open.current
    if (current && inside(current.path, from) && !dirty.current) {
      // Moving a post rewrites the addresses of its photos and files.
      const path = to + current.path.slice(from.length)
      const text = await window.api.read(path)
      if (text !== disk.current.text && !dirty.current) show(path, text)
    }
    follow(from, to)
    if (open.current) void window.api.setSettings({ lastFile: open.current.path })
    await refresh()
    return to
  }), [serial, saveNow, follow, show, refresh])

  const rename = useCallback((path: string, name: string) => relocate(path, () => window.api.rename(path, name)), [relocate])
  const move = useCallback((path: string, folder: string) => relocate(path, () => window.api.move(path, folder)), [relocate])

  // Not one of the serial operations: copying a long video mustn't hold up saving.
  const addFile = useCallback(async (file: File): Promise<string | undefined> => {
    const post = open.current
    if (!post) return
    try {
      const path = await window.api.addFile(folderOf(post.path), file)
      if (open.current?.id === post.id) return embed(path, folderOf(open.current.path), file.name)
    } catch (reason) {
      report(reason)
    }
  }, [report])

  /** Follows a link in the open post: to another post, a file in the library, or the web. */
  const followLink = useCallback((address: string) => {
    const path = open.current && resolveAddress(address, folderOf(open.current.path))
    if (!path) void window.api.openExternal(address)
    else if (TEXT_FILE.test(path.replace(/#.*$/, ''))) void openFile(path.replace(/#.*$/, ''))
    else void window.api.openFile(path).catch(report)
  }, [openFile, report])

  const trash = useCallback((node: TreeNode) => serial(async () => {
    const holdsOpen = open.current && inside(open.current.path, node.path)
    // Save first, so the copy in the Trash is the complete one.
    if (holdsOpen && !blocked.current) await saveNow()
    if (!(await window.api.trash(node.path, node.kind))) return
    if (holdsOpen) close()
    await refresh()
  }), [serial, saveNow, close, refresh])

  /** A file named after its title keeps following it. Once you name the file yourself, that name stays. */
  const nameAfterTitle = useCallback(() => {
    const id = open.current?.id
    void serial(async () => {
      if (!open.current || open.current.id !== id) return
      const title = getMeta(open.current.meta, 'title')
      const name = fileNameFrom(title)
      if (!name || title === titled.current) return
      // Saving first also finds out whether another app has renamed the file.
      if (!(await saveNow())) return
      const { path } = open.current
      const follows = namedAfter(titled.current, path)
      titled.current = title
      if (!follows || namedAfter(title, path) && !/^Untitled/.test(path.split('/').pop()!)) return
      const extension = path.slice(path.lastIndexOf('.'))
      // If the name is taken, add a number instead of making the writer deal with it.
      for (let n = 1; n < 100; n++) {
        try {
          follow(path, await window.api.rename(path, `${name}${n > 1 ? ` ${n}` : ''}${extension}`))
          break
        } catch (reason) {
          if (!String(reason).includes('already exists')) throw reason
        }
      }
      await refresh()
    })
  }, [serial, saveNow, follow, refresh])

  const resolveConflict = useCallback((keep: 'mine' | 'theirs') => {
    if (!open.current || conflict === null) return
    if (keep === 'theirs') {
      show(open.current.path, conflict)
      return
    }
    disk.current = { ...disk.current, text: conflict }
    blocked.current = false
    setConflict(null)
    void save()
  }, [conflict, show, save])

  /** The file is gone from the library: put it back where it was, or let it go. */
  const resolveMissing = useCallback((keep: boolean) => {
    if (!keep) return close()
    void serial(async () => {
      const current = open.current
      if (!current) return
      let text = composePost(current)
      if (disk.current.crlf) text = text.replaceAll('\n', '\r\n')
      if (!(await window.api.find(current.path))) await window.api.write(current.path, text, null)
      blocked.current = false
      setMissing(false)
      await refresh()
    })
  }, [serial, close, refresh])

  const chooseRoot = useCallback(() => serial(async () => {
    if (!(await saveNow())) return
    const settings = await window.api.chooseRoot()
    if (!settings) return
    close()
    await refresh()
    return settings
  }), [serial, saveNow, close, refresh])

  // Another app changed something in the folder.
  useEffect(() => window.api.onLibraryChange(() => void serial(async () => {
    await refresh()
    if (!open.current) return
    const path = await window.api.find(open.current.path)
    if (!path) return lose()
    follow(open.current.path, path)
    if (missingNow.current) {
      // It came back, for example with Undo in Finder.
      blocked.current = false
      setMissing(false)
      if (dirty.current) return void save()
    }
    if (dirty.current || blocked.current) return // The next save will notice a clash.
    const text = await window.api.read(path).catch(() => null)
    if (text !== null && text !== disk.current.text && !dirty.current) show(path, text)
  })), [serial, refresh, show, follow, lose, save])

  useEffect(() => window.api.onFlush(save), [save])

  useEffect(() => {
    void serial(async () => {
      await refresh()
      if (initial.lastFile) await load(initial.lastFile).catch(() => window.api.setSettings({ lastFile: null }))
    })
    // Runs once; `initial` is the settings the window started with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return {
    tree, post, conflict, missing, error,
    clearError: () => setError(null),
    openFile, addFile, followLink, create, createFolder, rename, move, trash, edit, editMeta, nameAfterTitle, resolveConflict, resolveMissing, chooseRoot, save,
  }
}
