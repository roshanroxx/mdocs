export interface Settings {
  theme: string
  font: 'sans' | 'serif' | 'mono'
  size: number
  width: 'normal' | 'wide' | 'full'
  sidebar: boolean
  toc: boolean
  media: boolean // show photos & PDFs in the sidebar
}

export const THEMES = [
  { id: 'system', name: 'System', bg: 'linear-gradient(135deg,#fff 50%,#1c1d21 50%)', fg: '#888', accent: '#4f6bed' },
  { id: 'light', name: 'Light', bg: '#ffffff', fg: '#e3e3e1', accent: '#4f6bed' },
  { id: 'dark', name: 'Dark', bg: '#1c1d21', fg: '#33353b', accent: '#7c93ff' },
  { id: 'sepia', name: 'Sepia', bg: '#f6efe2', fg: '#e2d6bf', accent: '#a0612b' },
  { id: 'nord', name: 'Nord', bg: '#2e3440', fg: '#434c5e', accent: '#88c0d0' },
  { id: 'solarized', name: 'Solarized', bg: '#fdf6e3', fg: '#e8dfc4', accent: '#268bd2' },
  { id: 'ocean', name: 'Ocean', bg: '#0f1b2d', fg: '#22324b', accent: '#4fd1c5' },
  { id: 'forest', name: 'Forest', bg: '#1a211c', fg: '#2c372f', accent: '#8fca7a' },
  { id: 'rose', name: 'Rose', bg: '#fff7f8', fg: '#f1dfe2', accent: '#d6457a' },
  { id: 'contrast', name: 'High contrast', bg: '#000000', fg: '#ffffff', accent: '#ffd400' },
]

const DEFAULTS: Settings = { theme: 'system', font: 'sans', size: 16, width: 'normal', sidebar: true, toc: true, media: true }

export function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('mdocs.settings') ?? '{}') } } catch { return DEFAULTS }
}
export const saveSettings = (s: Settings) => localStorage.setItem('mdocs.settings', JSON.stringify(s))
