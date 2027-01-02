import { existsSync, mkdirSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, protocol, screen, shell } from 'electron'
import type { Command, MenuItem, Settings, TreeNode } from '../shared/types'
import { styleNamed } from '../shared/styles'
import colorDark from './icons/color-dark.png?asset'
import colorLight from './icons/color-light.png?asset'
import monoDark from './icons/mono-dark.png?asset'
import monoLight from './icons/mono-light.png?asset'
import { canWrite, Library } from './library'
import { serveFile } from './media'
import { adoptSettings, SettingsFile } from './settings'
import { WELCOME } from './welcome'

const isMac = process.platform === 'darwin'
/** Files another app may open straight from a post. Anything else, which could be a program, is only shown in its folder. */
const OPENABLE = /\.(pdf|png|jpe?g|gif|webp|avif|svg|heic|tiff?|mp4|m4v|mov|webm|mp3|m4a|wav|ogg|flac|docx?|xlsx?|pptx?|pages|numbers|key|csv|txt|md|rtf|json|zip|epub)$/i

// Tests point these at a throwaway folder so they never see real writing.
if (process.env.BLOG_USER_DATA) app.setPath('userData', process.env.BLOG_USER_DATA)

protocol.registerSchemesAsPrivileged([{ scheme: 'library-file', privileges: { secure: true, supportFetchAPI: true, stream: true } }])

let window: BrowserWindow | null = null
let settings: SettingsFile
let library: Library
let watcher: FSWatcher | null = null

function openLibrary(root: string): void {
  library = new Library(root)
  watcher?.close()
  let timer: NodeJS.Timeout | undefined
  try {
    watcher = watch(root, { recursive: true }, (_event, name) => {
      if (name && path.basename(name.toString()).startsWith('.')) return
      clearTimeout(timer)
      timer = setTimeout(() => window?.webContents.send('library:changed'), 120)
    })
    watcher.on('error', () => watcher?.close())
  } catch {
    watcher = null // The tree still refreshes after every change made in the app.
  }
}

function prepareLibrary(): void {
  const { root } = settings.value
  if (!existsSync(root)) {
    mkdirSync(root, { recursive: true })
    writeFileSync(path.join(root, 'Welcome.md'), WELCOME)
    settings.update({ lastFile: 'Welcome.md' })
  }
  openLibrary(root)
}

const background = (): string => styleNamed(settings.value.style).background[settings.value.scheme]

const ICONS = { color: { light: colorLight, dark: colorDark }, mono: { light: monoLight, dark: monoDark } }

/**
 * Matches the Dock or taskbar icon to the style, and to light or dark. This lasts while the app is open;
 * the icon on the installed app is part of its signed bundle and stays put.
 */
function applyIcon(): void {
  const icon = nativeImage.createFromPath(ICONS[styleNamed(settings.value.style).mark][settings.value.scheme])
  if (isMac) app.dock?.setIcon(icon)
  else window?.setIcon(icon)
}

function applyScheme(): void {
  nativeTheme.themeSource = settings.value.scheme
  window?.setBackgroundColor(background())
  if (!isMac) window?.setTitleBarOverlay({ color: background(), symbolColor: '#87867f', height: 32 })
}

function createWindow(): void {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const win = new BrowserWindow({
    width: Math.min(1280, width),
    height: Math.min(860, height),
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: 'blog.md',
    backgroundColor: background(),
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 20, y: 18 },
    ...(isMac ? {} : { titleBarOverlay: { color: background(), symbolColor: '#87867f', height: 32 } }),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), sandbox: true, spellcheck: true },
  })
  window = win
  applyIcon()
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => (window = null))

  // The page never navigates; links open in the browser instead.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, done) => done(false))

  // Hold the window open until the last keystrokes are on disk.
  let closing = false
  win.on('close', async (event) => {
    if (closing) return
    event.preventDefault()
    const saved = await flush(win)
    if (!saved) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning',
        message: 'Your latest changes aren’t saved.',
        detail: 'If you close now they will be lost.',
        buttons: ['Keep writing', 'Close anyway'],
        defaultId: 0,
        cancelId: 0,
      })
      if (response === 0) {
        quitting = false
        return
      }
    }
    closing = true
    win.close()
    if (quitting) app.quit()
  })

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'))
}

let quitting = false
app.on('before-quit', () => (quitting = true))

function flush(win: BrowserWindow): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (saved: boolean): void => {
      clearTimeout(timer)
      ipcMain.removeListener('flushed', listener)
      resolve(saved)
    }
    const listener = (_event: unknown, saved: boolean): void => finish(saved)
    const timer = setTimeout(() => finish(false), 5000)
    ipcMain.on('flushed', listener)
    win.webContents.send('flush')
  })
}

function openExternal(url: string): void {
  if (/^(https?:\/\/|mailto:)/i.test(url)) void shell.openExternal(url)
}

