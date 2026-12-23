import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import type { TreeNode } from '../../../shared/types'

export interface TreeActions {
  open(path: string): void
  toggle(path: string): void
  create(folder: string): void
  createFolder(parent: string): void
  rename(path: string, name: string): void
  move(path: string, folder: string): void
  trash(node: TreeNode): void
  reveal(path: string): void
}

interface Props {
  nodes: TreeNode[]
  expanded: ReadonlySet<string>
  current: string | null
  renaming: string | null
  setRenaming(path: string | null): void
  actions: TreeActions
}

const DRAG = 'application/x-drift-path'
export const parentOf = (path: string): string => path.split('/').slice(0, -1).join('/')
const label = (node: TreeNode): string => (node.kind === 'folder' ? node.name : node.name.replace(/\.(md|markdown)$/i, ''))

function flatten(nodes: TreeNode[], expanded: ReadonlySet<string>, depth = 0): { node: TreeNode; depth: number }[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.children && expanded.has(node.path) ? flatten(node.children, expanded, depth + 1) : []),
  ])
}

export function FileTree({ nodes, expanded, current, renaming, setRenaming, actions }: Props) {
  const [focused, setFocused] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const tree = useRef<HTMLDivElement>(null)
  const rows = flatten(nodes, expanded)
  const has = (path: string | null): boolean => rows.some((row) => row.node.path === path)
  const tabStop = has(focused) ? focused : has(current) ? current : (rows[0]?.node.path ?? null)

  const focusRow = (path: string): void => {
    setFocused(path)
    tree.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.focus()
  }

  const onKeyDown = (event: KeyboardEvent, node: TreeNode, index: number): void => {
    if (event.target !== event.currentTarget) return
    const isOpen = expanded.has(node.path)
    const step = (to: number): void => {
      const row = rows[to]
      if (row) focusRow(row.node.path)
    }
    const keys: Record<string, () => void> = {
      ArrowDown: () => step(index + 1),
      ArrowUp: () => step(index - 1),
      Home: () => step(0),
      End: () => step(rows.length - 1),
      ArrowRight: () => (node.kind === 'folder' && !isOpen ? actions.toggle(node.path) : step(index + 1)),
      ArrowLeft: () => (node.kind === 'folder' && isOpen ? actions.toggle(node.path) : parentOf(node.path) && focusRow(parentOf(node.path))),
      Enter: () => activate(node),
      ' ': () => activate(node),
      F2: () => setRenaming(node.path),
      Delete: () => actions.trash(node),
    }
    if (event.key === 'Backspace' && event.metaKey) keys.Backspace = () => actions.trash(node)
    const action = keys[event.key]
    if (!action) return
    event.preventDefault()
    action()
  }

  const activate = (node: TreeNode): void => (node.kind === 'folder' ? actions.toggle(node.path) : actions.open(node.path))

  const menu = async (node: TreeNode | null): Promise<void> => {
    const folder = !node ? '' : node.kind === 'folder' ? node.path : parentOf(node.path)
    const picked = await window.drift.contextMenu([
      { id: 'new', label: 'New Entry' },
      { id: 'folder', label: 'New Folder' },
      ...(node
        ? [
            { id: 'rename', label: 'Rename' },
            { id: 'reveal', label: window.drift.platform === 'darwin' ? 'Show in Finder' : 'Show in Explorer' },
            { id: 'trash', label: window.drift.platform === 'darwin' ? 'Move to Trash' : 'Move to Recycle Bin' },
          ]
        : []),
    ])
    if (picked === 'new') actions.create(folder)
    if (picked === 'folder') actions.createFolder(folder)
    if (picked === 'rename') setRenaming(node!.path)
    if (picked === 'reveal') actions.reveal(node!.path)
    if (picked === 'trash') actions.trash(node!)
  }

  const dropZone = (folder: string) => ({
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(DRAG)) return
      event.preventDefault()
      event.stopPropagation()
      setOver(folder)
    },
    onDrop: (event: DragEvent) => {
      const from = event.dataTransfer.getData(DRAG)
      event.preventDefault()
      event.stopPropagation()
      setOver(null)
      if (from && parentOf(from) !== folder && from !== folder) actions.move(from, folder)
    },
  })

  return (
    <div
      ref={tree}
      role="tree"
      aria-label="Files"
      className={`tree${over === '' ? ' drop' : ''}`}
      {...dropZone('')}
      onDragLeave={(event) => event.currentTarget.contains(event.relatedTarget as Node) || setOver(null)}
      onContextMenu={(event) => {
        event.preventDefault()
        void menu(null)
      }}
    >
      {rows.map(({ node, depth }, index) => (
        <div
          key={node.path}
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={node.path === current}
          aria-expanded={node.kind === 'folder' ? expanded.has(node.path) : undefined}
          data-path={node.path}
          className={`row ${node.kind}${over === node.path ? ' drop' : ''}`}
          style={{ paddingLeft: depth * 24 }}
          tabIndex={node.path === tabStop ? 0 : -1}
          draggable={renaming !== node.path}
          title={node.name}
          onFocus={() => setFocused(node.path)}
          onClick={() => renaming !== node.path && activate(node)}
          onKeyDown={(event) => onKeyDown(event, node, index)}
          onContextMenu={(event) => {
            event.preventDefault()
            event.stopPropagation()
            void menu(node)
          }}
          onDragStart={(event) => {
            event.dataTransfer.setData(DRAG, node.path)
            event.dataTransfer.effectAllowed = 'move'
          }}
          onDragEnd={() => setOver(null)}
          {...dropZone(node.kind === 'folder' ? node.path : parentOf(node.path))}
        >
          <i aria-hidden="true">└</i>
          {renaming === node.path ? (
            <RenameField
              initial={label(node)}
              onDone={(name) => {
                setRenaming(null)
                if (name && name !== label(node)) actions.rename(node.path, name)
              }}
            />
          ) : (
            <span>
              {label(node)}
              {node.kind === 'folder' && <b aria-hidden="true">{expanded.has(node.path) ? '/' : '/…'}</b>}
            </span>
          )}
        </div>
      ))}
      {!rows.length && <p className="hint">Nothing here yet.</p>}
    </div>
  )
}

function RenameField({ initial, onDone }: { initial: string; onDone(name: string | null): void }) {
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => input.current?.select(), [])
  const finish = (name: string | null): void => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  return (
    <input
      ref={input}
      autoFocus
      defaultValue={initial}
      aria-label="New name"
      onBlur={(event) => finish(event.target.value.trim())}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) finish(event.currentTarget.value.trim())
        if (event.key === 'Escape') finish(null)
      }}
    />
  )
}
