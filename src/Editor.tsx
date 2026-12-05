import { useEffect, useMemo, useRef, useState } from 'react'
import { useEditor, EditorContent, Extension, type Editor as TEditor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import Placeholder from '@tiptap/extension-placeholder'
import Image from '@tiptap/extension-image'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { createLowlight, common } from 'lowlight'
import { Markdown } from 'tiptap-markdown'
import {
  Bold, Italic, Strikethrough, Code, Link2, Heading1, Heading2, Heading3, Quote, Underline,
  List, ListOrdered, ListTodo, SquareCode, Table2, Minus, Undo2, Redo2, Type, Trash2,
  ArrowUpToLine, ArrowDownToLine, ArrowLeftToLine, ArrowRightToLine, Rows3, Columns3, Image as ImageIcon,
  FileText, BookOpen, Scale, ScrollText, Users, Check, X, TableProperties,
} from 'lucide-react'
import { looksLikeMarkdown, looksLikeTSV, slugify, tsvToTable, txtToMarkdown } from './convert'
import { TEMPLATES } from './templates'

const lowlight = createLowlight(common)

/** Wired up by App: resolve relative image paths from disk, and save pasted images to disk. */
export const imageIO = {
  resolve: async (src: string): Promise<string> => src,
  save: async (_file: File): Promise<string | null> => null,
}

const LocalImage = Image.extend({
  addNodeView() {
    return ({ node }) => {
      const img = document.createElement('img')
      img.alt = node.attrs.alt ?? ''
      if (node.attrs.title) img.title = node.attrs.title
      imageIO.resolve(node.attrs.src ?? '').then((u) => (img.src = u))
      return { dom: img }
    }
  },
})

/** Only linkify text that has http(s):// or www. ("guide.md" is also a valid .md (Moldova) domain.) */
const StrictLinkify = Extension.create({
  name: 'strictLinkify',
  addStorage() {
    return { markdown: { parse: { setup: (md: any) => md.linkify.set({ fuzzyLink: false }) } } }
  },
})

async function insertImages(e: TEditor, files: File[], pos?: number) {
  for (const f of files) {
    const src = await imageIO.save(f)
    if (!src) continue
    const content = { type: 'image', attrs: { src, alt: f.name.replace(/\.[^.]+$/, '') } }
    pos != null ? e.chain().focus().insertContentAt(pos, content).run() : e.chain().focus().insertContent(content).run()
  }
}

function pickImage(e: TEditor) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = () => input.files && insertImages(e, [...input.files])
  input.click()
}

export interface Heading { level: number; text: string; pos: number; id: string }

export const getMarkdown = (e: TEditor) => (e.storage as any).markdown.getMarkdown() as string

interface Props {
  markdown: string
  readOnly: boolean
  onChange: (md: string) => void
  onLinkClick: (href: string) => void
  onHeadings: (h: Heading[]) => void
  onReady: (e: TEditor | null) => void
}

// ------------------------------------------------------------------ slash commands
interface SlashItem { title: string; hint: string; icon: any; keywords: string; run: (e: TEditor) => void }

