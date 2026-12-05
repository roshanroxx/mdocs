import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor as TEditor } from '@tiptap/react'
import {
  BookOpen, PenLine, Code2, Palette as PaletteIcon, Search, PanelLeft, FolderOpen, ShieldCheck,
  FileText, Sparkles, Keyboard, FolderTree, Wand2, ListTree, Check, CircleAlert, Loader2, FileType, Plus,
  History, Folder, X, Lock, Heart, Coffee, FileDown, FileUp, Eye,
} from 'lucide-react'
import { DONATE_URL, REPO_URL } from './config'
import Editor, { getMarkdown, imageIO, type Heading } from './Editor'
import Sidebar from './Sidebar'
import Palette, { type PaletteItem } from './Palette'
import MediaView, { formatBytes } from './MediaView'
import { exportToPdf } from './exportPdf'
import { IMPORT_LABEL, type ImportKind, extractDataImages, importToMarkdown } from './importers'
import {
  type DirHandle, type DocNode, type FileHandle, baseName, createDir, createFile, ensurePermission, exists,
  flatten, fsSupported, getDir, idbGet, idbSet, isTxt, joinPath, mediaKind, type MediaKind, LOOSE, pickFiles, pickSaveFile, importKind, isPlainText, canOpen, moveEntry, parentPath, pickDirectory,
  readFile, removeEntry, scan, writeFile,
} from './fs'
import { slugify, splitFrontMatter, txtToMarkdown } from './convert'
import { STARTER } from './templates'
import { THEMES, type Settings, loadSettings, saveSettings } from './settings'

type Mode = 'edit' | 'read' | 'source'
type Status = 'saved' | 'saving' | 'unsaved' | 'error'
interface OpenDoc {
  path: string; handle: FileHandle; fm: string; txt: boolean; lastModified: number
  media?: MediaKind; url?: string; size?: number // photos & PDFs: view only
  imported?: ImportKind // Word / HTML / CSV: shown read-only as Markdown, convertible
  plain?: boolean // code & other text files: plain editor, no "convert" banner
}
interface Workspace { id: string; handle: DirHandle; granted: boolean }
/** A file opened on its own (not through a folder). */
interface LooseFile { id: string; handle: FileHandle; granted: boolean }
const isLoose = (path: string) => path === LOOSE || path.startsWith(LOOSE + '/')
const looseMode = (name: string) => (mediaKind(name) ? 'read' : 'readwrite') as 'read' | 'readwrite'

const newId = () => Math.random().toString(36).slice(2, 8)
async function sameEntry(a: DirHandle, b: DirHandle) {
  try { return await a.isSameEntry(b) } catch { return false }
}

