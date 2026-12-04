// Tema warna aksen. Warna netral (slate) tetap; hanya aksen yang berganti.
const STORAGE_KEY = 'logbook-theme'
export const DEFAULT_THEME = 'mint'

export const THEMES = [
  { id: 'mint', label: 'Mint', vars: { accent: '#0d9488', dark: '#0f766e', light: '#2dd4bf', soft: '#ccfbf1', tint: '#f0fdfa', onDark: '#5eead4', border: '#99f6e4', rgb: '13,148,136' } },
  { id: 'ocean', label: 'Biru', vars: { accent: '#2563eb', dark: '#1d4ed8', light: '#60a5fa', soft: '#dbeafe', tint: '#eff6ff', onDark: '#93c5fd', border: '#bfdbfe', rgb: '37,99,235' } },
  { id: 'violet', label: 'Ungu', vars: { accent: '#7c3aed', dark: '#6d28d9', light: '#a78bfa', soft: '#ede9fe', tint: '#f5f3ff', onDark: '#c4b5fd', border: '#ddd6fe', rgb: '124,58,237' } },
  { id: 'rose', label: 'Merah muda', vars: { accent: '#e11d48', dark: '#be123c', light: '#fb7185', soft: '#ffe4e6', tint: '#fff1f2', onDark: '#fda4af', border: '#fecdd3', rgb: '225,29,72' } },
  { id: 'amber', label: 'Oranye', vars: { accent: '#d97706', dark: '#b45309', light: '#fbbf24', soft: '#fef3c7', tint: '#fffbeb', onDark: '#fcd34d', border: '#fde68a', rgb: '217,119,6' } },
]

export function getSavedTheme() {
  try {
    const id = localStorage.getItem(STORAGE_KEY)
    return THEMES.some((t) => t.id === id) ? id : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function applyTheme(id) {
  const theme = THEMES.find((t) => t.id === id) || THEMES[0]
  const v = theme.vars
  const s = document.documentElement.style
  s.setProperty('--accent', v.accent)
  s.setProperty('--accent-dark', v.dark)
  s.setProperty('--accent-light', v.light)
  s.setProperty('--accent-soft', v.soft)
  s.setProperty('--accent-tint', v.tint)
  s.setProperty('--accent-on-dark', v.onDark)
  s.setProperty('--accent-border', v.border)
  s.setProperty('--accent-rgb', v.rgb)
  return theme.id
}

export function saveTheme(id) {
  const applied = applyTheme(id)
  try {
    localStorage.setItem(STORAGE_KEY, applied)
  } catch {
    /* penyimpanan tidak tersedia — tema tetap berlaku untuk sesi ini */
  }
  return applied
}

export function initTheme() {
  applyTheme(getSavedTheme())
}
