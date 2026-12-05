// File System Access API helpers (Chrome / Edge / Opera / Brave).
// Gives the app real read/write access to a folder on the user's device,
// after the browser asks the user for permission.

export type DirHandle = FileSystemDirectoryHandle
export type FileHandle = FileSystemFileHandle

export interface DocNode {
  kind: 'file' | 'dir'
  name: string
  path: string // "<workspaceId>/docs/api/auth.md"; the first segment identifies the open folder
  handle: FileHandle | DirHandle
  children?: DocNode[]
  root?: boolean // a top-level workspace folder
  loose?: boolean // individually opened file (or the "Open files" group), not part of a folder
  locked?: boolean // workspace folder whose permission must be re-granted
}

export const DOC_EXT = /\.(md|markdown|mdx|txt)$/i
export const isTxt = (name: string) => /\.txt$/i.test(name)

// View-only files: photos and PDFs
export const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i
export const PDF_EXT = /\.pdf$/i
export type MediaKind = 'image' | 'pdf'
export const mediaKind = (name: string): MediaKind | null =>
  IMAGE_EXT.test(name) ? 'image' : PDF_EXT.test(name) ? 'pdf' : null

// Other documents: shown read-only and convertible to Markdown
export const importKind = (name: string): 'docx' | 'html' | 'csv' | null =>
  /\.docx$/i.test(name) ? 'docx' : /\.html?$/i.test(name) ? 'html' : /\.(csv|tsv)$/i.test(name) ? 'csv' : null

// Text & code files: opened in the plain-text editor (only via "Open files")
const PLAIN_EXT = /\.(json|jsonc|ya?ml|toml|xml|ini|cfg|conf|env|log|rst|adoc|tex|properties|gitignore|editorconfig|js|mjs|cjs|jsx|ts|tsx|py|rb|php|java|kt|go|rs|c|h|cpp|hpp|cs|swift|sh|bash|zsh|ps1|bat|cmd|sql|css|scss|less|vue|svelte|graphql|proto|dockerfile|makefile)$/i
export const isPlainText = (name: string) => PLAIN_EXT.test(name) || /^(dockerfile|makefile|license|readme)$/i.test(name)

/** Can MDocs open this file at all? */
export const canOpen = (name: string) => DOC_EXT.test(name) || !!mediaKind(name) || !!importKind(name) || isPlainText(name)

const IGNORE = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'build', '.next', '.nuxt', '.cache',
  'target', 'vendor', '__pycache__', '.venv', 'venv', '.idea', '.vscode', 'coverage',
  'out', '.turbo', '.gradle', 'bin', 'obj', '.DS_Store',
])

export const fsSupported = () => typeof (window as any).showDirectoryPicker === 'function'

export async function pickDirectory(): Promise<DirHandle> {
  return (window as any).showDirectoryPicker({ id: 'mdocs', mode: 'readwrite' })
}

/** Individually opened files live under this pseudo-folder in the tree. */
export const LOOSE = '~files'

/** Pick one or more files from the device. */
export async function pickFiles(): Promise<FileHandle[]> {
  // No type filter: every file is visible; unsupported ones are reported after picking.
  return (window as any).showOpenFilePicker({ id: 'mdocs-files', multiple: true })
}

/** Ask where to save a new file (used to convert an individually opened .txt). */
export async function pickSaveFile(suggestedName: string): Promise<FileHandle> {
  return (window as any).showSaveFilePicker({
    id: 'mdocs-files',
    suggestedName,
    types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }],
  })
}

/** Returns true when we have (or were just granted) read/write permission. */
export async function ensurePermission(h: FileSystemHandle, request: boolean, mode: 'read' | 'readwrite' = 'readwrite'): Promise<boolean> {
  const opts = { mode }
  const anyH = h as any
  if ((await anyH.queryPermission(opts)) === 'granted') return true
  if (!request) return false
  return (await anyH.requestPermission(opts)) === 'granted'
}

