import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Search, Zap } from 'lucide-react'

export interface PaletteItem { id: string; label: string; sub?: string; kind: 'file' | 'command'; run: () => void }

function score(text: string, q: string) {
  if (!q) return 1
  text = text.toLowerCase()
  const idx = text.indexOf(q)
  if (idx >= 0) return 100 - idx
  let ti = 0, s = 0
  for (const ch of q) {
    const f = text.indexOf(ch, ti)
    if (f < 0) return 0
    s += f === ti ? 2 : 1
    ti = f + 1
  }
  return s
}

export default function Palette({ items, onClose }: { items: PaletteItem[]; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const list = useRef<HTMLDivElement>(null)

  const results = useMemo(() => {
    const query = q.trim().toLowerCase()
    return items
      .map((it) => ({ it, s: score(`${it.label} ${it.sub ?? ''}`, query) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 50)
      .map((r) => r.it)
  }, [q, items])

  useEffect(() => setI(0), [q])
  useEffect(() => { list.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' }) }, [i])

  const pick = (it?: PaletteItem) => { if (!it) return; onClose(); it.run() }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={16} />
          <input
            autoFocus
            placeholder="Search docs or type a command…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((i + 1) % Math.max(1, results.length)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setI((i - 1 + results.length) % Math.max(1, results.length)) }
              if (e.key === 'Enter') pick(results[i])
              if (e.key === 'Escape') onClose()
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" ref={list}>
          {results.map((it, idx) => (
            <button key={it.id} className={idx === i ? 'active' : ''} onMouseEnter={() => setI(idx)} onClick={() => pick(it)}>
              {it.kind === 'file' ? <FileText size={15} /> : <Zap size={15} />}
              <span className="pl-label">{it.label}</span>
              {it.sub && <span className="pl-sub">{it.sub}</span>}
            </button>
          ))}
          {results.length === 0 && <div className="palette-empty">Nothing found</div>}
        </div>
      </div>
    </div>
  )
}
