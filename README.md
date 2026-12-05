# MDocs: free Notion-style Markdown editor for your project docs

A clean, Notion-style editor for the Markdown documentation in your projects. It runs in your browser and reads and writes real `.md` files on your own computer: no account, no upload, no install.

**[Open MDocs →](https://roshanroxx.github.io/mdocs/)** (Chrome, Edge, Brave or Opera on desktop)

![MDocs editing a project's docs folder](docs/screenshot.png)

**Highlights:** slash commands, tables, to-do lists, code highlighting, reading mode with outline, PDF export, 10 themes, multiple folders, Word/HTML/CSV to Markdown conversion, photo and PDF viewer.

## Run

```bash
npm install
npm run dev        # opens http://localhost:5173
```

On Windows you can also double-click `start.bat`.

Use **Chrome, Edge or Brave** on desktop. The app uses the File System Access API. The browser asks for permission to view and edit the folder you pick, and remembers the folder for next time. Nothing is uploaded.

## Features

- **Open individual files:** use **Open files…** (start screen, sidebar or Ctrl+K) to pick one or more `.md`, `.txt`, photo or PDF files without opening their folder. You can also drag files or folders from your desktop onto the sidebar. They appear under **Open files**, are remembered between visits, and edits save back to the original file. Close one with **×**; the file stays on disk.
- **Multiple folders:** open several project folders side by side, like VS Code. Close any folder with the **×** on its header (files stay on disk). Reopen folders from **Recent folders** on the start screen. Open folders are remembered between visits. If the browser asks again, click the folder and choose **Allow access**.
- **Export to PDF:** the ⤓ button in the top bar (or Ctrl+Shift+E) prints a clean, light-themed copy of the doc. Choose **Save as PDF** in the print dialog. Text stays selectable, and tables, code highlighting, to-dos and images are kept.
- **Folders and files:** a tree of `.md` / `.markdown` / `.mdx` / `.txt` files. Use **New file**, **New folder** or **Add folder…**. New files start empty and go into the folder you last clicked. You can also rename, delete, or drag to move. `node_modules`, `.git`, `dist` and similar folders are skipped.
- **Word, HTML and CSV:** `.docx`, `.html` and `.csv`/`.tsv` files open in a view-only reader. **Convert to .md** turns them into Markdown next to the original, and images inside Word files are saved to `assets/`. Code and other text files (`.json`, `.yaml`, `.js`, `.py`, …) open in a plain text editor.
- **Photos and PDFs (view only):** images (`png`, `jpg`, `gif`, `webp`, `avif`, `svg`, `bmp`, `ico`) and PDFs in your folders appear in the tree and open in a viewer. Images can be shown fit-to-screen or at 100%, and ← / → flips through the images in a folder. MDocs never changes these files. You can hide them from the sidebar in Appearance settings.
- **Rich editing:** type `/` for headings, lists, to-dos, tables, quotes, code, dividers, images and doc templates (README, API endpoint, ADR, changelog, meeting notes). Markdown shortcuts also work as you type (`# `, `- `, `[] `, `> `, ```` ``` ````, `---`).
- **Smart paste:** markdown text becomes formatted content. Web pages, Google Docs and Word keep their formatting. Cells copied from Excel or Sheets become a table. Plain text gets lists, headings and tables. Pasted or dropped screenshots are saved to `assets/` next to the doc.
- **.txt to .md:** open a `.txt` file and click **Convert to .md**. The original is kept.
- **Three modes:** Edit, Read (focused view with an outline and reading progress) and raw Markdown.
- **Themes:** System, Light, Dark, Sepia, Nord, Solarized, Ocean, Forest, Rose and High contrast. Also choose sans, serif or mono fonts, text size and page width.
- **Project docs:** relative links like `./other.md` open the linked doc (Ctrl+click while editing). Front matter is preserved. Files are saved automatically, and a doc reloads if another program changes it.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl K / Ctrl P | Search docs and run commands |
| Ctrl E | Switch between Edit and Read |
| Ctrl / | Raw markdown |
| Ctrl Shift E | Export to PDF |
| Ctrl S | Save now |
| Alt N | New doc |
| Ctrl \ | Show or hide the sidebar |

## Deploy

Every push to `main` builds and deploys the app to GitHub Pages (`.github/workflows/deploy.yml`). The hosted site only serves the app. Your files are read on your own device, after you grant the browser permission.

## Support

MDocs is free and open source. If it saves you time, you can [buy me a coffee ☕](https://buymeacoffee.com/roshanroxx).
