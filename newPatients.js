// Pemisahan daftar nama pasien yang ditempel/diketik (satu nama per baris).
// Nomor kamar sengaja tidak dibaca dari teks: dikosongkan dan diisi apoteker saat melakukan asesmen.

const NUMBERING = /^\s*(?:\d{1,3}\s*[.)]|[-•*])\s+/ // "1. ", "2) ", "- " di awal baris (penomoran daftar)

export function normName(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * Mengubah teks (banyak baris) menjadi [{ nama, kamar: null }] tanpa baris kosong dan tanpa nama ganda dalam teks yang sama.
 * Seluruh isi baris dipakai apa adanya sebagai nama pasien. Mengembalikan { items, duplicates }.
 */
export function parsePatientLines(text) {
  const seen = new Set()
  const items = []
  let duplicates = 0
  for (const raw of String(text || '').split(/\r?\n/)) {
    const nama = raw.replace(NUMBERING, '').replace(/\s+/g, ' ').trim()
    if (!nama) continue
    const key = normName(nama)
    if (seen.has(key)) {
      duplicates++
      continue
    }
    seen.add(key)
    items.push({ nama, kamar: null })
  }
  return { items, duplicates }
}