const SLASH_ITEMS: SlashItem[] = [
  { title: 'Text', hint: 'Plain paragraph', icon: Type, keywords: 'paragraph p text', run: (e) => e.chain().focus().setParagraph().run() },
  { title: 'Heading 1', hint: 'Big section title', icon: Heading1, keywords: 'h1 title', run: (e) => e.chain().focus().setHeading({ level: 1 }).run() },
  { title: 'Heading 2', hint: 'Medium section title', icon: Heading2, keywords: 'h2 subtitle', run: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
  { title: 'Heading 3', hint: 'Small section title', icon: Heading3, keywords: 'h3', run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
  { title: 'Bulleted list', hint: 'Simple bullet list', icon: List, keywords: 'ul bullet unordered', run: (e) => e.chain().focus().toggleBulletList().run() },
  { title: 'Numbered list', hint: 'List with numbers', icon: ListOrdered, keywords: 'ol ordered number', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { title: 'To-do list', hint: 'Track tasks with checkboxes', icon: ListTodo, keywords: 'todo task checkbox check', run: (e) => e.chain().focus().toggleTaskList().run() },
  { title: 'Table', hint: '3 × 3 table with header', icon: Table2, keywords: 'table grid', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { title: 'Quote', hint: 'Callout / quotation', icon: Quote, keywords: 'blockquote callout note', run: (e) => e.chain().focus().toggleBlockquote().run() },
  { title: 'Code block', hint: 'Syntax highlighted code', icon: SquareCode, keywords: 'code pre snippet', run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { title: 'Divider', hint: 'Horizontal line', icon: Minus, keywords: 'hr divider line separator', run: (e) => e.chain().focus().setHorizontalRule().run() },
  { title: 'Image', hint: 'Tip: paste or drop a screenshot', icon: ImageIcon, keywords: 'image picture img screenshot', run: (e) => pickImage(e) },
  { title: 'README template', hint: 'Project overview skeleton', icon: BookOpen, keywords: 'template readme project', run: (e) => e.chain().focus().insertContent(TEMPLATES.readme).run() },
  { title: 'API endpoint template', hint: 'Request / response / errors', icon: FileText, keywords: 'template api endpoint rest', run: (e) => e.chain().focus().insertContent(TEMPLATES.api).run() },
  { title: 'Decision record (ADR)', hint: 'Context, decision, consequences', icon: Scale, keywords: 'template adr decision architecture', run: (e) => e.chain().focus().insertContent(TEMPLATES.adr).run() },
  { title: 'Changelog entry', hint: 'Added / changed / fixed', icon: ScrollText, keywords: 'template changelog release', run: (e) => e.chain().focus().insertContent(TEMPLATES.changelog).run() },
  { title: 'Meeting notes', hint: 'Attendees, agenda, actions', icon: Users, keywords: 'template meeting notes', run: (e) => e.chain().focus().insertContent(TEMPLATES.meeting).run() },
]

// A fixed deps list makes useEditor create the editor once and never call setOptions()
// on re-render (which would reset it while typing). The parent remounts us per file via `key`.
const EDITOR_DEPS = ['once']

interface SlashState { from: number; to: number; query: string; x: number; y: number }

export default function Editor({ markdown, readOnly, onChange, onLinkClick, onHeadings, onReady }: Props) {
  const [slash, setSlash] = useState<SlashState | null>(null)
  const [slashIndex, setSlashIndex] = useState(0)
  const slashRef = useRef<{ state: SlashState | null; items: SlashItem[]; index: number }>({ state: null, items: [], index: 0 })
  const dismissedAt = useRef<number | null>(null)
  const cb = useRef({ onChange, onLinkClick, onHeadings })
  cb.current = { onChange, onLinkClick, onHeadings }
  const readOnlyRef = useRef(readOnly)
  readOnlyRef.current = readOnly

  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          // Only real web addresses, not file names like "guide.md" (.md is also a country domain).
          shouldAutoLink: (url) => /^(https?:\/\/|www\.)/i.test(url),
        },
      }),
      CodeBlockLowlight.configure({ lowlight, defaultLanguage: null }),
      TableKit.configure({ table: { resizable: true } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      LocalImage.configure({ allowBase64: true }), // images embedded in Word files arrive as data: URLs
      StrictLinkify,
      Placeholder.configure({
        placeholder: ({ node }) =>
          node.type.name === 'heading' ? `Heading ${node.attrs.level}` : "Write, paste anything, or type '/' for commands…",
      }),
      Markdown.configure({
        html: true,
        tightLists: true,
        linkify: true, // bare URLs become links, but see StrictLinkify (no "README.md" links)
        breaks: false,
        transformPastedText: true,
        transformCopiedText: true,
      }),
    ],
    content: markdown,
    editorProps: {
      attributes: { class: 'prose', spellcheck: 'true' },
      handleKeyDown: (_view, event) => {
        const s = slashRef.current
        if (!s.state || !s.items.length) return false
        if (event.key === 'ArrowDown') { setSlashIndex((s.index + 1) % s.items.length); return true }
        if (event.key === 'ArrowUp') { setSlashIndex((s.index - 1 + s.items.length) % s.items.length); return true }
        if (event.key === 'Enter' || event.key === 'Tab') { runSlash(s.items[s.index]); return true }
        if (event.key === 'Escape') { dismissedAt.current = s.state.from; setSlash(null); return true }
        return false
      },
      handlePaste: (_view, event) => {
        const ed = editorRef.current
        if (!ed || ed.isActive('codeBlock')) return false
        const imgs = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
        if (imgs.length) { insertImages(ed, imgs); return true }
        const html = event.clipboardData?.getData('text/html')
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (html || !text) return false // rich HTML (web pages, Docs, Word, Sheets) is handled natively
        if (looksLikeTSV(text)) {
          ed.commands.insertContent(tsvToTable(text))
          return true
        }
        // Plain text that isn't markdown: smart-convert bullets, titles, tab tables…
        if (text.includes('\n') && !looksLikeMarkdown(text)) {
          ed.commands.insertContent(txtToMarkdown(text))
          return true
        }
        return false // let tiptap-markdown parse markdown text
      },
      handleDrop: (view, event) => {
        const ed = editorRef.current
        const imgs = [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith('image/'))
        if (!ed || !imgs.length) return false
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        insertImages(ed, imgs, pos)
        return true
      },
      handleDOMEvents: {
        click: (_view, event) => {
          const a = (event.target as HTMLElement).closest('a')
          if (!a) return false
          if (readOnlyRef.current || event.ctrlKey || event.metaKey) {
            event.preventDefault()
            cb.current.onLinkClick(a.getAttribute('href') ?? '')
            return true
          }
          return false
        },
      },
    },
    onUpdate: ({ editor }) => {
      cb.current.onChange(getMarkdown(editor))
      emitHeadings(editor)
    },
    onCreate: ({ editor }) => emitHeadings(editor),
  }, EDITOR_DEPS)

  const editorRef = useRef<TEditor | null>(editor)
  editorRef.current = editor

  useEffect(() => {
    onReady(editor)
    return () => onReady(null)
  }, [editor])

  useEffect(() => {
    // `false` = don't emit an "update" event, otherwise merely opening a doc would re-save it.
    if (editor && editor.isEditable === readOnly) editor.setEditable(!readOnly, false)
    if (readOnly) setSlash(null)
  }, [readOnly, editor])

  function emitHeadings(e: TEditor) {
    const hs: Heading[] = []
    e.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') hs.push({ level: node.attrs.level, text: node.textContent, pos, id: slugify(node.textContent) })
      return node.type.name !== 'heading'
    })
    cb.current.onHeadings(hs)
  }

  // Detect "/query" right before the cursor
  useEffect(() => {
    if (!editor) return
    const update = () => {
      const { state, view } = editor
      const sel = state.selection
      if (!sel.empty || readOnlyRef.current || editor.isActive('codeBlock')) return setSlash(null)
      const $from = sel.$from
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
      const m = before.match(/(?:^|\s)\/([\w-]{0,24})$/)
      if (!m) { dismissedAt.current = null; return setSlash(null) }
      const from = $from.pos - m[1].length - 1
      if (dismissedAt.current === from) return setSlash(null)
      const c = view.coordsAtPos(from)
      setSlash((prev) => {
        if (!prev || prev.query !== m[1]) setSlashIndex(0)
        return { from, to: $from.pos, query: m[1], x: c.left, y: c.bottom }
      })
    }
    editor.on('selectionUpdate', update)
    editor.on('update', update)
    return () => { editor.off('selectionUpdate', update); editor.off('update', update) }
  }, [editor])

  const slashItems = useMemo(() => {
    if (!slash) return []
    const q = slash.query.toLowerCase()
    return SLASH_ITEMS.filter((i) => !q || i.title.toLowerCase().includes(q) || i.keywords.includes(q))
  }, [slash])
  slashRef.current = { state: slash, items: slashItems, index: Math.min(slashIndex, Math.max(0, slashItems.length - 1)) }

  function runSlash(item: SlashItem) {
    const ed = editorRef.current
    const s = slashRef.current.state
    if (!ed || !s) return
    ed.chain().focus().deleteRange({ from: s.from, to: s.to }).run()
    item.run(ed)
    setSlash(null)
  }

  if (!editor) return null

  return (
    <div className="editor-wrap">
      {!readOnly && <Toolbar editor={editor} />}
      {!readOnly && <SelectionMenu editor={editor} />}
      <EditorContent editor={editor} className="editor-content" />
      {slash && slashItems.length > 0 && (
        <SlashMenu items={slashItems} index={slashRef.current.index} x={slash.x} y={slash.y} onPick={runSlash} onHover={setSlashIndex} />
      )}
    </div>
  )
}

