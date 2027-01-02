import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { kindOf } from '../../shared/files'
import { composePost, getMeta } from '../../shared/frontmatter'
import { STYLES, styleNamed } from '../../shared/styles'
import { countWords, minutesToRead, outline } from '../../shared/text'
import type { Command, Settings, Weather as WeatherSetting } from '../../shared/types'
import { FileTree, parentOf, type TreeActions } from './components/FileTree'
import { PostHeader } from './components/PostHeader'
import { SidebarButton } from './components/SidebarButton'
import { TimerMenu } from './components/TimerMenu'
import { Weather } from './components/Weather'
import { Editor, type EditorHandle } from './editor/Editor'
import { useLibrary } from './useLibrary'
import { useTimer } from './useTimer'
import { seasonOf } from './weather/engine'

const WEATHERS: WeatherSetting[] = ['auto', 'winter', 'spring', 'summer', 'autumn', 'off']
const HINTS = ['Begin writing', 'Just start', 'What’s on your mind?', 'Type the first thing you think of', 'Start anywhere']
const KEY = window.api.platform === 'darwin' ? '⌘' : '^'
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

export function App({ initial }: { initial: Settings }) {
  const [settings, setSettings] = useState(initial)
  const [deleteLocked, setDeleteLocked] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [section, setSection] = useState(-1)
  const library = useLibrary(initial)
  const { post } = library
  const timer = useTimer(settings.timerMinutes)
  const editor = useRef<EditorHandle>(null)
  const page = useRef<HTMLElement>(null)

  const update = useCallback((patch: Partial<Omit<Settings, 'root'>>) => {
    setSettings((now) => ({ ...now, ...patch }))
    void window.api.setSettings(patch)
  }, [])

  const expanded = useMemo(() => new Set(settings.expanded), [settings.expanded])
  const expand = useCallback((folder: string) => {
    const parts = folder.split('/').filter(Boolean)
    const chain = parts.map((_, i) => parts.slice(0, i + 1).join('/'))
    update({ expanded: [...new Set([...settings.expanded, ...chain])] })
  }, [settings.expanded, update])

  const newEntry = async (folder: string): Promise<void> => {
    if (folder) expand(folder)
    await library.create(folder)
    document.querySelector<HTMLElement>('.post-header .title')?.focus()
  }
  const newFolder = async (parent: string): Promise<void> => {
    if (parent) expand(parent)
    const path = await library.createFolder(parent)
    if (path) setRenaming(path)
  }

  const tree: TreeActions = {
    open: (path) => void library.openFile(path),
    toggle: (path) => update({ expanded: expanded.has(path) ? settings.expanded.filter((p) => p !== path) : [...settings.expanded, path] }),
    create: (folder) => void newEntry(folder),
    createFolder: (parent) => void newFolder(parent),
    rename: async (path, name) => {
      const to = await library.rename(path, name)
      if (to) update({ expanded: settings.expanded.map((p) => (p === path || p.startsWith(`${path}/`) ? to + p.slice(path.length) : p)) })
    },
    move: async (path, folder) => {
      if ((await library.move(path, folder)) && folder) expand(folder)
    },
    trash: (node) => void library.trash(node),
    reveal: (path) => void window.api.reveal(path),
  }

  const chooseRoot = async (): Promise<void> => {
    const next = await library.chooseRoot()
    if (next) setSettings(next)
  }

  // A session puts the sidebar away without changing the setting, so it comes back afterwards.
  const [tucked, setTucked] = useState(false)
  const sidebar = settings.sidebar && !tucked
  const glideFrom = useRef<number | null>(null)
  const beforeGlide = (): void => {
    glideFrom.current = page.current?.firstElementChild?.getBoundingClientRect().left ?? null
  }
  const wake = useRef(() => {})

  const style = styleNamed(settings.style)
  const here = post ? parentOf(post.path) : ''
  const commands: Record<Command, () => void> = {
    new: () => void newEntry(here),
    'new-folder': () => void newFolder(here),
    save: () => void library.save(),
    timer: () => {
      timer.toggle()
      if (!timer.running) editor.current?.focus()
    },
    'delete-lock': () => setDeleteLocked((locked) => !locked),
    weather: () => update({ weather: WEATHERS[(WEATHERS.indexOf(settings.weather) + 1) % WEATHERS.length] }),
    scheme: () => update({ scheme: settings.scheme === 'dark' ? 'light' : 'dark' }),
    style: () => update({ style: STYLES[(STYLES.indexOf(style) + 1) % STYLES.length].id }),
    sidebar: () => {
      beforeGlide()
      wake.current()
      setTucked(false)
      if (settings.sidebar === sidebar) update({ sidebar: !sidebar })
    },
    bigger: () => update({ fontSize: clamp(settings.fontSize + 1, 14, 28) }),
    smaller: () => update({ fontSize: clamp(settings.fontSize - 1, 14, 28) }),
    'choose-root': () => void chooseRoot(),
  }
  const latest = useRef(commands)
  latest.current = commands
  useEffect(() => window.api.onCommand((command) => latest.current[command]()), [])

  // Opening the sidebar moves the page once, then plays that move back as a glide,
  // so the text never rewraps along the way.
  useLayoutEffect(() => {
    const column = page.current?.firstElementChild
    const from = glideFrom.current
    glideFrom.current = null
    if (!column || from === null || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    column.getAnimations().forEach((animation) => animation.cancel())
    const { transitionDuration, transitionTimingFunction } = getComputedStyle(document.querySelector('.sidebar')!)
    column.animate(
      { transform: [`translateX(${from - column.getBoundingClientRect().left}px)`, 'none'] },
      { duration: parseFloat(transitionDuration) * 1000, easing: transitionTimingFunction.split(/,(?![^(]*\))/)[0] },
    )
  }, [sidebar])

  // During a session everything but the page fades until the mouse moves. The sidebar slides
  // away too, to centre the page, and stays away so a nudge of the mouse doesn't shift the text.
  const [awake, setAwake] = useState(true)
  useEffect(() => {
    if (!timer.running) return
    const settle = (): void => {
      // Not while a file is being renamed.
      if (document.activeElement?.closest('.sidebar input')) return void (rest = setTimeout(settle, 1800))
      beforeGlide()
      setAwake(false)
      setTucked(true)
    }
    let rest = setTimeout(settle, 1200)
    const stir = (): void => {
      setAwake(true)
      clearTimeout(rest)
      rest = setTimeout(settle, 1800)
    }
    wake.current = stir
    addEventListener('mousemove', stir)
    return () => {
      wake.current = () => {}
      clearTimeout(rest)
      removeEventListener('mousemove', stir)
      beforeGlide()
      setAwake(true)
      setTucked(false)
    }
  }, [timer.running])

  const { reset } = timer
  const setMinutes = useCallback((timerMinutes: number) => {
    update({ timerMinutes })
    reset(timerMinutes)
  }, [reset, update])

  const body = post?.body ?? ''
  const headings = useMemo(() => outline(body), [body])
  const headingsRef = useRef(headings)
  headingsRef.current = headings
  const words = useMemo(() => countWords(body), [body])
  const title = post ? getMeta(post.meta, 'title') || headings.find((h) => h.level === 1)?.text || post.path.split('/').pop()! : ''
  const hint = useMemo(() => HINTS[Math.floor(Math.random() * HINTS.length)], [post?.id])

  const onScroll = useCallback(() => {
    const el = page.current
    if (!el) return
    const room = el.scrollHeight - el.clientHeight
    setProgress(room > 4 ? clamp(el.scrollTop / room, 0, 1) : 1)
    // The last heading above the top third is the one being read. The editor only
    // draws what is near the screen, so ask it for the line there instead of the DOM.
    const line = editor.current?.lineAt(el.getBoundingClientRect().top + el.clientHeight / 3) ?? 0
    setSection(headingsRef.current.findLastIndex((heading) => heading.line <= line))
  }, [])
  useEffect(() => {
    page.current?.scrollTo(0, 0)
    onScroll()
  }, [post?.id, onScroll])
  useEffect(() => {
    // New type means new line heights, which the editor has to measure again.
    editor.current?.measure()
    onScroll()
  }, [settings.fontSize, settings.style, onScroll])
  useEffect(onScroll, [body, onScroll])

  const season = settings.weather === 'auto' ? seasonOf(new Date()) : settings.weather
  const everything = post ? composePost(post) : ''

  return (
    <div
      className="app"
      data-style={style.id}
      data-scheme={settings.scheme}
      data-quiet={timer.running && !awake}
      data-sidebar={sidebar}
      style={{ '--zoom': settings.fontSize / 18 } as React.CSSProperties}
    >
      {season !== 'off' && <Weather season={season} words={words} />}

      <nav className="nav chrome">
        <SidebarButton style={style.id} open={sidebar} hint={`${KEY}\\`} onClick={commands.sidebar} />
        <NavItem hotkey="N" label="New" onClick={commands.new} />
        <TimerMenu timer={timer} minutes={settings.timerMinutes} hint={`${KEY}T`} onToggle={commands.timer} onMinutes={setMinutes} />
        <NavItem hotkey="D" label={deleteLocked ? 'Delete off' : 'Delete on'} lit={deleteLocked} onClick={commands['delete-lock']} />
        <NavItem hotkey="E" label={settings.weather === 'auto' ? `Auto ${season}` : settings.weather === 'off' ? 'Clear' : settings.weather} onClick={commands.weather} />
        <NavItem hotkey="J" label={style.name} onClick={commands.style} />
        <NavItem hotkey="L" label={settings.scheme} onClick={commands.scheme} />
      </nav>

      <aside className="sidebar chrome" inert={!sidebar}>
        <p className="now">{title || 'blog.md'}</p>
        <section className="files">
          <h2>
            Tree
            <button type="button" title={`${settings.root}\nClick to use another folder`} onClick={commands['choose-root']}>
              {settings.root.split(/[\\/]/).pop()}/
            </button>
          </h2>
          <FileTree
            nodes={library.tree}
            current={post?.path ?? null}
            actions={tree}
            {...{ expanded, renaming, setRenaming }}
          />
        </section>
        {post && headings.length > 0 && (
          <section className="outline">
            <h2>On this page</h2>
            {headings.map((heading, index) => (
              <button
                key={index}
                type="button"
                className={`row${index === section ? ' active' : ''}`}
                style={{ paddingLeft: Math.max(0, heading.level - 2) * 24 }}
                onClick={() => editor.current?.goToLine(heading.line)}
              >
                <i aria-hidden="true">└</i>
                <span>{heading.text}</span>
              </button>
            ))}
          </section>
        )}
        {post && (
          <section>
            <div className="progress">
              <div><div style={{ width: `${progress * 100}%` }} /></div>
              {String(Math.round(progress * 100)).padStart(2, '0')}%
            </div>
            <p className="stats">{minutesToRead(words)} min read · {words.toLocaleString()} {words === 1 ? 'word' : 'words'}</p>
          </section>
        )}
        {post && (
          <section className="share">
            <h2>Share</h2>
            <CopyRow label="Copy markdown" text={everything} />
            <button type="button" className="row" onClick={() => tree.reveal(post.path)}>
              <i aria-hidden="true">└</i>
              <span>{window.api.platform === 'darwin' ? 'Show in Finder' : 'Show in Explorer'}</span>
            </button>
          </section>
        )}
      </aside>

      <main
        className="page"
        ref={page}
        onScroll={onScroll}
        // Caught before the editor sees them, which would paste in the contents of a dropped text file.
        onDragOverCapture={(event) => {
          if (!post || !event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          event.stopPropagation()
          event.dataTransfer.dropEffect = 'copy'
          editor.current?.aim(event.clientY)
        }}
        onDragLeave={(event) => event.currentTarget.contains(event.relatedTarget as Node) || editor.current?.aim(null)}
        onDropCapture={(event) => {
          editor.current?.aim(null)
          if (!post) return
          const files = [...event.dataTransfer.files]
          const address = event.dataTransfer.getData('text/uri-list')
          // Some browsers only hand over the address of a picture.
          const picture = !files.length && /^https:\/\//.test(address) && kindOf(address.replace(/[?#].*$/, '')) === 'image'
          if (!files.length && !picture) return
          event.preventDefault()
          event.stopPropagation()
          if (picture) editor.current?.insertText(`![](${address})`, event.clientY)
          else void editor.current?.insertFiles(files, event.clientY)
        }}
      >
        {post ? (
          <article key={post.id}>
            {post.meta ? (
              <PostHeader
                meta={post.meta}
                path={post.path}
                plain={style.id !== 'claude'}
                onChange={library.editMeta}
                onTitleDone={library.nameAfterTitle}
                onLeave={() => editor.current?.focus()}
              />
            ) : (
              <button type="button" className="add-header chrome" onClick={() => library.edit({ meta: ['title: '] })}>
                + Add a title and details
              </button>
            )}
            <Editor
              ref={editor}
              docId={post.id}
              text={post.body}
              folder={here}
              placeholder={hint}
              deleteLocked={deleteLocked}
              onChange={(text) => library.edit({ body: text })}
              addFile={library.addFile}
              onLink={library.followLink}
            />
          </article>
        ) : (
          <div className="empty">
            <h1>Nothing open.</h1>
            <p>Pick something from the tree, or start a new entry.</p>
            <button type="button" className="solid" onClick={commands.new}>New entry</button>
          </div>
        )}
      </main>

      {(library.conflict !== null || library.missing || library.error) && (
        <div className="notice" role="alert">
          {library.conflict !== null ? (
            <>
              <span>Another app changed this file while you were writing.</span>
              <button type="button" onClick={() => library.resolveConflict('mine')}>Keep mine</button>
              <button type="button" onClick={() => library.resolveConflict('theirs')}>Use theirs</button>
            </>
          ) : library.missing ? (
            <>
              <span>This file was deleted or moved out of your library.</span>
              <button type="button" onClick={() => library.resolveMissing(true)}>Put it back</button>
              <button type="button" onClick={() => library.resolveMissing(false)}>Close it</button>
            </>
          ) : (
            <>
              <span>{library.error}</span>
              <button type="button" onClick={library.clearError}>OK</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function NavItem({ hotkey, label, lit, onClick }: { hotkey: string; label: string; lit?: boolean; onClick(): void }) {
  return (
    <button type="button" className={`nav-item${lit ? ' lit' : ''}`} onClick={onClick}>
      <i>[{KEY}{hotkey}]</i> {label}
    </button>
  )
}

function CopyRow({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="row"
      onClick={() => {
        void window.api.copy(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
    >
      <i aria-hidden="true">└</i>
      <span>{copied ? 'Copied' : label}</span>
    </button>
  )
}