function buildMenu(): void {
  const send = (command: Command) => () => window?.webContents.send('command', command)
  const item = (label: string, accelerator: string, command: Command) => ({ label, accelerator, click: send(command) })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [{ role: 'appMenu' as const }] : []),
      {
        label: 'File',
        submenu: [
          item('New Entry', 'CmdOrCtrl+N', 'new'),
          item('New Folder', 'CmdOrCtrl+Shift+N', 'new-folder'),
          { type: 'separator' },
          { label: 'Open Library Folder…', accelerator: 'CmdOrCtrl+O', click: send('choose-root') },
          item('Save Now', 'CmdOrCtrl+S', 'save'),
          { type: 'separator' },
          { role: isMac ? 'close' : 'quit' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'Write',
        submenu: [
          item('Start or Pause Timer', 'CmdOrCtrl+T', 'timer'),
          item('Allow or Block Deleting', 'CmdOrCtrl+D', 'delete-lock'),
        ],
      },
      {
        label: 'View',
        submenu: [
          item('Next Weather', 'CmdOrCtrl+E', 'weather'),
          item('Next Style', 'CmdOrCtrl+J', 'style'),
          item('Light or Dark', 'CmdOrCtrl+L', 'scheme'),
          item('Show or Hide Files', 'CmdOrCtrl+\\', 'sidebar'),
          { type: 'separator' },
          item('Bigger Text', 'CmdOrCtrl+=', 'bigger'),
          item('Smaller Text', 'CmdOrCtrl+-', 'smaller'),
          { type: 'separator' },
          { role: 'togglefullscreen' },
          ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }]),
        ],
      },
      { role: 'windowMenu' },
    ]),
  )
}

function handleIpc(): void {
  ipcMain.handle('library:list', () => library.list())
  ipcMain.handle('library:read', (_e, file: string) => library.read(file))
  ipcMain.handle('library:find', (_e, file: string) => library.find(file))
  ipcMain.handle('library:write', (_e, file: string, text: string, expected: string | null) => library.write(file, text, expected))
  ipcMain.handle('library:create', (_e, folder: string, name: string, text: string) => library.create(folder, name, text))
  ipcMain.handle('library:create-folder', (_e, parent: string, name: string) => library.createFolder(parent, name))
  ipcMain.handle('library:rename', (_e, from: string, name: string) => library.rename(from, name))
  ipcMain.handle('library:move', (_e, from: string, folder: string) => library.move(from, folder))
  ipcMain.handle('library:add-file', (_e, folder: string, name: string, source: string | Uint8Array) => library.addFile(folder, name, source))
  ipcMain.handle('library:open-file', async (_e, file: string) => {
    const full = await library.resolve(file)
    if (!existsSync(full)) throw new Error(`“${path.basename(full)}” isn’t in your library any more.`)
    if (OPENABLE.test(full)) await shell.openPath(full)
    else shell.showItemInFolder(full)
  })
  ipcMain.handle('library:reveal', async (_e, file: string) => shell.showItemInFolder(await library.resolve(file)))
  ipcMain.handle('library:trash', async (_e, file: string, kind: TreeNode['kind']) => {
    const full = await library.resolve(file)
    library.assertNotRoot(full)
    if (kind === 'folder') {
      const { response } = await dialog.showMessageBox(window!, {
        type: 'question',
        message: `Move “${path.basename(full)}” and everything in it to the ${isMac ? 'Trash' : 'Recycle Bin'}?`,
        buttons: ['Move', 'Cancel'],
        cancelId: 1,
      })
      if (response !== 0) return false
    }
    await shell.trashItem(full)
    return true
  })
  ipcMain.handle('library:choose', async () => {
    const { filePaths } = await dialog.showOpenDialog(window!, {
      title: 'Choose where your writing lives',
      defaultPath: settings.value.root,
      properties: ['openDirectory', 'createDirectory'],
    })
    const root = filePaths[0]
    if (!root) return null
    if (!(await canWrite(root))) throw new Error('blog.md can’t write to that folder.')
    settings.update({ root, lastFile: null, expanded: [] })
    openLibrary(root)
    return settings.value
  })
  ipcMain.handle('settings:get', () => settings.value)
  ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => {
    const { root: _root, ...safe } = patch // The folder only changes through the picker.
    settings.update(safe)
    if (safe.scheme || safe.style) {
      applyScheme()
      applyIcon()
    }
  })
  ipcMain.handle('context-menu', (_e, items: MenuItem[]) =>
    new Promise<string | null>((resolve) => {
      let picked: string | null = null
      Menu.buildFromTemplate(items.map(({ id, label }) => ({ label, click: () => (picked = id) }))).popup({
        window: window!,
        // On some platforms the menu closes just before the click arrives.
        callback: () => setTimeout(() => resolve(picked), 50),
      })
    }),
  )
  ipcMain.handle('copy', (_e, text: string) => clipboard.writeText(text))
  ipcMain.handle('open-external', (_e, url: string) => openExternal(url))
}

if (!process.env.BLOG_USER_DATA && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    window?.restore()
    window?.focus()
  })
  void app.whenReady().then(() => {
    // The app was called Drift until 0.2. Pick up where that left off, in the same folder.
    const userData = app.getPath('userData')
    adoptSettings(path.join(userData, '../Drift/settings.json'), path.join(userData, 'settings.json'))
    const documents = app.getPath('documents')
    const home = existsSync(path.join(documents, 'Drift')) ? 'Drift' : 'Blog'
    settings = new SettingsFile(path.join(userData, 'settings.json'), {
      root: process.env.BLOG_LIBRARY ?? path.join(documents, home),
      lastFile: null,
      expanded: [],
      style: 'claude',
      scheme: 'dark',
      weather: 'auto',
      fontSize: 18,
      sidebar: true,
      timerMinutes: 15,
      author: '',
    })
    prepareLibrary()
    // Photos and videos in a post load from the library folder and nowhere else on disk.
    protocol.handle('library-file', (request) => serveFile(request, (file) => library.resolve(file)))
    handleIpc()
    buildMenu()
    applyScheme()
    createWindow()
    app.on('activate', () => {
      if (!window) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
