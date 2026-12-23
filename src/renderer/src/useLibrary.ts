import { useCallback, useEffect, useRef, useState } from 'react'
import { composePost, getMeta, parsePost, setMeta, type Post } from '../../shared/frontmatter'
import { fileNameFrom } from '../../shared/text'
import type { Settings, TreeNode } from '../../shared/types'

const SAVE_DELAY = 400
const UNTITLED = /^Untitled(?: \d+)?\.md$/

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

const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`)
const today = (): string => {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

/** The file tree, the open post, and getting one safely into the other. */
export function useLibrary(initial: Settings) {
  const [tree, setTree] = useState<TreeNode[]>([])
  const [post, setPostState] = useState<OpenPost | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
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

  /** Runs file operations one at a time so a save can never race a rename or a move. */
  const serial = useCallback(<T>(work: () => Promise<T>): Promise<T | undefined> => {
    const run = queue.current.then(work).catch((reason: unknown) => {
      const message = reason instanceof Error ? reason.message : String(reason)
      setError(message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, ''))
      return undefined
    })
    queue.current = run
    return run
  }, [])

  const show = useCallback((path: string, raw: string) => {
    const crlf = raw.includes('\r\n')
    disk.current = { text: raw, crlf }
    dirty.current = false
    blocked.current = false
    setConflict(null)
    open.current = { path, id: `${path}#${++version.current}`, ...parsePost(crlf ? raw.replaceAll('\r\n', '\n') : raw) }
    setPostState(open.current)
  }, [])

  const close = useCallback(() => {
    clearTimeout(timer.current)
    open.current = null
    dirty.current = false
    blocked.current = false
    setConflict(null)
    setPostState(null)
    void window.drift.setSettings({ lastFile: null })
  }, [])

  const refresh = useCallback(async () => setTree(await window.drift.list()), [])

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
        const result = await window.drift.write(current.path, text, disk.current.text)
        if (result.ok) {
          disk.current = { ...disk.current, text }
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
  }, [])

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
    show(path, await window.drift.read(path))
    void window.drift.setSettings({ lastFile: path })
  }, [show])

  const openFile = useCallback((path: string) => serial(async () => {
    if (path === open.current?.path) return
    if (await saveNow()) await load(path)
  }), [serial, saveNow, load])

  const create = useCallback((folder: string) => serial(async () => {
    if (!(await saveNow())) return
    let meta = setMeta(['title: '], 'author', author.current)
    meta = setMeta(meta, 'date', today())
    void window.drift.setSettings({ author: author.current })
    const path = await window.drift.create(folder, 'Untitled', composePost({ meta, body: '' }))
    await load(path)
    await refresh()
  }), [serial, saveNow, load, refresh])

  const createFolder = useCallback((parent: string) => serial(async () => {
    const path = await window.drift.createFolder(parent, 'New folder')
    await refresh()
    return path
  }), [serial, refresh])

  /** Points the open post at its new address after it, or a folder above it, moved. */
  const follow = useCallback((from: string, to: string) => {
    if (!open.current || !inside(open.current.path, from)) return
    open.current = { ...open.current, path: to + open.current.path.slice(from.length) }
    setPostState(open.current)
    void window.drift.setSettings({ lastFile: open.current.path })
  }, [])

  const relocate = useCallback((from: string, work: () => Promise<string>) => serial(async () => {
    if (open.current && inside(open.current.path, from) && !(await saveNow())) return
    const to = await work()
    follow(from, to)
    await refresh()
    return to
  }), [serial, saveNow, follow, refresh])

  const rename = useCallback((path: string, name: string) => relocate(path, () => window.drift.rename(path, name)), [relocate])
  const move = useCallback((path: string, folder: string) => relocate(path, () => window.drift.move(path, folder)), [relocate])

  const trash = useCallback((node: TreeNode) => serial(async () => {
    const holdsOpen = open.current && inside(open.current.path, node.path)
    // Save first, so the copy in the Trash is the complete one.
    if (holdsOpen && !blocked.current) await saveNow()
    if (!(await window.drift.trash(node.path, node.kind))) return
    if (holdsOpen) close()
    await refresh()
  }), [serial, saveNow, close, refresh])

  /** A new entry takes its file name from its title, once. After that the name is yours. */
  const nameAfterTitle = useCallback(() => {
    const current = open.current
    if (!current || !UNTITLED.test(current.path.split('/').pop()!)) return
    const name = fileNameFrom(getMeta(current.meta, 'title'))
    if (!name || UNTITLED.test(`${name}.md`)) return
    void serial(async () => {
      if (open.current?.path !== current.path || !(await saveNow())) return
      // If the name is taken, add a number instead of making the writer deal with it.
      for (let n = 1; n < 100; n++) {
        try {
          follow(current.path, await window.drift.rename(current.path, `${name}${n > 1 ? ` ${n}` : ''}.md`))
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

  const chooseRoot = useCallback(() => serial(async () => {
    if (!(await saveNow())) return
    const settings = await window.drift.chooseRoot()
    if (!settings) return
    close()
    await refresh()
    return settings
  }), [serial, saveNow, close, refresh])

  // Another app changed something in the folder.
  useEffect(() => window.drift.onLibraryChange(() => void serial(async () => {
    await refresh()
    const current = open.current
    if (!current || dirty.current || blocked.current) return // The next save will notice a clash.
    const text = await window.drift.read(current.path).catch(() => null)
    if (text !== null && text !== disk.current.text && !dirty.current) show(current.path, text)
  })), [serial, refresh, show])

  useEffect(() => window.drift.onFlush(save), [save])

  useEffect(() => {
    void serial(async () => {
      await refresh()
      if (initial.lastFile) await load(initial.lastFile).catch(() => window.drift.setSettings({ lastFile: null }))
    })
    // Runs once; `initial` is the settings the window started with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return {
    tree, post, conflict, error,
    clearError: () => setError(null),
    openFile, create, createFolder, rename, move, trash, edit, editMeta, nameAfterTitle, resolveConflict, chooseRoot, save,
  }
}
