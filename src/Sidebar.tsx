import { useEffect, useRef, useState } from 'react'
import {
  ChevronRight, FileText, FilePlus2, Folder, FolderOpen, FolderPlus, RefreshCw, MoreHorizontal,
  Pencil, Trash2, Search, FileType, ChevronsDownUp, FolderInput, X, Lock, FolderX, Heart, Image as ImageIcon, FileUp, FileCode2, FileSpreadsheet,
} from 'lucide-react'
import { DONATE_URL } from './config'
import { type DocNode, isTxt, mediaKind, importKind, isPlainText, parentPath } from './fs'

interface Props {
  tree: DocNode[]
  defaultDir: string | null
  openPath: string | null
  expanded: Set<string>
  setExpanded: (s: Set<string>) => void
  onOpen: (n: DocNode) => void
  onCreate: (dirPath: string, kind: 'file' | 'dir', name: string) => Promise<void>
  onRename: (n: DocNode, name: string) => Promise<void>
  onDelete: (n: DocNode) => void
  onMove: (n: DocNode, dirPath: string) => void
  onRefresh: () => void
  onAddFolder: () => void
  onCloseFolder: (id: string) => void
  onCloseAll: () => void
  onGrant: (id: string) => void
  onOpenFiles: () => void
  onCloseFile: (path: string) => void
  onCloseAllFiles: () => void
  onDropHandles: (handles: FileSystemHandle[]) => void
}

type Pending = { type: 'create'; kind: 'file' | 'dir'; dirPath: string } | { type: 'rename'; node: DocNode } | null

