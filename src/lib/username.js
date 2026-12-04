// Akun login memakai email, tetapi apoteker boleh mengetik nama pendek saja
// (mis. "fahri"); akhiran domain internal ditambahkan otomatis.
export const LOGIN_DOMAIN = 'logbook.local'

/** "Fahri" -> "fahri@logbook.local"; email lengkap dibiarkan apa adanya. */
export function toLoginEmail(input) {
  const v = String(input || '').trim().toLowerCase()
  if (!v) return ''
  return v.includes('@') ? v : `${v}@${LOGIN_DOMAIN}`
}

/** Tampilan ringkas: "fahri@logbook.local" -> "fahri". */
export function shortLogin(email) {
  const v = String(email || '')
  return v.toLowerCase().endsWith('@' + LOGIN_DOMAIN) ? v.slice(0, -(LOGIN_DOMAIN.length + 1)) : v
}
