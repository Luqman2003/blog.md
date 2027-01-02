export interface TreeNode {
  name: string
  /** Path relative to the library root, always with forward slashes. */
  path: string
  kind: 'file' | 'folder'
  children?: TreeNode[]
}

export type Season = 'winter' | 'spring' | 'summer' | 'autumn'
export type Weather = 'auto' | Season | 'off'
export type Scheme = 'dark' | 'light'

export interface Settings {
  root: string
  lastFile: string | null
  expanded: string[]
  /** Which design to use. Each one is a file in styles/themes. */
  style: string
  scheme: Scheme
  weather: Weather
  fontSize: number
  sidebar: boolean
  timerMinutes: number
  author: string
}

export type WriteResult =
  | { ok: true }
  | { ok: false; diskText: string }
  /** Another app renamed or moved the file, or took it out of the library (null). */
  | { ok: false; movedTo: string | null }

export type Command =
  | 'new' | 'new-folder' | 'save' | 'timer' | 'delete-lock' | 'weather'
  | 'scheme' | 'style' | 'sidebar' | 'bigger' | 'smaller' | 'choose-root'

export interface MenuItem {
  id: string
  label: string
}

export interface Api {
  platform: string
  list(): Promise<TreeNode[]>
  read(path: string): Promise<string>
  /** Where a file is now, in case another app renamed or moved it. */
  find(path: string): Promise<string | null>
  write(path: string, text: string, expected: string | null): Promise<WriteResult>
  create(folder: string, name: string, text: string): Promise<string>
  createFolder(parent: string, name: string): Promise<string>
  rename(path: string, name: string): Promise<string>
  move(path: string, folder: string): Promise<string>
  trash(path: string, kind: TreeNode['kind']): Promise<boolean>
  /** Copies a dropped or pasted file in next to the posts in a folder, and says where it is. */
  addFile(folder: string, file: File): Promise<string>
  /** Opens a file from a post in its own app. */
  openFile(path: string): Promise<void>
  reveal(path: string): Promise<void>
  chooseRoot(): Promise<Settings | null>
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Omit<Settings, 'root'>>): Promise<void>
  contextMenu(items: MenuItem[]): Promise<string | null>
  copy(text: string): Promise<void>
  openExternal(url: string): Promise<void>
  onLibraryChange(fn: () => void): () => void
  onCommand(fn: (command: Command) => void): () => void
  /** The window is closing; resolve true once everything is on disk. */
  onFlush(fn: () => Promise<boolean>): () => void
}