export default function Sidebar(p: Props) {
  const [pending, setPending] = useState<Pending>(null)
  const [menu, setMenu] = useState<{ node: DocNode | null; x: number; y: number } | null>(null)
  const [filter, setFilter] = useState('')
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [extDrop, setExtDrop] = useState(false)
  const dragNode = useRef<DocNode | null>(null)

  useEffect(() => {
    const close = () => setMenu(null)
    window.addEventListener('click', close)
    window.addEventListener('blur', close)
    return () => { window.removeEventListener('click', close); window.removeEventListener('blur', close) }
  }, [])

  const toggle = (path: string, force?: boolean) => {
    const s = new Set(p.expanded)
    const open = force ?? !s.has(path)
    open ? s.add(path) : s.delete(path)
    p.setExpanded(s)
  }

  // The folder new files/folders go into: the last clicked folder, else the open doc's folder.
  const [selDir, setSelDir] = useState<string | null>(null)
  useEffect(() => setSelDir(null), [p.openPath])
  const allDirs = new Set(flattenDirs(p.tree))
  const target = selDir && allDirs.has(selDir) ? selDir : p.defaultDir
  const targetName = target ? (target.includes('/') ? target.slice(target.lastIndexOf('/') + 1) : p.tree.find((n) => n.path === target)?.name ?? '') : ''

  const startCreate = (kind: 'file' | 'dir', dirPath: string | null) => {
    if (!dirPath) return
    toggle(dirPath, true)
    setPending({ type: 'create', kind, dirPath })
  }

  const q = filter.trim().toLowerCase()
  const matches = (n: DocNode): boolean =>
    !q || (!n.root && n.path.slice(n.path.indexOf('/') + 1).toLowerCase().includes(q)) || (n.children ?? []).some(matches)

  const renderInput = (depth: number, kind: 'file' | 'dir', initial: string, done: (v: string) => Promise<void>) => (
    <NameInput depth={depth} kind={kind} initial={initial} onCancel={() => setPending(null)}
      onSubmit={async (v) => { try { await done(v) } catch (e: any) { alert(e.message) } finally { setPending(null) } }} />
  )

  const drop = (dirPath: string) => ({
    onDragOver: (e: React.DragEvent) => {
      const n = dragNode.current
      if (!n || n.path === dirPath || parentPath(n.path) === dirPath || dirPath.startsWith(n.path + '/')) return
      e.preventDefault()
      setDropTarget(dirPath)
    },
    onDragLeave: () => setDropTarget((t) => (t === dirPath ? null : t)),
    onDrop: (e: React.DragEvent) => {
      if (!dragNode.current) return // a drop from the desktop, handled by the sidebar
      e.preventDefault()
      e.stopPropagation()
      setDropTarget(null)
      p.onMove(dragNode.current, dirPath)
      dragNode.current = null
    },
  })

  function renderNodes(nodes: DocNode[], depth: number, dirPath: string): any {
    const creatingHere = pending?.type === 'create' && pending.dirPath === dirPath
    return (
      <>
        {creatingHere && pending.kind === 'dir' && renderInput(depth, 'dir', '', (v) => p.onCreate(dirPath, 'dir', v))}
        {nodes.filter(matches).map((n) => {
          const isOpen = n.kind === 'dir' && (p.expanded.has(n.path) || !!q)
          if (n.root && n.loose) return (
            <div key={n.path} className="ws-block">
              <div
                className="tree-row ws-root"
                onClick={() => toggle(n.path)}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ node: n, x: e.clientX, y: e.clientY }) }}
                title="Files opened on their own"
              >
                <ChevronRight size={14} className={`chev${isOpen ? ' open' : ''}`} />
                <span className="tree-name">{n.name}</span>
                <span className="row-actions">
                  <button title="Open more files" onClick={(e) => { e.stopPropagation(); p.onOpenFiles() }}><FileUp size={14} /></button>
                  <button title="Close all open files (they stay on disk)" onClick={(e) => { e.stopPropagation(); p.onCloseAllFiles() }}><X size={14} /></button>
                </span>
              </div>
              {isOpen && renderNodes(n.children ?? [], depth, n.path)}
            </div>
          )
          if (n.root) return (
            <div key={n.path} className="ws-block">
              <div
                className={`tree-row ws-root${dropTarget === n.path ? ' drop' : ''}${n.locked ? ' locked' : ''}${selDir === n.path ? ' dir-selected' : ''}`}
                {...(n.locked ? {} : drop(n.path))}
                onClick={() => { if (n.locked) return p.onGrant(n.path); toggle(n.path); setSelDir(n.path) }}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ node: n, x: e.clientX, y: e.clientY }) }}
                title={n.locked ? 'Click to allow access to this folder again' : n.name}
              >
                {n.locked ? <Lock size={13} className="chev" /> : <ChevronRight size={14} className={`chev${isOpen ? ' open' : ''}`} />}
                <span className="tree-name">{n.name}</span>
                {n.locked && <span className="ws-grant">Allow access</span>}
                <span className="row-actions">
                  {!n.locked && (
                    <>
                      <button title="New doc" onClick={(e) => { e.stopPropagation(); startCreate('file', n.path) }}><FilePlus2 size={14} /></button>
                      <button title="New folder" onClick={(e) => { e.stopPropagation(); startCreate('dir', n.path) }}><FolderPlus size={14} /></button>
                    </>
                  )}
                  <button title="Close folder (files stay on disk)" onClick={(e) => { e.stopPropagation(); p.onCloseFolder(n.path) }}><X size={14} /></button>
                </span>
              </div>
              {isOpen && !n.locked && renderNodes(n.children ?? [], depth, n.path)}
              {isOpen && !n.locked && !n.children?.length && !(pending?.type === 'create' && pending.dirPath === n.path) && (
                <div className="tree-empty small">No docs yet: <button className="link" onClick={() => startCreate('file', n.path)}>create one</button></div>
              )}
            </div>
          )
          if (pending?.type === 'rename' && pending.node.path === n.path)
            return <div key={n.path}>{renderInput(depth, n.kind, n.name, (v) => p.onRename(n, v))}</div>
          return (
            <div key={n.path}>
              <div
                className={`tree-row${n.path === p.openPath ? ' selected' : ''}${dropTarget === n.path ? ' drop' : ''}${selDir === n.path ? ' dir-selected' : ''}`}
                style={{ paddingLeft: 8 + depth * 14 }}
                draggable={!n.loose}
                onDragStart={() => (dragNode.current = n)}
                {...(n.kind === 'dir' ? drop(n.path) : {})}
                onClick={() => { if (n.kind === 'dir') { toggle(n.path); setSelDir(n.path) } else p.onOpen(n) }}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ node: n, x: e.clientX, y: e.clientY }) }}
                title={n.path}
              >
                {n.kind === 'dir' ? (
                  <>
                    <ChevronRight size={14} className={`chev${isOpen ? ' open' : ''}`} />
                    {isOpen ? <FolderOpen size={15} className="ico-folder" /> : <Folder size={15} className="ico-folder" />}
                  </>
                ) : (
                  <>
                    <span className="chev-space" />
                    {importKind(n.name) === 'docx' ? <FileText size={15} className="ico-docx" />
                      : importKind(n.name) === 'html' ? <FileCode2 size={15} className="ico-html" />
                      : importKind(n.name) === 'csv' ? <FileSpreadsheet size={15} className="ico-csv" />
                      : isPlainText(n.name) ? <FileCode2 size={15} className="ico-file" />
                      : mediaKind(n.name) === 'image' ? <ImageIcon size={15} className="ico-img" />
                      : mediaKind(n.name) === 'pdf' ? <FileText size={15} className="ico-pdf" />
                      : isTxt(n.name) ? <FileType size={15} className="ico-txt" /> : <FileText size={15} className="ico-file" />}
                  </>
                )}
                <span className="tree-name">{n.kind === 'file' ? n.name.replace(/\.(md|markdown)$/i, '') : n.name}</span>
                {n.loose && n.locked && <span className="ws-grant">Allow</span>}
                <span className="row-actions">
                  {n.kind === 'dir' && (
                    <button title="New doc in folder" onClick={(e) => { e.stopPropagation(); startCreate('file', n.path) }}><FilePlus2 size={14} /></button>
                  )}
                  {n.loose
                    ? <button title="Close (file stays on disk)" onClick={(e) => { e.stopPropagation(); p.onCloseFile(n.path) }}><X size={14} /></button>
                    : <button title="More" onClick={(e) => { e.stopPropagation(); setMenu({ node: n, x: e.clientX, y: e.clientY }) }}><MoreHorizontal size={14} /></button>}
                </span>
              </div>
              {isOpen && renderNodes(n.children ?? [], depth + 1, n.path)}
            </div>
          )
        })}
        {creatingHere && pending.kind === 'file' && renderInput(depth, 'file', '', (v) => p.onCreate(dirPath, 'file', v))}
      </>
    )
  }

  return (
    <aside
      className={`sidebar${extDrop ? ' ext-drop' : ''}`}
      onDragOver={(e) => {
        if (dragNode.current || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setExtDrop(true)
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setExtDrop(false) }}
      onDrop={(e) => {
        if (dragNode.current) return
        e.preventDefault()
        setExtDrop(false)
        // handles must be requested synchronously, before any await
        const pending = [...e.dataTransfer.items]
          .filter((i) => i.kind === 'file')
          .map((i) => (i as any).getAsFileSystemHandle?.() as Promise<FileSystemHandle | null> | undefined)
          .filter(Boolean) as Promise<FileSystemHandle | null>[]
        Promise.all(pending).then((hs) => p.onDropHandles(hs.filter(Boolean) as FileSystemHandle[]))
      }}
    >
      {extDrop && <div className="drop-hint"><FileUp size={22} />Drop files or folders to open them</div>}
      <div className="side-head">
        <span className="side-title">Folders</span>
        <div className="side-actions">
          <button title={`New file${targetName ? ` in ${targetName}` : ''}`} disabled={!target} onClick={() => startCreate('file', target)}><FilePlus2 size={16} /></button>
          <button title={`New folder${targetName ? ` in ${targetName}` : ''}`} disabled={!target} onClick={() => startCreate('dir', target)}><FolderPlus size={16} /></button>
          <button title="Add a folder from your computer" onClick={p.onAddFolder}><FolderInput size={16} /></button>
          <button title="Open file(s) from your computer" onClick={p.onOpenFiles}><FileUp size={16} /></button>
          <button title="Collapse all" onClick={() => p.setExpanded(new Set())}><ChevronsDownUp size={16} /></button>
          <button title="Refresh from disk" onClick={p.onRefresh}><RefreshCw size={15} /></button>
        </div>
      </div>
      <div className="side-search">
        <Search size={14} />
        <input placeholder="Filter files…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div
        className="tree"
        onContextMenu={(e) => { e.preventDefault(); setMenu({ node: null, x: e.clientX, y: e.clientY }) }}
      >
        {renderNodes(p.tree, 0, '')}
        <div className="add-row">
          <button onClick={() => startCreate('file', target)} disabled={!target} title={targetName ? `New empty file in ${targetName}` : 'Open a folder first'}><FilePlus2 size={14} /> New file</button>
          <button onClick={() => startCreate('dir', target)} disabled={!target} title={targetName ? `New empty folder in ${targetName}` : 'Open a folder first'}><FolderPlus size={14} /> New folder</button>
          <button onClick={p.onAddFolder} title="Add a folder from your computer"><FolderInput size={14} /> Add folder…</button>
          <button onClick={p.onOpenFiles} title="Open one or more files from your computer"><FileUp size={14} /> Open files…</button>
        </div>
        {targetName && <div className="add-target">New items go in <b>{targetName}</b></div>}
      </div>
      {DONATE_URL && (
        <a className="support" href={DONATE_URL} target="_blank" rel="noopener noreferrer">
          <Heart size={14} /> Support MDocs
        </a>
      )}

      {menu && (
        <div className="ctx-menu" style={{ left: menu.x, top: Math.min(menu.y, window.innerHeight - 200) }} onClick={(e) => e.stopPropagation()}>
          {(!menu.node || (menu.node.kind === 'dir' && !menu.node.locked && !menu.node.loose)) && (
            <>
              <button onClick={() => { startCreate('file', menu.node?.path ?? p.defaultDir); setMenu(null) }}><FilePlus2 size={14} /> New doc</button>
              <button onClick={() => { startCreate('dir', menu.node?.path ?? p.defaultDir); setMenu(null) }}><FolderPlus size={14} /> New folder</button>
            </>
          )}
          {(!menu.node || (menu.node.root && !menu.node.loose)) && (
            <button onClick={() => { p.onAddFolder(); setMenu(null) }}><FolderInput size={14} /> Add folder…</button>
          )}
          {(!menu.node || menu.node.loose) && (
            <button onClick={() => { p.onOpenFiles(); setMenu(null) }}><FileUp size={14} /> Open files…</button>
          )}
          {menu.node?.loose && menu.node.root && (
            <button onClick={() => { p.onCloseAllFiles(); setMenu(null) }}><X size={14} /> Close all open files</button>
          )}
          {menu.node?.loose && !menu.node.root && (
            <button onClick={() => { p.onCloseFile(menu.node!.path); setMenu(null) }}><X size={14} /> Close</button>
          )}
          {menu.node?.root && !menu.node.loose && (
            <button onClick={() => { p.onCloseFolder(menu.node!.path); setMenu(null) }}><X size={14} /> Close folder</button>
          )}
          {!menu.node && p.tree.length > 1 && (
            <button onClick={() => { p.onCloseAll(); setMenu(null) }}><FolderX size={14} /> Close all folders</button>
          )}
          {menu.node && !menu.node.root && !menu.node.loose && (
            <>
              <button onClick={() => { setPending({ type: 'rename', node: menu.node! }); setMenu(null) }}><Pencil size={14} /> Rename</button>
              <button className="danger" onClick={() => { p.onDelete(menu.node!); setMenu(null) }}><Trash2 size={14} /> Delete</button>
            </>
          )}
        </div>
      )}
    </aside>
  )
}

