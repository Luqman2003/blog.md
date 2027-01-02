import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Command, Api } from '../shared/types'

function on(channel: string, fn: (...args: never[]) => void): () => void {
  const listener = (_event: unknown, ...args: unknown[]): void => fn(...(args as never[]))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: Api = {
  platform: process.platform,
  list: () => ipcRenderer.invoke('library:list'),
  read: (path) => ipcRenderer.invoke('library:read', path),
  find: (path) => ipcRenderer.invoke('library:find', path),
  write: (path, text, expected) => ipcRenderer.invoke('library:write', path, text, expected),
  create: (folder, name, text) => ipcRenderer.invoke('library:create', folder, name, text),
  createFolder: (parent, name) => ipcRenderer.invoke('library:create-folder', parent, name),
  rename: (path, name) => ipcRenderer.invoke('library:rename', path, name),
  move: (path, folder) => ipcRenderer.invoke('library:move', path, folder),
  trash: (path, kind) => ipcRenderer.invoke('library:trash', path, kind),
  addFile: async (folder, file) => {
    // Something copied from a browser or a screenshot isn't on disk yet, so its contents go along instead.
    const source = webUtils.getPathForFile(file) || new Uint8Array(await file.arrayBuffer())
    return ipcRenderer.invoke('library:add-file', folder, file.name, source)
  },
  openFile: (path) => ipcRenderer.invoke('library:open-file', path),
  reveal: (path) => ipcRenderer.invoke('library:reveal', path),
  chooseRoot: () => ipcRenderer.invoke('library:choose'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  contextMenu: (items) => ipcRenderer.invoke('context-menu', items),
  copy: (text) => ipcRenderer.invoke('copy', text),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  onLibraryChange: (fn) => on('library:changed', fn),
  onCommand: (fn) => on('command', fn as (command: Command) => void),
  onFlush: (fn) =>
    on('flush', () => {
      fn().catch(() => false).then((saved) => ipcRenderer.send('flushed', saved))
    }),
}

contextBridge.exposeInMainWorld('api', api)
