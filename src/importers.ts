// Read other document formats and turn them into Markdown.
//   .docx      Word (via mammoth)       -> HTML -> Markdown
//   .html/.htm Web pages                -> Markdown
//   .csv/.tsv  Spreadsheet text exports -> Markdown table
import TurndownService from 'turndown'
// @ts-expect-error: no type definitions published for this plugin
import { gfm } from 'turndown-plugin-gfm'
import { rowsToTable } from './convert'

export type ImportKind = 'docx' | 'html' | 'csv'

export const IMPORT_LABEL: Record<ImportKind, string> = {
  docx: 'Word document',
  html: 'Web page',
  csv: 'Spreadsheet (CSV)',
}

function turndown() {
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    hr: '---',
  })
  td.use(gfm)
  // Standard "- item" / "1. item" (Turndown's default pads markers to 4 columns)
  td.addRule('listItem', {
    filter: 'li',
    replacement(content, node, options) {
      const parent = node.parentNode as HTMLElement
      let prefix = `${options.bulletListMarker} `
      if (parent.nodeName === 'OL') {
        const start = Number(parent.getAttribute('start') || 1)
        prefix = `${start + Array.prototype.indexOf.call(parent.children, node)}. `
      }
      const body = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n' + ' '.repeat(prefix.length))
      return prefix + body + (node.nextSibling && !/\n$/.test(body) ? '\n' : '')
    },
  })
  td.remove(['script', 'style', 'noscript', 'iframe', 'object', 'embed', 'form', 'button', 'input', 'select', 'textarea'] as any)
  return td
}

/** Markdown tables need a header row: promote the first row of header-less tables. */
function prepareHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const table of doc.querySelectorAll('table')) {
    if (table.querySelector('th')) continue
    const first = table.querySelector('tr')
    if (!first) continue
    for (const td of [...first.querySelectorAll('td')]) {
      const th = doc.createElement('th')
      th.innerHTML = td.textContent?.trim() ?? ''
      td.replaceWith(th)
    }
  }
  // Table cells can't contain block elements in Markdown, so flatten paragraphs inside cells
  for (const cell of doc.querySelectorAll('td, th')) {
    const ps = cell.querySelectorAll('p')
    if (ps.length) cell.innerHTML = [...ps].map((p) => p.innerHTML).join('<br>')
  }
  // Drop empty paragraphs Word likes to produce
  for (const p of doc.querySelectorAll('p')) if (!p.textContent?.trim() && !p.querySelector('img')) p.remove()
  return doc.body.innerHTML
}

const tidy = (md: string) => md.replace(/\n{3,}/g, '\n\n').trim() + '\n'

export async function docxToMarkdown(file: Blob): Promise<string> {
  const m: any = await import('mammoth') // loaded only when a Word file is opened
  const mammoth = m.default ?? m
  const { value } = await mammoth.convertToHtml(
    { arrayBuffer: await file.arrayBuffer() },
    { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"] },
  )
  return tidy(turndown().turndown(prepareHtml(value)))
}

export async function htmlToMarkdown(html: string): Promise<string> {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const main = doc.querySelector('main, article') ?? doc.body
  return tidy(turndown().turndown(prepareHtml(main.innerHTML)))
}

/** Minimal CSV parser: quoted fields, escaped quotes, commas/newlines inside quotes. */
export function parseCsv(text: string, sep = ','): string[][] {
  const rows: string[][] = []
  let row: string[] = [], field = '', inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') inQuotes = false
      else field += c
    } else if (c === '"') inQuotes = true
    else if (c === sep) { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows.filter((r) => r.some((f) => f.trim()))
}

export function csvToMarkdown(text: string, name: string): string {
  const sep = /\.tsv$/i.test(name) ? '\t' : ','
  const rows = parseCsv(text.replace(/^﻿/, ''), sep).map((r) => r.map((f) => f.replace(/\r?\n/g, ' ')))
  if (!rows.length) return ''
  return rowsToTable(rows) + '\n'
}

export async function importToMarkdown(file: File, kind: ImportKind): Promise<string> {
  if (kind === 'docx') return docxToMarkdown(file)
  if (kind === 'html') return htmlToMarkdown(await file.text())
  return csvToMarkdown(await file.text(), file.name)
}

/** Move data: images (e.g. from Word) out of the Markdown into separate files. */
export function extractDataImages(md: string, baseName: string) {
  const images: { name: string; blob: Blob }[] = []
  const out = md.replace(/!\[([^\]]*)\]\((data:image\/([\w+.-]+);base64,([A-Za-z0-9+/=]+))\)/g, (_m, alt, _uri, type, b64) => {
    const ext = type.replace('jpeg', 'jpg').replace('svg+xml', 'svg')
    const name = `${baseName}-${images.length + 1}.${ext}`
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    images.push({ name, blob: new Blob([bytes], { type: `image/${type}` }) })
    return `![${alt}](assets/${name})`
  })
  return { md: out, images }
}