/** Recursively scan a folder. Keeps doc files and folders that contain docs (or are empty). */
export async function scan(dir: DirHandle, base = '', opts = { media: true }): Promise<DocNode[]> {
  const out: DocNode[] = []
  for await (const entry of (dir as any).values() as AsyncIterable<FileSystemHandle>) {
    const path = base ? `${base}/${entry.name}` : entry.name
    if (entry.kind === 'directory') {
      if (IGNORE.has(entry.name) || entry.name.startsWith('.')) continue
      const children = await scan(entry as DirHandle, path, opts)
      const empty = await isEmptyDir(entry as DirHandle)
      if (children.length || empty) out.push({ kind: 'dir', name: entry.name, path, handle: entry as DirHandle, children })
    } else if (DOC_EXT.test(entry.name) || importKind(entry.name) || (opts.media && mediaKind(entry.name))) {
      out.push({ kind: 'file', name: entry.name, path, handle: entry as FileHandle })
    }
  }
  return out.sort((a, b) =>
    a.kind !== b.kind ? (a.kind === 'dir' ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true }),
  )
}

async function isEmptyDir(dir: DirHandle) {
  for await (const _ of (dir as any).keys()) return false
  return true
}

export function flatten(nodes: DocNode[], acc: DocNode[] = []): DocNode[] {
  for (const n of nodes) {
    acc.push(n)
    if (n.children) flatten(n.children, acc)
  }
  return acc
}

export async function readFile(h: FileHandle) {
  const f = await h.getFile()
  return { text: await f.text(), lastModified: f.lastModified }
}

export async function writeFile(h: FileHandle, text: string) {
  const w = await (h as any).createWritable()
  await w.write(text)
  await w.close()
  return (await h.getFile()).lastModified
}

export async function getDir(root: DirHandle, path: string, create = false): Promise<DirHandle> {
  let d = root
  for (const part of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create })
  return d
}

export const parentPath = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
export const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1)
export const joinPath = (a: string, b: string) => (a ? `${a}/${b}` : b)

export async function exists(dir: DirHandle, name: string) {
  try { await dir.getFileHandle(name); return true } catch {}
  try { await dir.getDirectoryHandle(name); return true } catch {}
  return false
}

export async function createFile(root: DirHandle, dirPath: string, name: string, content = '') {
  const dir = await getDir(root, dirPath)
  if (await exists(dir, name)) throw new Error(`"${name}" already exists`)
  const fh = await dir.getFileHandle(name, { create: true })
  await writeFile(fh, content)
  return fh
}

export async function createDir(root: DirHandle, dirPath: string, name: string) {
  const dir = await getDir(root, dirPath)
  if (await exists(dir, name)) throw new Error(`"${name}" already exists`)
  return dir.getDirectoryHandle(name, { create: true })
}

export async function removeEntry(root: DirHandle, path: string) {
  const dir = await getDir(root, parentPath(path))
  await dir.removeEntry(baseName(path), { recursive: true })
}

async function copyDir(src: DirHandle, dst: DirHandle) {
  for await (const e of (src as any).values() as AsyncIterable<FileSystemHandle>) {
    if (e.kind === 'file') {
      const f = await (e as FileHandle).getFile()
      const nf = await dst.getFileHandle(e.name, { create: true })
      const w = await (nf as any).createWritable()
      await w.write(f)
      await w.close()
    } else {
      await copyDir(e as DirHandle, await dst.getDirectoryHandle(e.name, { create: true }))
    }
  }
}

/** Rename or move a file/folder, also between two different open folders. */
export async function moveEntry(srcRoot: DirHandle, srcRel: string, node: DocNode, dstDir: DirHandle, newName: string) {
  if (await exists(dstDir, newName)) throw new Error(`"${newName}" already exists`)
  const h = node.handle as any
  if (typeof h.move === 'function') {
    try {
      await h.move(dstDir, newName)
      return
    } catch { /* fall back to copy + delete */ }
  }
  if (node.kind === 'file') {
    const f = await (node.handle as FileHandle).getFile()
    const nf = await dstDir.getFileHandle(newName, { create: true })
    const w = await (nf as any).createWritable()
    await w.write(f)
    await w.close()
  } else {
    await copyDir(node.handle as DirHandle, await dstDir.getDirectoryHandle(newName, { create: true }))
  }
  await removeEntry(srcRoot, srcRel)
}

// ---- remember open folders (handles can be stored in IndexedDB) ----
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('mdocs', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
export async function idbSet(key: string, val: unknown) {
  const db = await idb()
  await new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite')
    tx.objectStore('kv').put(val, key)
    tx.oncomplete = res
    tx.onerror = () => rej(tx.error)
  })
}
export async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await idb()
  return new Promise((res, rej) => {
    const r = db.transaction('kv').objectStore('kv').get(key)
    r.onsuccess = () => res(r.result as T)
    r.onerror = () => rej(r.error)
  })
}