function SlashMenu({ items, index, x, y, onPick, onHover }: { items: SlashItem[]; index: number; x: number; y: number; onPick: (i: SlashItem) => void; onHover: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' }) }, [index])
  const top = Math.min(y + 6, window.innerHeight - 330)
  return (
    <div className="slash-menu" ref={ref} style={{ left: Math.min(x, window.innerWidth - 300), top }}>
      <div className="slash-title">Blocks</div>
      {items.map((it, i) => (
        <button key={it.title} className={i === index ? 'active' : ''} onMouseEnter={() => onHover(i)} onMouseDown={(e) => { e.preventDefault(); onPick(it) }}>
          <span className="slash-icon"><it.icon size={18} /></span>
          <span><b>{it.title}</b><small>{it.hint}</small></span>
        </button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ toolbar
function Btn({ on, active, title, children, disabled }: { on: () => void; active?: boolean; title: string; children: any; disabled?: boolean }) {
  return (
    <button className={`tb-btn${active ? ' active' : ''}`} title={title} disabled={disabled} onMouseDown={(e) => { e.preventDefault(); on() }}>
      {children}
    </button>
  )
}

function Toolbar({ editor: e }: { editor: TEditor }) {
  const c = () => e.chain().focus()
  const block = e.isActive('heading', { level: 1 }) ? 'h1' : e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : 'p'
  const inTable = e.isActive('table')
  return (
    <div className="toolbar">
      <Btn title="Undo (Ctrl+Z)" on={() => c().undo().run()} disabled={!e.can().undo()}><Undo2 size={16} /></Btn>
      <Btn title="Redo (Ctrl+Shift+Z)" on={() => c().redo().run()} disabled={!e.can().redo()}><Redo2 size={16} /></Btn>
      <span className="tb-sep" />
      <select
        className="tb-select"
        value={block}
        onChange={(ev) => {
          const v = ev.target.value
          v === 'p' ? c().setParagraph().run() : c().setHeading({ level: Number(v[1]) as 1 | 2 | 3 }).run()
        }}
      >
        <option value="p">Text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>
      <span className="tb-sep" />
      <Btn title="Bold (Ctrl+B)" active={e.isActive('bold')} on={() => c().toggleBold().run()}><Bold size={16} /></Btn>
      <Btn title="Italic (Ctrl+I)" active={e.isActive('italic')} on={() => c().toggleItalic().run()}><Italic size={16} /></Btn>
      <Btn title="Underline (Ctrl+U)" active={e.isActive('underline')} on={() => c().toggleUnderline().run()}><Underline size={16} /></Btn>
      <Btn title="Strikethrough" active={e.isActive('strike')} on={() => c().toggleStrike().run()}><Strikethrough size={16} /></Btn>
      <Btn title="Inline code (Ctrl+E)" active={e.isActive('code')} on={() => c().toggleCode().run()}><Code size={16} /></Btn>
      <span className="tb-sep" />
      <Btn title="Bulleted list" active={e.isActive('bulletList')} on={() => c().toggleBulletList().run()}><List size={16} /></Btn>
      <Btn title="Numbered list" active={e.isActive('orderedList')} on={() => c().toggleOrderedList().run()}><ListOrdered size={16} /></Btn>
      <Btn title="To-do list" active={e.isActive('taskList')} on={() => c().toggleTaskList().run()}><ListTodo size={16} /></Btn>
      <Btn title="Quote" active={e.isActive('blockquote')} on={() => c().toggleBlockquote().run()}><Quote size={16} /></Btn>
      <Btn title="Code block" active={e.isActive('codeBlock')} on={() => c().toggleCodeBlock().run()}><SquareCode size={16} /></Btn>
      <Btn title="Insert table" on={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 size={16} /></Btn>
      <Btn title="Divider" on={() => c().setHorizontalRule().run()}><Minus size={16} /></Btn>
      {inTable && (
        <>
          <span className="tb-sep" />
          <span className="tb-label"><TableProperties size={14} /> Table</span>
          <Btn title="Row above" on={() => c().addRowBefore().run()}><ArrowUpToLine size={16} /></Btn>
          <Btn title="Row below" on={() => c().addRowAfter().run()}><ArrowDownToLine size={16} /></Btn>
          <Btn title="Column left" on={() => c().addColumnBefore().run()}><ArrowLeftToLine size={16} /></Btn>
          <Btn title="Column right" on={() => c().addColumnAfter().run()}><ArrowRightToLine size={16} /></Btn>
          <Btn title="Delete row" on={() => c().deleteRow().run()}><Rows3 size={16} /><X size={10} /></Btn>
          <Btn title="Delete column" on={() => c().deleteColumn().run()}><Columns3 size={16} /><X size={10} /></Btn>
          <Btn title="Delete table" on={() => c().deleteTable().run()}><Trash2 size={16} /></Btn>
        </>
      )}
    </div>
  )
}

// Must be stable references: BubbleMenu dispatches a transaction whenever these change,
// and with re-render-on-transaction that would loop forever.
const BUBBLE_OPTIONS = { placement: 'top' as const, offset: 8 }
const bubbleShouldShow = ({ editor, state }: { editor: TEditor; state: TEditor['state'] }) =>
  !state.selection.empty && editor.isEditable && !editor.isActive('codeBlock')

function SelectionMenu({ editor: e }: { editor: TEditor }) {
  const [linking, setLinking] = useState(false)
  const [href, setHref] = useState('')
  const c = () => e.chain().focus()
  return (
    <BubbleMenu
      editor={e}
      options={BUBBLE_OPTIONS}
      shouldShow={bubbleShouldShow}
    >
      <div className="bubble">
        {linking ? (
          <form
            className="bubble-link"
            onSubmit={(ev) => {
              ev.preventDefault()
              href ? c().extendMarkRange('link').setLink({ href }).run() : c().unsetLink().run()
              setLinking(false)
            }}
          >
            <input autoFocus placeholder="Paste link or ./other-doc.md" value={href} onChange={(ev) => setHref(ev.target.value)}
              onKeyDown={(ev) => ev.key === 'Escape' && setLinking(false)} />
            <button type="submit" className="tb-btn"><Check size={15} /></button>
          </form>
        ) : (
          <>
            <Btn title="Heading 1" active={e.isActive('heading', { level: 1 })} on={() => c().toggleHeading({ level: 1 }).run()}><Heading1 size={15} /></Btn>
            <Btn title="Heading 2" active={e.isActive('heading', { level: 2 })} on={() => c().toggleHeading({ level: 2 }).run()}><Heading2 size={15} /></Btn>
            <span className="tb-sep" />
            <Btn title="Bold" active={e.isActive('bold')} on={() => c().toggleBold().run()}><Bold size={15} /></Btn>
            <Btn title="Italic" active={e.isActive('italic')} on={() => c().toggleItalic().run()}><Italic size={15} /></Btn>
            <Btn title="Strikethrough" active={e.isActive('strike')} on={() => c().toggleStrike().run()}><Strikethrough size={15} /></Btn>
            <Btn title="Code" active={e.isActive('code')} on={() => c().toggleCode().run()}><Code size={15} /></Btn>
            <Btn title="Link (Ctrl+click to follow)" active={e.isActive('link')} on={() => { setHref(e.getAttributes('link').href ?? ''); setLinking(true) }}><Link2 size={15} /></Btn>
          </>
        )}
      </div>
    </BubbleMenu>
  )
}
