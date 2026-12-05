// Export the current doc to PDF via the browser's print dialog ("Save as PDF").
// Prints a clean copy of the rendered document in a hidden iframe, always in a
// light, print-friendly style, independent of the app's theme and layout.

const PRINT_CSS = `
  @page { margin: 18mm 16mm 20mm; }
  html, body { background: #fff !important; margin: 0; }
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-root { --doc-size: 15px; max-width: none; padding: 0; }
  .prose { caret-color: transparent; }
  .prose h1, .prose h2, .prose h3, .prose h4 { break-after: avoid; page-break-after: avoid; }
  .prose pre, .prose blockquote, .prose img, .prose tr { break-inside: avoid; page-break-inside: avoid; }
  .prose pre { white-space: pre-wrap; word-break: break-word; }
  .prose .tableWrapper { overflow: visible; }
  .prose a { color: #2949c8; }
  .column-resize-handle, .ProseMirror-gapcursor, .selectedCell::after { display: none !important; }
  .prose .is-empty::before { content: none !important; }
`

function waitFor(el: HTMLLinkElement | HTMLImageElement) {
  return new Promise<void>((res) => {
    if (el instanceof HTMLImageElement && el.complete) return res()
    el.addEventListener('load', () => res(), { once: true })
    el.addEventListener('error', () => res(), { once: true })
    setTimeout(res, 4000)
  })
}

/** Build the print document. Exported for tests. */
export async function buildPrintFrame(source: HTMLElement, title: string, fontClass: string) {
  const frame = document.createElement('iframe')
  frame.className = 'print-frame'
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!
  doc.open()
  doc.write('<!doctype html><html data-theme="light"><head><meta charset="utf-8"></head><body></body></html>')
  doc.close()
  doc.title = title

  // Reuse the app's own styles (typography, tables, code highlighting)
  const waits: Promise<void>[] = []
  for (const node of document.querySelectorAll('style, link[rel="stylesheet"]')) {
    if (node instanceof HTMLLinkElement) {
      const link = doc.createElement('link')
      link.rel = 'stylesheet'
      link.href = node.href // absolute URL
      doc.head.appendChild(link)
      waits.push(waitFor(link))
    } else {
      doc.head.appendChild(doc.importNode(node, true))
    }
  }
  const extra = doc.createElement('style')
  extra.textContent = PRINT_CSS
  doc.head.appendChild(extra)

  // Clean copy of the rendered document
  const wrapper = doc.createElement('div')
  wrapper.className = `${fontClass} print-root`
  const content = source.cloneNode(true) as HTMLElement
  content.removeAttribute('contenteditable')
  content.removeAttribute('tabindex')
  content.classList.remove('ProseMirror-focused')
  content.querySelectorAll('[contenteditable]').forEach((e) => e.removeAttribute('contenteditable'))
  content.querySelectorAll('.column-resize-handle').forEach((e) => e.remove())
  // keep task-list checkbox state (cloneNode copies attributes, not the live `checked` property)
  const srcBoxes = source.querySelectorAll('input[type="checkbox"]')
  content.querySelectorAll('input[type="checkbox"]').forEach((b, i) => {
    if ((srcBoxes[i] as HTMLInputElement)?.checked) b.setAttribute('checked', '')
  })
  wrapper.appendChild(doc.importNode(content, true))
  doc.body.appendChild(wrapper)

  doc.querySelectorAll('img').forEach((img) => waits.push(waitFor(img)))
  await Promise.all(waits)
  return frame
}

export async function exportToPdf(source: HTMLElement, title: string, fontClass: string) {
  const frame = await buildPrintFrame(source, title, fontClass)
  const win = frame.contentWindow!
  // The PDF file name comes from the document title
  const prevTitle = document.title
  document.title = title
  const cleanup = () => {
    document.title = prevTitle
    frame.remove()
  }
  win.addEventListener('afterprint', () => setTimeout(cleanup, 100), { once: true })
  win.focus()
  win.print()
  setTimeout(() => { if (frame.isConnected) cleanup() }, 60_000) // safety net
}