const isMac = navigator.platform.toLowerCase().includes('mac')
const MOD = isMac ? '⌘' : 'Ctrl'

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [loose, setLooseState] = useState<LooseFile[]>([])
  const looseRef = useRef<LooseFile[]>([])
  const [recent, setRecent] = useState<DirHandle[]>([])
  const [ready, setReady] = useState(false)
  const [tree, setTree] = useState<DocNode[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [doc, setDoc] = useState<OpenDoc | null>(null)
  const [docKey, setDocKey] = useState(0)
  const [mode, setMode] = useState<Mode>('edit')
  const [status, setStatus] = useState<Status>('saved')
  const [headings, setHeadings] = useState<Heading[]>([])
  const [activeHeading, setActiveHeading] = useState(-1)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [words, setWords] = useState(0)
  const [progress, setProgress] = useState(0)
  const [nudge, setNudge] = useState(false)

  const body = useRef('') // latest markdown body (without front matter)
  const docRef = useRef<OpenDoc | null>(null)
  docRef.current = doc
  const saveTimer = useRef<number | null>(null)
  const editorRef = useRef<TEditor | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const wsRef = useRef<Workspace[]>([])
  const mediaRef = useRef(settings.media)
  mediaRef.current = settings.media

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3200)
  }, [])

  // ---------------------------------------------------------------- settings / theme
  useEffect(() => {
    saveSettings(settings)
    const apply = () => {
      const t = settings.theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : settings.theme
      document.documentElement.dataset.theme = t
    }
    apply()
    const mq = matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings])
  const set = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }))

  // ---------------------------------------------------------------- workspace (multiple folders)
  /** Split "<wsId>/rel/path" into the folder handle + relative path. */
  const loc = (path: string) => {
    const i = path.indexOf('/')
    const id = i < 0 ? path : path.slice(0, i)
    const ws = wsRef.current.find((w) => w.id === id)
    if (!ws) throw new Error('That folder is no longer open')
    return { ws, root: ws.handle, rel: i < 0 ? '' : path.slice(i + 1) }
  }
  /** Path for display: workspace id replaced by the folder's name. */
  const displayPath = (path: string) => {
    if (isLoose(path)) {
      const f = looseRef.current.find((x) => `${LOOSE}/${x.id}` === path)
      return 'Open files' + (f ? '/' + f.handle.name : '')
    }
    const i = path.indexOf('/')
    const id = i < 0 ? path : path.slice(0, i)
    const ws = wsRef.current.find((w) => w.id === id)
    return (ws?.handle.name ?? id) + (i < 0 ? '' : path.slice(i))
  }

  const refresh = useCallback(async () => {
    const t: DocNode[] = []
    if (looseRef.current.length) {
      t.push({
        kind: 'dir', name: 'Open files', path: LOOSE, handle: null as any, root: true, loose: true,
        children: looseRef.current.map((f) => ({ kind: 'file' as const, name: f.handle.name, path: `${LOOSE}/${f.id}`, handle: f.handle, loose: true, locked: !f.granted })),
      })
    }
    for (const ws of wsRef.current) {
      const children = ws.granted ? await scan(ws.handle, ws.id, { media: mediaRef.current }).catch(() => []) : []
      t.push({ kind: 'dir', name: ws.handle.name, path: ws.id, handle: ws.handle, root: true, locked: !ws.granted, children })
    }
    setTree(t)
    return t
  }, [])

  const setWs = (list: Workspace[]) => {
    wsRef.current = list
    setWorkspaces(list)
    idbSet('workspaces', list.map(({ id, handle }) => ({ id, handle }))).catch(() => {})
  }

  const setLoose = (list: LooseFile[]) => {
    looseRef.current = list
    setLooseState(list)
    idbSet('files', list.map(({ id, handle }) => ({ id, handle }))).catch(() => {})
  }

  /** Open individual files (from the picker or dropped from the desktop). */
  async function addFiles(handles: FileHandle[]) {
    const added: string[] = []
    let list = looseRef.current
    const skipped = handles.filter((h) => !canOpen(h.name)).map((h) => h.name)
    if (skipped.length) notify(`Can't open ${skipped.join(', ')}: this file type isn't supported yet`)
    for (const h of handles.filter((x) => canOpen(x.name))) {
      let existing: LooseFile | undefined
      for (const f of list) if (await sameEntry(f.handle as any, h as any)) existing = f
      if (existing) { added.push(existing.id); continue }
      const granted = await ensurePermission(h, true, looseMode(h.name)).catch(() => false)
      const f: LooseFile = { id: newId(), handle: h, granted }
      list = [...list, f]
      added.push(f.id)
    }
    setLoose(list)
    const t = await refresh()
    setExpanded((s) => new Set(s).add(LOOSE))
    const first = added[0] && flatten(t).find((n) => n.path === `${LOOSE}/${added[0]}`)
    if (first) await openNode(first)
  }

  async function openFiles() {
    try {
      const hs = await pickFiles()
      await flush()
      await addFiles(hs)
    } catch (e: any) {
      if (e?.name !== 'AbortError') notify(e.message)
    }
  }

  async function closeFile(path: string) {
    await flush()
    if (docRef.current?.path === path) setDoc(null)
    setLoose(looseRef.current.filter((f) => `${LOOSE}/${f.id}` !== path))
    await refresh()
  }

  async function closeAllFiles() {
    await flush()
    if (docRef.current && isLoose(docRef.current.path)) setDoc(null)
    setLoose([])
    await refresh()
  }

  /** Files/folders dropped onto the sidebar from the desktop. */
  async function onDropHandles(handles: FileSystemHandle[]) {
    await flush()
    const files: FileHandle[] = []
    for (const h of handles) {
      if (h.kind === 'directory') await addWorkspace(h as DirHandle)
      else files.push(h as FileHandle) // addFiles reports unsupported types
    }
    if (files.length) await addFiles(files)
  }

  async function addRecent(h: DirHandle) {
    const rest: DirHandle[] = []
    for (const r of (await idbGet<DirHandle[]>('recent').catch(() => undefined)) ?? []) if (!(await sameEntry(r, h))) rest.push(r)
    const list = [h, ...rest].slice(0, 10)
    setRecent(list)
    idbSet('recent', list).catch(() => {})
  }

  async function forgetRecent(h: DirHandle) {
    const list: DirHandle[] = []
    for (const r of recent) if (!(await sameEntry(r, h))) list.push(r)
    setRecent(list)
    idbSet('recent', list).catch(() => {})
  }

  /** Add a folder to the workspace (asks for permission if needed). */
  async function addWorkspace(h: DirHandle) {
    for (const w of wsRef.current) {
      if (await sameEntry(w.handle, h)) {
        if (!w.granted) return grantAccess(w.id)
        setExpanded((s) => new Set(s).add(w.id))
        return notify(`"${h.name}" is already open`)
      }
    }
    if (!(await ensurePermission(h, true))) return notify('Permission denied. MDocs needs read & write access to edit files.')
    const ws: Workspace = { id: newId(), handle: h, granted: true }
    setWs([...wsRef.current, ws])
    await addRecent(h)
    const t = await refresh()
    setExpanded((s) => new Set(s).add(ws.id))
    if (!docRef.current) {
      const last = localStorage.getItem(`mdocs.last.${h.name}`)
      const files = flatten(t).filter((n) => n.kind === 'file' && n.path.startsWith(ws.id + '/'))
      const pick = files.find((n) => n.path === `${ws.id}/${last}`) ?? files.find((n) => /^readme\.md$/i.test(n.name))
      if (pick) openNode(pick)
    }
  }

  async function grantAccess(id: string) {
    const ws = wsRef.current.find((w) => w.id === id)
    if (!ws) return
    if (!(await ensurePermission(ws.handle, true))) return notify('Permission denied.')
    setWs(wsRef.current.map((w) => (w.id === id ? { ...w, granted: true } : w)))
    await refresh()
    setExpanded((s) => new Set(s).add(id))
  }

  async function closeWorkspace(id: string) {
    await flush()
    if (docRef.current?.path.startsWith(id + '/')) setDoc(null)
    const closing = wsRef.current.find((w) => w.id === id)
    setWs(wsRef.current.filter((w) => w.id !== id))
    if (closing) await addRecent(closing.handle)
    await refresh()
  }

  async function closeAll() {
    await flush()
    setDoc(null)
    for (const w of [...wsRef.current].reverse()) await addRecent(w.handle)
    setWs([])
    await refresh()
  }

  useEffect(() => {
    // Dev-only test hook: open a sandboxed browser folder (OPFS) without the native picker.
    if (import.meta.env.DEV) Object.assign(window as any, { __mdocsOpen: addWorkspace, __mdocsOpenFiles: addFiles })
    if (!fsSupported()) return
    ;(async () => {
      try {
        let saved = (await idbGet<{ id: string; handle: DirHandle }[]>('workspaces')) ?? []
        const legacy = await idbGet<DirHandle>('root') // from the single-folder version
        if (!saved.length && legacy) saved = [{ id: newId(), handle: legacy }]
        const list = await Promise.all(saved.map(async (w) => ({ ...w, granted: await ensurePermission(w.handle, false).catch(() => false) })))
        setWs(list)
        const savedFiles = (await idbGet<{ id: string; handle: FileHandle }[]>('files')) ?? []
        looseRef.current = await Promise.all(savedFiles.map(async (f) => ({ ...f, granted: await ensurePermission(f.handle, false, looseMode(f.handle.name)).catch(() => false) })))
        setLooseState(looseRef.current)
        setRecent((await idbGet<DirHandle[]>('recent')) ?? (legacy ? [legacy] : []))
        const t = await refresh()
        setExpanded(new Set([LOOSE, ...list.map((w) => w.id)]))
        const last = localStorage.getItem('mdocs.lastDoc')
        const node = last && flatten(t).find((n) => n.path === last && n.kind === 'file')
        if (node) openNode(node)
      } finally {
        setReady(true)
        // Installed as an app: files opened with "Open with MDocs" from the computer
        ;(window as any).launchQueue?.setConsumer((params: { files?: FileHandle[] }) => {
          if (params.files?.length) addFiles(params.files)
        })
      }
    })()
  }, [])

  async function openFolder() {
    try {
      const h = await pickDirectory()
      await flush()
      await addWorkspace(h)
    } catch (e: any) {
      if (e?.name !== 'AbortError') notify(e.message)
    }
  }

  /** Folder where "New doc" goes when nothing more specific is chosen. */
  const defaultDir = () => {
    if (doc && !isLoose(doc.path)) return parentPath(doc.path)
    return wsRef.current.find((w) => w.granted)?.id ?? null
  }

  useEffect(() => { if (wsRef.current.length) refresh() }, [settings.media])

  // ---------------------------------------------------------------- saving
  const save = useCallback(async () => {
    const d = docRef.current
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
    if (!d || d.media || d.imported) return
    setStatus('saving')
    try {
      const text = d.txt ? body.current : d.fm + body.current.trimEnd() + '\n'
      d.lastModified = await writeFile(d.handle, text)
      trackUsage('save')
      setStatus('saved')
    } catch (e: any) {
      setStatus('error')
      notify(`Could not save: ${e.message}`)
    }
  }, [])

  const flush = useCallback(async () => {
    if (saveTimer.current) await save()
  }, [save])

  const onChange = useCallback((md: string) => {
    body.current = md
    setStatus('unsaved')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(save, 600)
    if (editorRef.current) setWords(countWords(editorRef.current.getText()))
  }, [save])

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (saveTimer.current) { save(); e.preventDefault() } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [save])

  // Reload when the file was changed by another program (VS Code, git pull…)
  useEffect(() => {
    const check = async () => {
      const d = docRef.current
      if (!d || d.media || d.imported || saveTimer.current) return
      try {
        const { text, lastModified } = await readFile(d.handle)
        if (lastModified > d.lastModified + 5) {
          const { fm, body: b } = d.txt ? { fm: '', body: text } : splitFrontMatter(text)
          d.lastModified = lastModified
          d.fm = fm
          body.current = b
          setDocKey((k) => k + 1)
          notify('Reloaded: the file was changed on disk')
        }
      } catch { /* file removed */ }
    }
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [])

  // ---------------------------------------------------------------- opening docs
  async function openNode(node: DocNode) {
    if (node.kind !== 'file') return
    await flush()
    if (node.loose && node.locked) {
      if (!(await ensurePermission(node.handle, true, looseMode(node.name)).catch(() => false))) return notify('Permission denied.')
      setLoose(looseRef.current.map((f) => (`${LOOSE}/${f.id}` === node.path ? { ...f, granted: true } : f)))
      await refresh()
    }
    try {
      const fh = node.handle as FileHandle
      const media = mediaKind(node.name)
      const imported = importKind(node.name)
      let b = ''
      if (imported) {
        // Word / HTML / CSV: convert to Markdown in memory and show it read-only
        const file = await fh.getFile()
        b = await importToMarkdown(file, imported)
        setDoc({ path: node.path, handle: fh, fm: '', txt: false, lastModified: file.lastModified, imported, size: file.size })
      } else if (media) {
        // Photos & PDFs: view only, never read as text, never saved.
        const file = await fh.getFile()
        setDoc({ path: node.path, handle: fh, fm: '', txt: false, lastModified: file.lastModified, media, url: URL.createObjectURL(file), size: file.size })
      } else {
        const { text, lastModified } = await readFile(fh)
        const plain = isPlainText(node.name)
        const txt = plain || isTxt(node.name)
        const split = txt ? { fm: '', body: text } : splitFrontMatter(text)
        b = split.body
        setDoc({ path: node.path, handle: fh, fm: split.fm, txt, plain, lastModified })
      }
      body.current = b
      setDocKey((k) => k + 1)
      setStatus('saved')
      setHeadings([])
      setWords(countWords(b))
      scrollRef.current?.scrollTo(0, 0)
      localStorage.setItem('mdocs.lastDoc', node.path)
      if (shouldNudge()) setNudge(true)
      try { const { ws, rel } = loc(node.path); localStorage.setItem(`mdocs.last.${ws.handle.name}`, rel) } catch {}
      // reveal in tree
      setExpanded((s) => {
        const n = new Set(s)
        let p = parentPath(node.path)
        while (p) { n.add(p); p = parentPath(p) }
        return n
      })
    } catch (e: any) {
      notify(`Could not open: ${e.message}`)
    }
  }

  // Free the memory of the previous photo/PDF when another file is opened
  useEffect(() => () => { if (doc?.url) URL.revokeObjectURL(doc.url) }, [doc?.url])

  async function openPath(path: string, t = tree) {
    const node = flatten(t).find((n) => n.path === path)
    if (node) return openNode(node)
    // Not in the scanned tree (e.g. inside an ignored folder), so try directly.
    try {
      const { root, rel } = loc(path)
      const fh = await (await getDir(root, parentPath(rel))).getFileHandle(baseName(rel))
      return openNode({ kind: 'file', name: baseName(path), path, handle: fh })
    } catch {
      notify(`Not found: ${displayPath(path)}`)
    }
  }

  function scrollToHeading(pos: number) {
    const ed = editorRef.current
    if (!ed) return
    const dom = ed.view.nodeDOM(pos) as HTMLElement | null
    dom?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function onLinkClick(href: string) {
    if (!href) return
    if (/^(https?:|mailto:)/i.test(href)) return void window.open(href, '_blank', 'noopener')
    const [p, anchor] = decodeURIComponent(href).split('#')
    if (!p && anchor) {
      const h = headings.find((x) => x.id === slugify(anchor))
      return h ? scrollToHeading(h.pos) : undefined
    }
    if (!doc) return
    openPath(p.startsWith('/') ? doc.path.split('/')[0] + p : resolveRelative(parentPath(doc.path), p))
  }

  // ---------------------------------------------------------------- images on disk
  useEffect(() => {
    const cache = new Map<string, string>()
    imageIO.resolve = async (src) => {
      const d = docRef.current
      if (!src || /^(https?:|data:|blob:)/i.test(src) || !d) return src
      const clean = decodeURIComponent(src.split(/[?#]/)[0])
      const path = clean.startsWith('/') ? d.path.split('/')[0] + clean : resolveRelative(parentPath(d.path), clean)
      if (cache.has(path)) return cache.get(path)!
      try {
        const { root, rel } = loc(path)
        const fh = await (await getDir(root, parentPath(rel))).getFileHandle(baseName(rel))
        const url = URL.createObjectURL(await fh.getFile())
        cache.set(path, url)
        return url
      } catch { return src }
    }
    imageIO.save = async (file) => {
      const d = docRef.current
      if (!d) return null
      if (isLoose(d.path)) {
        notify('To paste images, open the folder that contains this file (Add folder…)')
        return null
      }
      const { root: r, rel: docRel } = loc(d.path)
      const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')
      const base = slugify(file.name.replace(/\.[^.]+$/, '')) || 'image'
      const name = `${base}-${Date.now().toString(36)}.${ext}`
      const dir = await getDir(r, joinPath(parentPath(docRel), 'assets'), true)
      const fh = await dir.getFileHandle(name, { create: true })
      const w = await (fh as any).createWritable()
      await w.write(file)
      await w.close()
      notify(`Image saved to assets/${name}`)
      return `assets/${name}`
    }
  }, [workspaces, doc?.path])

  // ---------------------------------------------------------------- file operations
  const affects = (n: DocNode) => !!doc && (doc.path === n.path || doc.path.startsWith(n.path + '/'))

  async function createDoc(dirPath: string, kind: 'file' | 'dir', name: string) {
    const { root: r, rel } = loc(dirPath)
    await flush()
    if (kind === 'dir') {
      await createDir(r, rel, name)
      await refresh()
      setExpanded((s) => new Set(s).add(joinPath(dirPath, name)))
      return
    }
    const file = /\.\w+$/.test(name) ? name : `${name}.md`
    await createFile(r, rel, file, '') // new files start empty
    const t = await refresh()
    setMode('edit')
    await openPath(joinPath(dirPath, file), t)
  }

  async function quickNewDoc() {
    const dir = defaultDir()
    if (!dir) return notify('Open a folder first')
    const { root, rel } = loc(dir)
    const d = await getDir(root, rel)
    let name = 'Untitled.md', i = 2
    while (await exists(d, name)) name = `Untitled ${i++}.md`
    await createDoc(dir, 'file', name)
  }

  async function renameNode(n: DocNode, name: string) {
    if (n.kind === 'file' && !/\.\w+$/.test(name)) name += n.name.match(/\.\w+$/)?.[0] ?? '.md'
    if (name === n.name) return
    await moveTo(n, parentPath(n.path), name)
  }

  async function moveTo(n: DocNode, dirPath: string, name = n.name) {
    await flush()
    const wasOpen = affects(n) ? doc!.path : null
    try {
      const src = loc(n.path), dst = loc(dirPath)
      await moveEntry(src.root, src.rel, n, await getDir(dst.root, dst.rel), name)
    } catch (e: any) {
      return notify(e.message)
    }
    const newPath = joinPath(dirPath, name)
    const t = await refresh()
    if (wasOpen) await openPath(newPath + wasOpen.slice(n.path.length), t)
  }

  async function deleteNode(n: DocNode) {
    const what = n.kind === 'dir' ? `the folder "${n.name}" and everything inside it` : `"${n.name}"`
    if (!confirm(`Delete ${what}? This removes it from your disk.`)) return
    if (affects(n)) {
      if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
      setDoc(null)
      setStatus('saved')
    }
    try { const { root, rel } = loc(n.path); await removeEntry(root, rel) } catch (e: any) { notify(e.message) }
    await refresh()
  }

  /** Convert the open .txt / Word / HTML / CSV file into a new .md next to it (original is kept). */
  async function convertTxt() {
    if (!doc) return
    await flush()
    const markdown = doc.imported ? body.current : txtToMarkdown(body.current)
    const mdName = (n: string, i = 1) => n.replace(/\.[^.]+$/, '') + (i > 1 ? `-${i}` : '') + '.md'
    const what = doc.imported ? IMPORT_LABEL[doc.imported] : '.txt file'
    if (isLoose(doc.path)) {
      try {
        const fh = await pickSaveFile(mdName(doc.handle.name))
        await writeFile(fh, markdown) // images stay embedded: no folder access here
        await addFiles([fh])
        setMode('edit')
        notify(`Converted to ${fh.name}. The original ${what} was kept.`)
      } catch (e: any) {
        if (e?.name !== 'AbortError') notify(e.message)
      }
      return
    }
    const { root, rel } = loc(doc.path)
    const dir = await getDir(root, parentPath(rel))
    let i = 1, name = mdName(doc.handle.name)
    while (await exists(dir, name)) name = mdName(doc.handle.name, ++i)
    // Images embedded in Word files are saved as separate files in assets/
    const { md, images } = extractDataImages(markdown, slugify(name.replace(/\.md$/, '')) || 'image')
    if (images.length) {
      const assets = await getDir(root, joinPath(parentPath(rel), 'assets'), true)
      for (const img of images) await writeFile(await assets.getFileHandle(img.name, { create: true }), img.blob as any)
    }
    await createFile(root, parentPath(rel), name, md)
    const t = await refresh()
    setMode('edit')
    await openPath(joinPath(parentPath(doc.path), name), t)
    notify(`Converted to ${name}${images.length ? ` (${images.length} image${images.length > 1 ? 's' : ''} saved to assets/)` : ''}. The original ${what} was kept.`)
  }

  async function createStarter() {
    const target = defaultDir()
    if (!target) return notify('Open a folder first')
    const { ws, root } = loc(target)
    for (const [path, content] of Object.entries(STARTER)) {
      const dir = await getDir(root, parentPath(path), true)
      if (!(await exists(dir, baseName(path)))) await createFile(root, parentPath(path), baseName(path), content)
    }
    const t = await refresh()
    setExpanded((s) => new Set(s).add(ws.id).add(`${ws.id}/docs`))
    await openPath(`${ws.id}/README.md`, t)
    notify('Starter documentation created')
  }

  // ---------------------------------------------------------------- modes
  // Reading mode hides the sidebar temporarily and never changes the saved setting.
  const [readSidebar, setReadSidebar] = useState(false)
  const sidebarVisible = mode === 'read' ? readSidebar : settings.sidebar
  const toggleSidebar = () => (mode === 'read' ? setReadSidebar(!readSidebar) : set({ sidebar: !settings.sidebar }))
  function switchMode(m: Mode) {
    if (mode === m) return
    if (m === 'read') setReadSidebar(false)
    // Entering/leaving raw markdown: rebuild the view from the latest text
    if (mode === 'source' || m === 'source') setDocKey((k) => k + 1)
    setMode(m)
  }

  const isMd = !!doc && !doc.txt && !doc.media && !doc.imported
  const isImported = !!doc?.imported

  async function exportPdf() {
    if (!(isMd || isImported) || !doc) return
    await flush()
    if (mode === 'source') {
      // the rich view isn't mounted in raw-markdown mode, so switch, then export
      switchMode('edit')
      return void setTimeout(exportPdf, 350)
    }
    const el = editorRef.current?.view.dom as HTMLElement | undefined
    if (!el) return
    const title = doc.handle.name.replace(/\.[^.]+$/, '')
    notify('Choose “Save as PDF” as the printer')
    await exportToPdf(el, title, `font-${settings.font}`)
  }

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && (k === 'k' || k === 'p')) { e.preventDefault(); setPaletteOpen((o) => !o) }
      else if (mod && k === 's') { e.preventDefault(); save() }
      else if (mod && e.shiftKey && k === 'e' && isMd) { e.preventDefault(); e.stopPropagation(); exportPdf() }
      else if (mod && k === 'e' && isMd) { e.preventDefault(); e.stopPropagation(); switchMode(mode === 'read' ? 'edit' : 'read') }
      else if (mod && k === '/' && isMd) { e.preventDefault(); switchMode(mode === 'source' ? 'edit' : 'source') }
      else if (mod && k === '\\') { e.preventDefault(); toggleSidebar() }
      else if (e.altKey && k === 'n') { e.preventDefault(); quickNewDoc() }
      else if (k === 'escape' && mode === 'read' && !paletteOpen) switchMode('edit')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // ---------------------------------------------------------------- scroll spy + progress
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScroll = () => {
      setProgress(el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 0)
      const ed = editorRef.current
      if (!ed || !headings.length) return
      let active = 0
      headings.forEach((h, i) => {
        const dom = ed.view.nodeDOM(h.pos) as HTMLElement | null
        if (dom && dom.getBoundingClientRect().top < 140) active = i
      })
      setActiveHeading(active)
    }
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [headings, docKey, mode])

  // ---------------------------------------------------------------- palette items
  const paletteItems: PaletteItem[] = useMemo(() => {
    const files = flatten(tree).filter((n) => n.kind === 'file').map((n) => ({
      id: 'f:' + n.path, kind: 'file' as const, label: n.name.replace(/\.(md|markdown)$/i, ''), sub: displayPath(parentPath(n.path)), run: () => openNode(n),
    }))
    const cmd = (id: string, label: string, run: () => void, sub?: string): PaletteItem => ({ id: 'c:' + id, kind: 'command', label, run, sub })
    return [
      ...files,
      cmd('new', 'New doc', quickNewDoc, 'Alt+N'),
      ...(isMd ? [
        cmd('read', mode === 'read' ? 'Switch to editing' : 'Switch to reading mode', () => switchMode(mode === 'read' ? 'edit' : 'read'), `${MOD}+E`),
        cmd('source', mode === 'source' ? 'Back to rich editor' : 'Edit raw markdown', () => switchMode(mode === 'source' ? 'edit' : 'source'), `${MOD}+/`),
        cmd('pdf', 'Export to PDF', exportPdf, `${MOD}+Shift+E`),
      ] : []),
      ...(doc?.txt && !doc.plain ? [cmd('convert', 'Convert this .txt to Markdown', convertTxt)] : []),
      ...(doc?.imported ? [cmd('convert', `Convert this ${IMPORT_LABEL[doc.imported].toLowerCase()} to Markdown`, convertTxt)] : []),
      ...(isImported ? [cmd('pdf', 'Export to PDF', exportPdf)] : []),
      cmd('sidebar', 'Toggle sidebar', () => toggleSidebar(), `${MOD}+\\`),
      cmd('toc', 'Toggle outline', () => set({ toc: !settings.toc })),
      cmd('folder', 'Add folder to workspace…', openFolder),
      cmd('files', 'Open file(s)…', openFiles),
      ...workspaces.map((w) => cmd('close-' + w.id, `Close folder: ${w.handle.name}`, () => closeWorkspace(w.id))),
      ...recent.filter((r) => !workspaces.some((w) => w.handle.name === r.name)).map((r, i) => cmd('recent-' + i, `Open recent: ${r.name}`, () => addWorkspace(r))),
      cmd('refresh', 'Refresh files from disk', () => refresh()),
      cmd('starter', 'Create starter project docs', createStarter),
      ...(DONATE_URL ? [cmd('donate', 'Support MDocs ♥', () => window.open(DONATE_URL, '_blank', 'noopener'), 'Donate')] : []),
      ...THEMES.map((t) => cmd('theme-' + t.id, `Theme: ${t.name}`, () => set({ theme: t.id }))),
      cmd('font-sans', 'Font: Sans', () => set({ font: 'sans' })),
      cmd('font-serif', 'Font: Serif', () => set({ font: 'serif' })),
      cmd('font-mono', 'Font: Mono', () => set({ font: 'mono' })),
    ]
  }, [tree, doc, mode, settings, workspaces, recent, loose])

  // ================================================================ render
  if (!fsSupported()) return <Unsupported />
  if (!ready) return null
  if (!workspaces.length && !loose.length) return <Welcome onOpenFiles={openFiles} onOpen={openFolder} recent={recent} onOpenRecent={addWorkspace} onForget={forgetRecent} toast={toast} />

  const showToc = settings.toc && headings.length >= 2 && ((isMd && mode !== 'source') || isImported)
  const siblings = doc?.media === 'image'
    ? flatten(tree).filter((n) => n.kind === 'file' && parentPath(n.path) === parentPath(doc.path) && mediaKind(n.name) === 'image')
    : []
  const crumbs = doc ? displayPath(doc.path).split('/') : []
  const readMins = Math.max(1, Math.round(words / 220))

  return (
    <div className={`app font-${settings.font} width-${settings.width} mode-${mode}`} style={{ ['--doc-size' as any]: `${settings.size}px` }}>
      {mode === 'read' && <div className="progress" style={{ transform: `scaleX(${progress})` }} />}
      {sidebarVisible && (
        <Sidebar
          tree={tree}
          defaultDir={defaultDir()}
          openPath={doc?.path ?? null}
          expanded={expanded}
          setExpanded={setExpanded}
          onOpen={openNode}
          onCreate={createDoc}
          onRename={renameNode}
          onDelete={deleteNode}
          onMove={(n, d) => moveTo(n, d)}
          onRefresh={() => refresh().then(() => notify('Files refreshed'))}
          onAddFolder={openFolder}
          onOpenFiles={openFiles}
          onCloseFile={closeFile}
          onCloseAllFiles={closeAllFiles}
          onDropHandles={onDropHandles}
          onCloseFolder={closeWorkspace}
          onCloseAll={closeAll}
          onGrant={grantAccess}
        />
      )}

      <main className="main">
        <header className="topbar">
          <button className="icon-btn" title={`Toggle sidebar (${MOD}+\\)`} onClick={() => toggleSidebar()}><PanelLeft size={17} /></button>
          <div className="crumbs">
            {crumbs.map((c, i) => (
              <span key={i} className={i === crumbs.length - 1 ? 'crumb-last' : 'crumb'}>
                {i === crumbs.length - 1 ? c.replace(/\.(md|markdown)$/i, '') : c}
                {i < crumbs.length - 1 && <span className="crumb-sep">/</span>}
              </span>
            ))}
          </div>
          {doc && !doc.media && !doc.imported && <SaveBadge status={status} />}
          <div className="grow" />
          {isMd && (
            <div className="segmented" role="tablist">
              <button className={mode === 'edit' ? 'on' : ''} onClick={() => switchMode('edit')} title="Edit (rich text)"><PenLine size={15} /> Edit</button>
              <button className={mode === 'read' ? 'on' : ''} onClick={() => switchMode('read')} title={`Reading mode (${MOD}+E)`}><BookOpen size={15} /> Read</button>
              <button className={mode === 'source' ? 'on' : ''} onClick={() => switchMode('source')} title={`Raw markdown (${MOD}+/)`}><Code2 size={15} /> Markdown</button>
            </div>
          )}
          {(isMd || isImported) && (
            <button className="icon-btn" title={`Export to PDF (${MOD}+Shift+E)`} onClick={exportPdf}><FileDown size={17} /></button>
          )}
          {DONATE_URL && (
            <a className="coffee-btn" href={DONATE_URL} target="_blank" rel="noopener noreferrer" title="MDocs is free. Support its development" onClick={() => markNudge('donated')}>
              <Coffee size={15} /><span>Support</span>
            </a>
          )}
          <button className="icon-btn" title={`Search & commands (${MOD}+K)`} onClick={() => setPaletteOpen(true)}><Search size={17} /></button>
          <div className="settings-anchor">
            <button className="icon-btn" title="Appearance" onClick={() => setSettingsOpen((o) => !o)}><PaletteIcon size={17} /></button>
            {settingsOpen && <SettingsPanel settings={settings} set={set} onClose={() => setSettingsOpen(false)} />}
          </div>
        </header>

        <div className="body">
          {doc?.media && doc.url && (
            <MediaView
              name={doc.handle.name}
              kind={doc.media}
              url={doc.url}
              size={doc.size ?? 0}
              siblings={siblings}
              currentPath={doc.path}
              onOpen={openNode}
            />
          )}
          <div className="scroll" ref={scrollRef} hidden={!!doc?.media}>
            {!doc && <Empty locked={tree.some((n) => n.locked)} hasDocs={flatten(tree).some((n) => n.kind === 'file')} onNew={quickNewDoc} onStarter={createStarter} onSearch={() => setPaletteOpen(true)} />}

            {doc?.plain && (
              <div className="doc wide-code">
                <textarea key={docKey} className="source" defaultValue={body.current} spellCheck={false} onChange={(e) => onChange(e.target.value)} />
              </div>
            )}

            {doc?.txt && !doc.plain && (
              <div className="doc">
                <div className="banner">
                  <FileType size={18} />
                  <span>This is a plain text file. Convert it to Markdown to get headings, lists, tables and rich editing.</span>
                  <button className="btn primary" onClick={convertTxt}><Wand2 size={15} /> Convert to .md</button>
                </div>
                <textarea key={docKey} className="source txt" defaultValue={body.current} spellCheck onChange={(e) => onChange(e.target.value)} />
              </div>
            )}

            {isMd && mode === 'source' && (
              <div className="doc">
                <textarea
                  key={docKey}
                  className="source"
                  defaultValue={doc.fm + body.current}
                  spellCheck={false}
                  onChange={(e) => {
                    const { fm, body: b } = splitFrontMatter(e.target.value)
                    doc.fm = fm
                    onChange(b)
                  }}
                />
              </div>
            )}

            {isImported && doc?.imported && (
              <div className="doc">
                <div className="banner">
                  <Eye size={18} />
                  <span><b>{IMPORT_LABEL[doc.imported]}</b> · view only. Convert it to Markdown to edit it here (the original stays unchanged).</span>
                  <button className="btn primary" onClick={convertTxt}><Wand2 size={15} /> Convert to .md</button>
                </div>
                <Editor
                  key={docKey}
                  markdown={body.current}
                  readOnly
                  onChange={() => {}}
                  onLinkClick={onLinkClick}
                  onHeadings={setHeadings}
                  onReady={(e) => { editorRef.current = e; if (e) setWords(countWords(e.getText())) }}
                />
              </div>
            )}

            {isMd && mode !== 'source' && (
              <div className="doc">
                {mode === 'read' && <div className="read-meta">{readMins} min read · {words.toLocaleString()} words</div>}
                <Editor
                  key={docKey}
                  markdown={body.current}
                  readOnly={mode === 'read'}
                  onChange={onChange}
                  onLinkClick={onLinkClick}
                  onHeadings={setHeadings}
                  onReady={(e) => { editorRef.current = e; if (e) setWords(countWords(e.getText())) }}
                />
              </div>
            )}
          </div>

          {showToc && (
            <nav className="toc">
              <div className="toc-title"><ListTree size={14} /> On this page</div>
              {headings.map((h, i) => (
                <button key={i} className={`toc-item l${h.level}${i === activeHeading ? ' active' : ''}`} onClick={() => scrollToHeading(h.pos)}>
                  {h.text || 'Untitled'}
                </button>
              ))}
            </nav>
          )}
        </div>

        {doc && (
          <footer className="statusbar">
            {!doc.media && <span>{words.toLocaleString()} words</span>}
            {!doc.media && <span>{readMins} min read</span>}
            {doc.media === 'image' && siblings.length > 1 && <span className="hint">Use <kbd>←</kbd> <kbd>→</kbd> to browse images in this folder</span>}
            {isMd && mode === 'edit' && <span className="hint">Type <kbd>/</kbd> for blocks · {MOD}+click a link to open it</span>}
            <div className="grow" />
            <span>{doc.media === 'image' ? `Image · ${formatBytes(doc.size ?? 0)}` : doc.media === 'pdf' ? `PDF · ${formatBytes(doc.size ?? 0)}` : doc.imported ? `${IMPORT_LABEL[doc.imported]} · view only` : doc.plain ? 'Text file' : doc.txt ? 'Plain text' : 'Markdown'}</span>
          </footer>
        )}
      </main>

      {paletteOpen && <Palette items={paletteItems} onClose={() => setPaletteOpen(false)} />}
      {toast && <div className="toast">{toast}</div>}
      {nudge && DONATE_URL && <SupportNudge onClose={() => setNudge(false)} />}
    </div>
  )
}

// ================================================================== support nudge
// Asks once, after real use (3+ different days and 20+ saves), at most every 3 weeks.
interface Usage { days: string[]; saves: number; last: number; stop: boolean }
const USAGE_KEY = 'mdocs.usage'
const readUsage = (): Usage => {
  try { return { days: [], saves: 0, last: 0, stop: false, ...JSON.parse(localStorage.getItem(USAGE_KEY) ?? '{}') } }
  catch { return { days: [], saves: 0, last: 0, stop: false } }
}
const writeUsage = (u: Usage) => localStorage.setItem(USAGE_KEY, JSON.stringify(u))
function trackUsage(kind: 'save') {
  const u = readUsage()
  const today = new Date().toISOString().slice(0, 10)
  if (!u.days.includes(today)) u.days = [...u.days, today].slice(-30)
  if (kind === 'save') u.saves++
  writeUsage(u)
}
function shouldNudge() {
  const u = readUsage()
  return !u.stop && u.days.length >= 3 && u.saves >= 20 && Date.now() - u.last > 21 * 864e5
}
function markNudge(action: 'later' | 'never' | 'donated') {
  const u = readUsage()
  u.last = Date.now()
  if (action !== 'later') u.stop = true
  writeUsage(u)
}

function SupportNudge({ onClose }: { onClose: () => void }) {
  useEffect(() => { markNudge('later') }, []) // counts as shown even if ignored
  const close = (a: 'later' | 'never' | 'donated') => { markNudge(a); onClose() }
  return (
    <div className="nudge" role="dialog" aria-label="Support MDocs">
      <button className="nudge-x" title="Close" onClick={() => close('later')}><X size={15} /></button>
      <div className="nudge-icon"><Coffee size={20} /></div>
      <b>Enjoying MDocs?</b>
      <p>It's free, has no ads, and is built by one person. If it saves you time, a coffee keeps it going.</p>
      <div className="nudge-actions">
        <a className="btn primary" href={DONATE_URL} target="_blank" rel="noopener noreferrer" onClick={() => close('donated')}>
          <Coffee size={15} /> Buy me a coffee
        </a>
        <button className="btn" onClick={() => close('later')}>Maybe later</button>
      </div>
      <button className="nudge-never" onClick={() => close('never')}>Don't show this again</button>
    </div>
  )
}

// ================================================================== helpers & small components
function countWords(s: string) {
  return (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length
}

function resolveRelative(dir: string, rel: string) {
  if (rel.startsWith('/')) return rel.slice(1)
  const parts = dir ? dir.split('/') : []
  for (const seg of rel.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg && seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

function SaveBadge({ status }: { status: Status }) {
  const map = {
    saved: [<Check size={13} />, 'Saved'],
    saving: [<Loader2 size={13} className="spin" />, 'Saving…'],
    unsaved: [<span className="dot" />, 'Editing'],
    error: [<CircleAlert size={13} />, 'Not saved'],
  } as const
  const [icon, label] = map[status]
  return <span className={`save-badge ${status}`}>{icon}{label}</span>
}

function SettingsPanel({ settings, set, onClose }: { settings: Settings; set: (p: Partial<Settings>) => void; onClose: () => void }) {
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.settings-anchor')) onClose() }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [])
  return (
    <div className="settings">
      <div className="set-label">Theme</div>
      <div className="themes">
        {THEMES.map((t) => (
          <button key={t.id} className={`theme-swatch${settings.theme === t.id ? ' on' : ''}`} onClick={() => set({ theme: t.id })} title={t.name}>
            <span className="sw" style={{ background: t.bg, borderColor: t.fg }}>
              <span style={{ background: t.accent }} />
            </span>
            {t.name}
          </button>
        ))}
      </div>
      <div className="set-label">Font</div>
      <div className="segmented small">
        {(['sans', 'serif', 'mono'] as const).map((f) => (
          <button key={f} className={settings.font === f ? 'on' : ''} onClick={() => set({ font: f })}>{f[0].toUpperCase() + f.slice(1)}</button>
        ))}
      </div>
      <div className="set-label">Text size · {settings.size}px</div>
      <input type="range" min={13} max={22} value={settings.size} onChange={(e) => set({ size: Number(e.target.value) })} />
      <div className="set-label">Page width</div>
      <div className="segmented small">
        {(['normal', 'wide', 'full'] as const).map((w) => (
          <button key={w} className={settings.width === w ? 'on' : ''} onClick={() => set({ width: w })}>{w[0].toUpperCase() + w.slice(1)}</button>
        ))}
      </div>
      <label className="set-check"><input type="checkbox" checked={settings.toc} onChange={(e) => set({ toc: e.target.checked })} /> Show outline</label>
      <label className="set-check"><input type="checkbox" checked={settings.media} onChange={(e) => set({ media: e.target.checked })} /> Show photos & PDFs in sidebar</label>
    </div>
  )
}

function Welcome({ onOpen, onOpenFiles, recent, onOpenRecent, onForget, toast }: { onOpen: () => void; onOpenFiles: () => void; recent: DirHandle[]; onOpenRecent: (h: DirHandle) => void; onForget: (h: DirHandle) => void; toast: string | null }) {
  return (
    <main className="welcome">
      <div className="welcome-card">
        <div className="logo">M</div>
        <h1>MDocs</h1>
        <p className="tagline">A calm, Notion-style editor for the Markdown docs that live in your projects.</p>
        <div className="welcome-actions">
          <button className="btn primary big" onClick={onOpen}><FolderOpen size={18} /> Open a folder</button>
          <button className="btn big" onClick={onOpenFiles}><FileUp size={18} /> Open files</button>
        </div>
        <p className="perm"><ShieldCheck size={15} /> Your browser will ask for permission to view and edit what you open. Files stay on your device. Nothing is uploaded.</p>
        {recent.length > 0 && (
          <div className="recent">
            <div className="recent-title"><History size={14} /> Recent folders</div>
            {recent.map((r, i) => (
              <div key={i} className="recent-row">
                <button className="recent-open" onClick={() => onOpenRecent(r)}><Folder size={16} /> {r.name}</button>
                <button className="recent-x" title="Remove from recent" onClick={() => onForget(r)}><X size={14} /></button>
              </div>
            ))}
          </div>
        )}
        <div className="features">
          <div><FileText size={18} /><b>Real .md files</b><span>Edit README, docs/ and notes in place</span></div>
          <div><FolderTree size={18} /><b>Many folders</b><span>Open several projects side by side</span></div>
          <div><Sparkles size={18} /><b>Type “/”</b><span>Headings, tables, to-dos, code</span></div>
          <div><Wand2 size={18} /><b>Smart paste</b><span>Text, sheets and web pages become clean Markdown</span></div>
          <div><BookOpen size={18} /><b>Reading mode</b><span>Distraction-free with outline</span></div>
          <div><PaletteIcon size={18} /><b>Themes</b><span>Light, dark, sepia & more</span></div>
        </div>
        <section className="faq" aria-labelledby="faq-title">
          <h2 id="faq-title">Questions</h2>
          <details><summary>Is MDocs free?</summary><p>Yes. It's free and open source, with no account and no ads.</p></details>
          <details><summary>Are my files uploaded anywhere?</summary><p>No. MDocs reads and saves files directly on your computer, after your browser asks for permission. Nothing leaves your device.</p></details>
          <details><summary>Which browsers work?</summary><p>Chrome, Edge, Brave, Opera and other Chromium-based browsers on desktop.</p></details>
          <details><summary>What files can it open?</summary><p>Markdown and text files to edit; Word (.docx), HTML and CSV files to view and convert to Markdown; photos and PDFs to view.</p></details>
          <details><summary>Can I export to PDF?</summary><p>Yes. Open a doc and use the export button (or Ctrl+Shift+E), then choose “Save as PDF”.</p></details>
        </section>
        <p className="welcome-foot">
          Free and open source · <a href={REPO_URL} target="_blank" rel="noopener noreferrer">GitHub</a>
          {DONATE_URL && (
            <> · <a href={DONATE_URL} target="_blank" rel="noopener noreferrer" className="donate"><Heart size={13} /> Support MDocs</a></>
          )}
        </p>
      </div>
      {toast && <div className="toast">{toast}</div>}
    </main>
  )
}

function Empty({ locked, hasDocs, onNew, onStarter, onSearch }: { locked: boolean; hasDocs: boolean; onNew: () => void; onStarter: () => void; onSearch: () => void }) {
  return (
    <div className="empty">
      {locked && <p className="locked-note"><Lock size={14} /> Some folders need permission again. Click them in the sidebar to allow access.</p>}
      <h2>{hasDocs ? 'Pick a doc from the sidebar' : 'This folder has no docs yet'}</h2>
      <p>{hasDocs ? 'Or start something new.' : 'Start from scratch or scaffold a documentation structure for your project.'}</p>
      <div className="empty-actions">
        <button className="btn primary" onClick={onNew}><Plus size={16} /> New doc</button>
        {!hasDocs && <button className="btn" onClick={onStarter}><Sparkles size={16} /> Create starter docs</button>}
        {hasDocs && <button className="btn" onClick={onSearch}><Search size={16} /> Find a doc</button>}
      </div>
      <div className="shortcuts">
        <div className="sc-title"><Keyboard size={15} /> Shortcuts</div>
        {[
          [`${MOD} K`, 'Search docs & commands'],
          ['/', 'Insert block (in editor)'],
          [`${MOD} E`, 'Reading mode'],
          [`${MOD} /`, 'Raw markdown'],
          [`${MOD} S`, 'Save now (autosaves anyway)'],
          ['Alt N', 'New doc'],
          [`${MOD} \\`, 'Toggle sidebar'],
          ['# ␣  - ␣  [] ␣  > ␣  ```', 'Markdown shortcuts while typing'],
        ].map(([k, v]) => (
          <div key={k} className="sc-row"><kbd>{k}</kbd><span>{v}</span></div>
        ))}
      </div>
    </div>
  )
}

function Unsupported() {
  return (
    <main className="welcome">
      <div className="welcome-card">
        <div className="logo">M</div>
        <h1>Browser not supported</h1>
        <p className="tagline">
          MDocs edits files directly on your device using the File System Access API, which is available in
          <b> Chrome, Edge, Brave, Opera</b> and other Chromium browsers on desktop.
        </p>
        <p className="perm">Please open this page in one of those browsers.</p>
      </div>
    </main>
  )
}