function NameInput({ depth, kind, initial, onSubmit, onCancel }: { depth: number; kind: 'file' | 'dir'; initial: string; onSubmit: (v: string) => void; onCancel: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  const submit = (v: string) => { if (done.current) return; done.current = true; onSubmit(v) }
  const cancel = () => { if (done.current) return; done.current = true; onCancel() }
  useEffect(() => {
    const el = ref.current!
    el.focus()
    const dot = initial.lastIndexOf('.')
    el.setSelectionRange(0, kind === 'file' && dot > 0 ? dot : initial.length)
  }, [])
  return (
    <div className="tree-row editing" style={{ paddingLeft: 8 + depth * 14 }}>
      <span className="chev-space" />
      {kind === 'dir' ? <Folder size={15} className="ico-folder" /> : <FileText size={15} className="ico-file" />}
      <input
        ref={ref}
        defaultValue={initial}
        placeholder={kind === 'dir' ? 'folder name' : 'doc name'}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.currentTarget.value.trim()) submit(e.currentTarget.value.trim())
          if (e.key === 'Escape') cancel()
        }}
        onBlur={(e) => (e.currentTarget.value.trim() && e.currentTarget.value.trim() !== initial ? submit(e.currentTarget.value.trim()) : cancel())}
      />
    </div>
  )
}

function flattenDirs(nodes: DocNode[], acc: string[] = []): string[] {
  for (const n of nodes) if (n.kind === 'dir' && !n.locked && !n.loose) { acc.push(n.path); flattenDirs(n.children ?? [], acc) }
  return acc
}
