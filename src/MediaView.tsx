import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, Maximize2, Scan, Eye } from 'lucide-react'
import type { DocNode, MediaKind } from './fs'

interface Props {
  name: string
  kind: MediaKind
  url: string
  size: number
  siblings: DocNode[] // images in the same folder, for ← / → browsing
  currentPath: string
  onOpen: (n: DocNode) => void
}

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`

/** Read-only viewer for photos and PDFs found in the folder. */
export default function MediaView({ name, kind, url, size, siblings, currentPath, onOpen }: Props) {
  const [fit, setFit] = useState(true)
  const [dims, setDims] = useState<[number, number] | null>(null)
  const idx = siblings.findIndex((s) => s.path === currentPath)
  const go = (d: number) => {
    if (siblings.length < 2) return
    onOpen(siblings[(idx + d + siblings.length) % siblings.length])
  }

  useEffect(() => { setDims(null); setFit(true) }, [url])

  useEffect(() => {
    if (kind !== 'image') return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable="true"]') || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1) }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="media">
      <div className="media-bar">
        <span className="media-badge"><Eye size={13} /> View only</span>
        <span className="media-info">
          {kind === 'pdf' ? 'PDF' : name.split('.').pop()?.toUpperCase()} · {formatBytes(size)}
          {dims && ` · ${dims[0]} × ${dims[1]}`}
        </span>
        <div className="grow" />
        {kind === 'image' && siblings.length > 1 && (
          <div className="media-nav">
            <button className="icon-btn" title="Previous image (←)" onClick={() => go(-1)}><ChevronLeft size={17} /></button>
            <span>{idx + 1} / {siblings.length}</span>
            <button className="icon-btn" title="Next image (→)" onClick={() => go(1)}><ChevronRight size={17} /></button>
          </div>
        )}
        {kind === 'image' && (
          <button className="btn small" onClick={() => setFit(!fit)} title={fit ? 'Show at actual size' : 'Fit to screen'}>
            {fit ? <><Scan size={14} /> 100%</> : <><Maximize2 size={14} /> Fit</>}
          </button>
        )}
        <a className="btn small" href={url} target="_blank" rel="noopener noreferrer" title="Open in a new tab">
          <ExternalLink size={14} /> New tab
        </a>
      </div>

      {kind === 'image' ? (
        <div className={`media-stage${fit ? ' fit' : ''}`} onDoubleClick={() => setFit(!fit)}>
          <img
            key={url}
            src={url}
            alt={name}
            className="checker"
            onLoad={(e) => setDims([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])}
            onClick={() => setFit(!fit)}
            style={{ cursor: fit ? 'zoom-in' : 'zoom-out' }}
          />
        </div>
      ) : (
        <iframe key={url} className="pdf-frame" src={url} title={name} />
      )}
    </div>
  )
}
