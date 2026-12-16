// Pembacaan teks input asesmen per ruangan.
// Format: blok dipisah baris kosong. Baris pertama blok = nama pasien;
// baris berikutnya = catatan klinis (diagnosa, DPJP, terapi terkini jadi satu kolom).
// Format tempel dari Excel (kolom dipisah tab, sel berisi tanda kutip) juga dikenali.

const NUMBERING = /^\s*(?:\d{1,3}\s*[.)]|[-•*])\s+/ // penomoran daftar: "1. ", "2) ", "- "

function cleanCell(s) {
  let t = String(s || '').trim()
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1).replace(/""/g, '"')
  return t.trim()
}

// Menggabungkan baris yang sel Excel-nya berisi baris baru (diapit tanda kutip) agar tidak terpecah.
function mergeQuotedLines(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let buf = null
  for (const line of lines) {
    if (buf !== null) {
      buf += '\n' + line
      if ((line.match(/"/g) || []).length % 2 === 1) {
        out.push(buf)
        buf = null
      }
      continue
    }
    if ((line.match(/"/g) || []).length % 2 === 1) buf = line
    else out.push(line)
  }
  if (buf !== null) out.push(buf)
  return out
}

/**
 * Mengubah teks menjadi [{ nama, catatan }].
 * Mengembalikan { items, skipped } — skipped = blok tanpa nama yang dilewati.
 */
export function parseWardInput(text) {
  const logical = mergeQuotedLines(text)
  const blocks = []
  let cur = []
  for (const line of logical) {
    if (!line.trim()) {
      if (cur.length) blocks.push(cur)
      cur = []
    } else cur.push(line)
  }
  if (cur.length) blocks.push(cur)

  const items = []
  let skipped = 0
  for (const block of blocks) {
    let lines = block.slice()
    const first = lines.shift()
    // Tempel dari Excel: nama + tab + kolom lain
    const tabParts = first.split('\t')
    const nama = cleanCell(tabParts[0].replace(NUMBERING, '')).split('\n')[0].replace(/\s+/g, ' ').trim()
    const rest = []
    for (const p of tabParts.slice(1)) {
      const c = cleanCell(p)
      if (c) rest.push(c)
    }
    for (const l of lines) {
      const c = l
        .split('\t')
        .map(cleanCell)
        .filter(Boolean)
        .join('\n')
      if (c) rest.push(c)
    }
    if (!nama) {
      skipped++
      continue
    }
    items.push({ nama, catatan: rest.join('\n').trim() })
  }
  return { items, skipped }
}
