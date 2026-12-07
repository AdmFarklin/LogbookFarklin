// Interval default asesmen ulang (hari) menurut level ruangan:
// level 1 & 2 -> tiap 3 hari, level 3 -> tiap hari.
export const DEFAULT_INTERVAL_BY_LEVEL = { 1: 3, 2: 3, 3: 1 }
export const MAX_INTERVAL_DAYS = 30

export function defaultIntervalForLevel(level) {
  return DEFAULT_INTERVAL_BY_LEVEL[Number(level)] ?? 3
}

// Penjumlahan tanggal berbasis kalender (YYYY-MM-DD), bebas masalah zona waktu
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// Selisih hari (b - a) antara dua tanggal YYYY-MM-DD
export function diffDays(a, b) {
  const t = (iso) => {
    const [y, m, d] = iso.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((t(b) - t(a)) / 86400000)
}

export function fmtDateId(iso) {
  const [y, m, d] = String(iso).split('-')
  return `${d}/${m}/${y}`
}

// Validasi interval: bilangan bulat 1..MAX_INTERVAL_DAYS, selain itu null
export function parseInterval(value) {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= MAX_INTERVAL_DAYS ? n : null
}

/**
 * Status jatuh tempo relatif terhadap hari ini.
 * level: 'late' | 'today' | 'upcoming'
 */
export function dueStatus(nextDue, today) {
  const d = diffDays(today, nextDue)
  if (d < 0) return { level: 'late', days: -d, label: `Terlambat ${-d} hari` }
  if (d === 0) return { level: 'today', days: 0, label: 'Hari ini' }
  return { level: 'upcoming', days: d, label: `${d} hari lagi` }
}
