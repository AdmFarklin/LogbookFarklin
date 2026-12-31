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
