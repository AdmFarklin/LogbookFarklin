/**
 * Tanggal hari ini menurut zona waktu perangkat (format YYYY-MM-DD).
 * Jangan pakai new Date().toISOString() — itu UTC, sehingga di WITA sebelum
 * pukul 08.00 hasilnya masih tanggal kemarin.
 */
export function todayLocal() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
