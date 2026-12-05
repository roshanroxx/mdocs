// Text <-> Markdown helpers.

/** Split YAML front matter so the rich editor never mangles it. */
export function splitFrontMatter(md: string): { fm: string; body: string } {
  const m = md.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  return m ? { fm: m[0].replace(/\r?\n?$/, '\n'), body: md.slice(m[0].length) } : { fm: '', body: md }
}

const escCell = (s: string) => s.trim().replace(/\|/g, '\\|')

/** Turn rows of cells into a GFM table. First row = header. */
export function rowsToTable(rows: string[][]): string {
  const cols = Math.max(...rows.map((r) => r.length))
  const pad = (r: string[]) => [...r, ...Array(cols - r.length).fill('')]
  const line = (r: string[]) => `| ${pad(r).map(escCell).join(' | ')} |`
  return [line(rows[0]), `| ${Array(cols).fill('---').join(' | ')} |`, ...rows.slice(1).map(line)].join('\n')
}

/** Text copied from Excel / Google Sheets / CSV-ish tab-separated text. */
export function looksLikeTSV(text: string) {
  const lines = text.trim().split(/\r?\n/)
  if (lines.length < 2) return false
  const counts = lines.map((l) => l.split('\t').length)
  return counts[0] > 1 && counts.every((c) => c === counts[0])
}
export const tsvToTable = (text: string) =>
  rowsToTable(text.trim().split(/\r?\n/).map((l) => l.split('\t')))

/** Does pasted plain text already look like markdown? */
export function looksLikeMarkdown(text: string) {
  return /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s|```|\|.*\|)|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/.test(text)
}

/**
 * Smart plain-text -> Markdown conversion.
 * - Short standalone title-ish lines become headings
 * - Bullets like •, ◦, ▪, *, - and "1)" become proper lists
 * - Tab-separated blocks become tables
 * - "Key: value" lines and paragraphs are kept intact
 */
export function txtToMarkdown(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let firstHeading = true
  let i = 0

  const isBlank = (l?: string) => l === undefined || l.trim() === ''

  while (i < lines.length) {
    const line = lines[i]
    const t = line.trim()

    // Tab-separated block -> table
    if (t.includes('\t')) {
      const block: string[] = []
      while (i < lines.length && lines[i].includes('\t')) block.push(lines[i++])
      if (block.length >= 2 && looksLikeTSV(block.join('\n'))) {
        out.push(tsvToTable(block.join('\n')), '')
      } else out.push(...block)
      continue
    }

    // Underlined headings (===== / -----)
    if (t && /^(=+|-{3,})$/.test((lines[i + 1] ?? '').trim()) && !/^[-=]+$/.test(t)) {
      const level = lines[i + 1].trim().startsWith('=') ? '#' : '##'
      out.push(`${level} ${t}`, '')
      firstHeading = false
      i += 2
      continue
    }

    // Bullets / numbered lists
    const bullet = line.match(/^(\s*)[•◦▪▸►‣*·-]\s+(.*)$/)
    if (bullet) {
      out.push(`${bullet[1]}- ${bullet[2]}`)
      i++
      continue
    }
    const num = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/)
    if (num) {
      out.push(`${num[1]}${num[2]}. ${num[3]}`)
      i++
      continue
    }

    // Heading heuristic: short line, surrounded by blank lines, no ending punctuation
    const allCaps = t === t.toUpperCase() && /[A-Z]/.test(t)
    const titleish =
      t.length > 0 && t.length <= 60 &&
      !/[.,;!?:]$/.test(t) &&
      /^[A-Z0-9]/.test(t) &&
      t.split(/\s+/).length <= 8 &&
      isBlank(lines[i - 1]) &&
      (isBlank(lines[i + 1]) || allCaps ||
        (t.length <= 40 && /[.!?:]$/.test(lines[i + 1].trim()) && lines[i + 1].trim().length > t.length + 10))
    if (titleish && !looksLikeMarkdown(t)) {
      const level = firstHeading ? '#' : allCaps ? '##' : '###'
      const label = allCaps ? titleCase(t) : t
      out.push(`${level} ${label}`)
      if (!isBlank(lines[i + 1])) out.push('')
      firstHeading = false
      i++
      continue
    }

    // Keep line breaks inside paragraphs as hard breaks (plain text authors mean them)
    if (t && !isBlank(lines[i + 1]) && !/^(\s*)([•◦▪*·-]|\d+[.)])\s/.test(lines[i + 1] ?? '') && !(lines[i + 1] ?? '').includes('\t')) {
      out.push(line.replace(/\s+$/, '') + '  ')
    } else out.push(line)
    i++
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

const titleCase = (s: string) =>
  s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase())

export function slugify(s: string) {
  return s.toLowerCase().trim().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-')
}
