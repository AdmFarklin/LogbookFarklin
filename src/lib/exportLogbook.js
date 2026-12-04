// Ekspor logbook ke Excel dengan format yang sama seperti file
// LOGBOOK_APOTEKER_FARMASI_KLINIS_<BULAN>_<TAHUN>.xlsx:
//   - sheet JUKNIS ! HARAP DIBACA
//   - satu sheet per apoteker (asesmen di kolom A–I, blok PIO di kolom K–R)
//   - sheet REKAPITULASI (rumus COUNTIF yang membaca sheet-sheet apoteker)

import { JUKNIS_SHEET } from './juknisSheet'

const PAGE_SIZE = 1000 // batas default Supabase per permintaan
// Rumus REKAPITULASI membaca sampai baris ini (file contoh hanya sampai baris 40,
// sehingga data setelah baris 40 tidak ikut terhitung).
const FORMULA_LAST_ROW = 5000

export const JUKNIS_SHEET_NAME = 'JUKNIS ! HARAP DIBACA'
export const REKAP_SHEET_NAME = 'REKAPITULASI'

const STATUS_LABEL = {
  'Asesmen Baru': 'ASSES AWAL',
  'Asesmen Ulang': 'ASSES LANJUTAN',
  Pulang: 'ASSES PULANG',
  Konfirmasi: 'KONFIRMASI RESEP',
}

const ZONA_LABEL = {
  1: 'LEVEL 1',
  2: 'LEVEL 2',
  3: 'LEVEL 3 (INTENSIVE CARE)',
}

const MONTHS_ID = [
  'JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI',
  'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER',
]

// ---------------------------------------------------------------------
// Pemetaan data (fungsi murni)
// ---------------------------------------------------------------------

/** "Fajar Atma" / "apt. Fajar Atma, S.Farm" -> "APT. FAJAR ATMA, S. FARM" */
export function sheetTitle(fullName) {
  const core = String(fullName || '')
    .replace(/^\s*apt\.?\s+/i, '')
    .replace(/,?\s*S\.?\s*Farm\.?\s*$/i, '')
    .trim()
  return `APT. ${core.toUpperCase()}, S. FARM`
}

/** Nama sheet unik, maks 31 karakter, tanpa karakter terlarang Excel. */
export function makeSheetNames(profiles) {
  const used = new Set([JUKNIS_SHEET_NAME.toLowerCase(), REKAP_SHEET_NAME.toLowerCase()])
  const clean = (s) => s.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31)
  const names = new Map()
  for (const p of profiles) {
    const core = String(p.full_name || '')
      .replace(/^\s*apt\.?\s+/i, '')
      .replace(/,?\s*S\.?\s*Farm\.?\s*$/i, '')
      .trim()
    const words = core.split(/\s+/).filter(Boolean)
    const candidates = [words[0], words.slice(0, 2).join(' '), core].filter(Boolean).map((c) => clean(c.toUpperCase()))
    let name = candidates.find((c) => c && !used.has(c.toLowerCase()))
    if (!name) {
      let i = 2
      const base = clean((candidates[0] || 'APOTEKER').slice(0, 27))
      while (used.has(`${base} ${i}`.toLowerCase())) i++
      name = `${base} ${i}`
    }
    used.add(name.toLowerCase())
    names.set(p.id, name)
  }
  return names
}

function parseISODate(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)) // UTC supaya tanggal tidak bergeser oleh zona waktu
}

/**
 * Satu asesmen aplikasi -> satu baris sheet apoteker.
 * Kolom Excel contoh:
 *   D "NAMA PASIEN, DIAGNOSA, DPJP"  <- nama pasien + nomor kamar
 *   E "TERAPI"                       <- catatan klinis (diagnosa/DPJP/terapi) + riwayat alergi + riwayat obat
 *                                       (JUKNIS: kolom TERAPI memuat terapi terkini, alergi, riwayat obat)
 */
export function mapAssessmentRow(a) {
  const nama = [a.nama_pasien, a.nomor_kamar].filter((s) => s && String(s).trim()).join(' ')
  const terapi = [
    a.catatan_klinis && String(a.catatan_klinis).trim(),
    a.riwayat_alergi && String(a.riwayat_alergi).trim() && `Riwayat alergi: ${String(a.riwayat_alergi).trim()}`,
    a.riwayat_obat && String(a.riwayat_obat).trim() && `Riwayat obat: ${String(a.riwayat_obat).trim()}`,
  ]
    .filter(Boolean)
    .join('\n')

  return {
    tanggal: a.tanggal,
    ruangan: String(a.wards?.name ?? '').toUpperCase(),
    pasien: nama,
    terapi,
    drp: a.drp_terkonfirmasi || '',
    feedback: a.feedback_usul || '',
    zona: ZONA_LABEL[a.wards?.level] ?? '',
    status: STATUS_LABEL[a.status] ?? String(a.status || '').toUpperCase(),
  }
}

/** Satu catatan PIO aplikasi -> satu baris blok PIO (kolom K–R). */
export function mapPioRow(p) {
  return {
    tanggal: p.tanggal,
    penanya: p.nama_penanya || '',
    status: p.status_penanya || '',
    pertanyaan: p.pertanyaan || '',
    jawaban: p.jawaban || '',
    pustaka: p.pustaka || '',
    waktu: String(p.waktu_jawab || '').toUpperCase(), // sama dengan isi dropdown kolom Q
    checklist: !!p.checklist,
  }
}

/** Menghitung angka yang sama dengan rumus COUNTIF di sheet REKAPITULASI. */
export function countRekap(rows) {
  const has = (s, w) => String(s || '').includes(w)
  const r = { l1: 0, l2: 0, l3: 0, awal: 0, ulang: 0, pulang: 0, konfirmasi: 0, pio: 0 }
  for (const row of rows) {
    if (has(row.zona, 'LEVEL 1')) r.l1++
    if (has(row.zona, 'LEVEL 2')) r.l2++
    if (has(row.zona, 'LEVEL 3')) r.l3++
    if (has(row.status, 'AWAL') || has(row.status, 'BARU')) r.awal++
    if (has(row.status, 'LANJUTAN') || has(row.status, 'ULANG')) r.ulang++
    if (has(row.status, 'PULANG')) r.pulang++
    if (has(row.status, 'KONFIRMASI')) r.konfirmasi++
  }
  return r
}

/** Label periode: "NOVEMBER 2026" bila tepat satu bulan penuh, selain itu "01 Nov 2026 – 15 Nov 2026". */
export function periodInfo(from, to) {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const lastDay = new Date(Date.UTC(fy, fm, 0)).getUTCDate()
  const wholeMonth = fy === ty && fm === tm && fd === 1 && td === lastDay
  if (wholeMonth) {
    const month = MONTHS_ID[fm - 1]
    return {
      label: `${month} ${fy}`,
      fileName: `LOGBOOK_APOTEKER_FARMASI_KLINIS_${month}_${fy}.xlsx`,
    }
  }
  const short = (iso) =>
    parseISODate(iso).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
  return {
    label: `${short(from)} – ${short(to)}`,
    fileName: `LOGBOOK_APOTEKER_FARMASI_KLINIS_${from}_sd_${to}.xlsx`,
  }
}

// ---------------------------------------------------------------------
// Pengambilan data dari Supabase (dengan paginasi)
// ---------------------------------------------------------------------

/**
 * Mengambil semua asesmen pada rentang tanggal. Supabase membatasi 1000 baris
 * per permintaan, jadi diambil bertahap sampai habis.
 */
export async function fetchAssessments(supabase, { from, to, pharmacistIds }) {
  const all = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let q = supabase
      .from('assessments')
      .select('*, wards(name, level)')
      .gte('tanggal', from)
      .lte('tanggal', to)
      .order('tanggal', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)
    if (pharmacistIds && pharmacistIds.length > 0) q = q.in('pharmacist_id', pharmacistIds)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    all.push(...data)
    if (data.length < PAGE_SIZE) break
  }
  return all
}

/** Mengambil semua catatan PIO pada rentang tanggal (bertahap, 1000 baris per permintaan). */
export async function fetchPioRecords(supabase, { from, to, pharmacistIds }) {
  const all = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let q = supabase
      .from('pio_records')
      .select('*')
      .gte('tanggal', from)
      .lte('tanggal', to)
      .order('tanggal', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)
    if (pharmacistIds && pharmacistIds.length > 0) q = q.in('pharmacist_id', pharmacistIds)
    const { data, error } = await q
    if (error) throw new Error(error.message)
    all.push(...data)
    if (data.length < PAGE_SIZE) break
  }
  return all
}

// ---------------------------------------------------------------------
// Pembuatan workbook
// ---------------------------------------------------------------------

const FONT = 'Arial'
const thin = { style: 'thin', color: { argb: 'FF000000' } }
const BORDER = { top: thin, left: thin, bottom: thin, right: thin }
const solid = (rgb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + rgb } })
const q = (name) => `'${name.replace(/'/g, "''")}'`

function buildJuknisSheet(wb) {
  const ws = wb.addWorksheet(JUKNIS_SHEET_NAME)
  for (const [col, width] of Object.entries(JUKNIS_SHEET.widths)) ws.getColumn(col).width = width
  for (const [row, height] of Object.entries(JUKNIS_SHEET.heights)) ws.getRow(Number(row)).height = height
  for (const c of JUKNIS_SHEET.cells) {
    const cell = ws.getCell(c.r, c.c)
    if (c.v !== undefined) {
      cell.value = typeof c.v === 'string' && /^https?:\/\//.test(c.v.trim())
        ? { text: c.v.trim(), hyperlink: c.v.trim() }
        : c.v
    }
    cell.font = { name: FONT, size: c.sz || 10, bold: !!c.b }
    if (c.fill) cell.fill = solid(c.fill)
    cell.alignment = { wrapText: !!c.w, vertical: c.va === 'center' ? 'middle' : c.va || 'top' }
  }
  for (const range of JUKNIS_SHEET.merges) ws.mergeCells(range)
  return ws
}

const COLUMN_WIDTHS = {
  A: 14.6, B: 5.6, C: 18.8, D: 30, E: 48, F: 30, G: 30, H: 24, I: 24, J: 3,
  K: 12, L: 18, M: 15, N: 26, O: 28, P: 18, Q: 18, R: 11,
}

const ASSESSMENT_HEADERS = [
  'TANGGAL', 'NO ', 'RUANGAN ', 'NAMA PASIEN , DIAGNOSA , DPJP ', 'TERAPI ', 'DRP TERKONFIRMASI ',
  'FEEDBACK USUL ', 'ZONA ASESMEN APOTEKER ', 'PASIEN BARU / \nASSES ULANG / PULANG / KONFIRMASI',
]
const PIO_HEADERS = [
  'TGL PIO ', 'NAMA PENANYA ', 'STATUS PENANYA', 'PERTANYAAAN', 'JAWABAN ', 'PUSTAKA ', 'WAKTU JAWAB', 'CHECKLIST ',
]

function buildPharmacistSheet(wb, sheetName, profile, rows, pioRows = []) {
  const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 3 }] })
  for (const [col, width] of Object.entries(COLUMN_WIDTHS)) ws.getColumn(col).width = width

  // Baris 1–2: judul apoteker (C1:I1) dan judul blok PIO (K1:R2)
  ws.getRow(1).height = 28
  const title = ws.getCell('C1')
  title.value = sheetTitle(profile.full_name)
  title.font = { name: FONT, size: 17, bold: true }
  title.fill = solid('93C47D')
  title.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.mergeCells('C1:I1')

  const pio = ws.getCell('K1')
  pio.value = 'PELAYANAN INFORMASI OBAT \nPIO'
  pio.font = { name: FONT, size: 12, bold: true }
  pio.fill = solid('D9D2E9')
  pio.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  ws.mergeCells('K1:R2')

  // Baris 3: header kolom
  ws.getRow(3).height = 48
  ASSESSMENT_HEADERS.forEach((text, i) => {
    const cell = ws.getCell(3, i + 1)
    cell.value = text
    cell.font = { name: FONT, size: 10, bold: true }
    cell.fill = solid('F9CB9C')
    cell.border = BORDER
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })
  PIO_HEADERS.forEach((text, i) => {
    const cell = ws.getCell(3, 11 + i)
    cell.value = text
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = solid('274E13')
    cell.border = BORDER
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })

  // Baris data mulai baris 4. Nomor urut diulang setiap ganti tanggal (seperti file contoh).
  let prevDate = null
  let no = 0
  rows.forEach((row, i) => {
    const r = 4 + i
    no = row.tanggal === prevDate ? no + 1 : 1
    prevDate = row.tanggal
    const values = [
      parseISODate(row.tanggal), no, row.ruangan, row.pasien, row.terapi,
      row.drp, row.feedback, row.zona, row.status,
    ]
    values.forEach((v, c) => {
      const cell = ws.getCell(r, c + 1)
      cell.value = v === '' ? null : v
      cell.font = { name: FONT, size: 10 }
      cell.border = BORDER
      const centered = c <= 2 || c >= 7 // tanggal, no, ruangan, zona, status
      cell.alignment = { horizontal: centered ? 'center' : 'left', vertical: 'top', wrapText: true }
      if (c === 0) cell.numFmt = 'dd/mm/yyyy'
    })
  })

  // Blok PIO (kolom K–R) mulai baris 4, terpisah dari baris asesmen.
  pioRows.forEach((row, i) => {
    const r = 4 + i
    const values = [
      parseISODate(row.tanggal), row.penanya, row.status, row.pertanyaan,
      row.jawaban, row.pustaka, row.waktu, row.checklist,
    ]
    values.forEach((v, c) => {
      const cell = ws.getCell(r, 11 + c)
      cell.value = v === '' ? null : v
      cell.font = { name: FONT, size: 10 }
      cell.border = BORDER
      const centered = c === 0 || c === 2 || c >= 6 // tanggal, status, waktu jawab, checklist
      cell.alignment = { horizontal: centered ? 'center' : 'left', vertical: 'top', wrapText: true }
      if (c === 0) cell.numFmt = 'dd/mm/yyyy'
    })
  })

  // Dropdown seperti file contoh, diperluas 30 baris di bawah data supaya bisa dilanjutkan manual.
  const lastDvRow = 4 + Math.max(rows.length, pioRows.length, 1) + 30
  const lists = {
    8: '"LEVEL 1,LEVEL 2,LEVEL 3 (INTENSIVE CARE)"',
    9: '"ASSES AWAL,ASSES LANJUTAN,ASSES PULANG,KONFIRMASI RESEP"',
    17: '"KURANG DARI 24 JAM,LEBIH DARI 24 JAM"',
  }
  for (const [col, formula] of Object.entries(lists)) {
    for (let r = 4; r <= lastDvRow; r++) {
      ws.getCell(r, Number(col)).dataValidation = { type: 'list', allowBlank: true, formulae: [formula] }
    }
  }
  return ws
}

function buildRekapSheet(wb, entries, periodLabel) {
  const ws = wb.addWorksheet(REKAP_SHEET_NAME)
  const widths = { A: 3.1, B: 5.75, C: 22, D: 10.75, E: 10.75, F: 10.75, G: 13.25, H: 14.5, I: 15.1, J: 11.4, K: 12, L: 12.6, M: 27 }
  for (const [col, w] of Object.entries(widths)) ws.getColumn(col).width = w
  const heights = { 2: 27, 3: 16.5, 4: 9, 5: 18, 6: 27, 7: 12, 8: 28, 9: 26 }
  for (const [r, h] of Object.entries(heights)) ws.getRow(Number(r)).height = h

  const style = (cell, { size = 9, bold = false, color, fill, align = 'center', border = true, numFmt } = {}) => {
    cell.font = { name: FONT, size, bold, ...(color ? { color: { argb: 'FF' + color } } : {}) }
    if (fill) cell.fill = solid(fill)
    if (border) cell.border = BORDER
    cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true }
    if (numFmt) cell.numFmt = numFmt
  }

  const title = ws.getCell('B2')
  title.value = 'REKAPITULASI KINERJA APOTEKER FARMASI KLINIS'
  style(title, { size: 15, bold: true, align: 'left', border: false })
  ws.mergeCells('B2:M2')
  const sub = ws.getCell('B3')
  sub.value = `Logbook Pelayanan Farmasi Klinis & Pelayanan Informasi Obat (PIO) - ${periodLabel}`
  style(sub, { size: 10, align: 'left', border: false })
  ws.mergeCells('B3:M3')

  const first = 10
  const last = first + entries.length - 1
  const totalRow = last + 1

  const sum = (key) => entries.reduce((s, e) => s + e.counts[key], 0)
  const totals = {
    level: sum('l1') + sum('l2') + sum('l3'),
    awal: sum('awal'),
    ulang: sum('ulang'),
    pio: sum('pio'),
  }

  // Kartu ringkasan (baris 5–6)
  const cards = [
    ['B', 'D', 'TOTAL ASESMEN KLINIS (PTO)', 'CCE8E7', 'F4FAF9', `G${totalRow}`, totals.level],
    ['E', 'G', 'TOTAL PASIEN BARU / AWAL (REKONSIL)', 'D2E3FF', 'F4F8FF', `H${totalRow}`, totals.awal],
    ['H', 'J', 'TOTAL ASESMEN ULANG', 'E9EEED', 'F7F9F9', `I${totalRow}`, totals.ulang],
    ['K', 'M', 'TOTAL LAYANAN PIO (CHECKLIST)', '9CF0EF', 'EFFCF9', `M${totalRow}`, totals.pio],
  ]
  for (const [c1, c2, label, labelFill, valueFill, ref, result] of cards) {
    const l = ws.getCell(`${c1}5`)
    l.value = label
    style(l, { bold: true, fill: labelFill })
    ws.mergeCells(`${c1}5:${c2}5`)
    const v = ws.getCell(`${c1}6`)
    v.value = { formula: ref, result }
    style(v, { size: 18, bold: true, fill: valueFill, numFmt: '#,##0' })
    ws.mergeCells(`${c1}6:${c2}6`)
  }

  // Header tabel (baris 8–9)
  const head = (addr, text, fill, size = 10) => {
    const c = ws.getCell(addr)
    c.value = text
    style(c, { size, bold: true, color: 'FFFFFF', fill })
  }
  head('B8', 'NO', '006A6A')
  ws.mergeCells('B8:B9')
  head('C8', 'NAMA APOTEKER', '006A6A')
  ws.mergeCells('C8:C9')
  head('D8', 'ZONA ASESMEN APOTEKER', '006A6A')
  ws.mergeCells('D8:G8')
  head('H8', 'STATUS PASIEN', '006A6A')
  ws.mergeCells('H8:L8')
  head('M8', 'LAYANAN INFORMASI OBAT (PIO)', '006A6A')
  ;[
    ['D9', 'Level 1'], ['E9', 'Level 2'], ['F9', 'Level 3'], ['G9', 'Total Asesmen'],
    ['H9', 'Pasien Baru / Awal'], ['I9', 'Asses Ulang / Lanjutan'], ['J9', 'Pasien Pulang'],
    ['K9', 'Konfirmasi'], ['L9', 'Total Status'], ['M9', 'Checklist PIO (Kolom R)'],
  ].forEach(([addr, text]) => head(addr, text, '004F4F', 9))
  // sel gabungan perlu border/isi di seluruh area
  for (const addr of ['E8', 'F8', 'G8', 'I8', 'J8', 'K8', 'L8', 'B9', 'C9']) {
    ws.getCell(addr).fill = solid('006A6A')
    ws.getCell(addr).border = BORDER
  }

  // Baris per apoteker
  entries.forEach((e, i) => {
    const r = first + i
    const stripe = i % 2 === 1 ? 'F6FBFA' : undefined
    ws.getRow(r).height = 18
    const sh = q(e.sheetName)
    const rng = (col) => `${sh}!$${col}$4:$${col}${FORMULA_LAST_ROW}`
    const c = e.counts
    const cells = [
      ['B', i + 1, { align: 'center' }],
      ['C', e.sheetName, { bold: true, align: 'left' }],
      ['D', { formula: `COUNTIF(${rng('H')}, "*LEVEL 1*")`, result: c.l1 }, {}],
      ['E', { formula: `COUNTIF(${rng('H')}, "*LEVEL 2*")`, result: c.l2 }, {}],
      ['F', { formula: `COUNTIF(${rng('H')}, "*LEVEL 3*")`, result: c.l3 }, {}],
      ['G', { formula: `SUM(D${r}:F${r})`, result: c.l1 + c.l2 + c.l3 }, { bold: true, fill: 'E5F4F0' }],
      ['H', { formula: `COUNTIF(${rng('I')}, "*AWAL*") + COUNTIF(${rng('I')}, "*BARU*")`, result: c.awal }, {}],
      ['I', { formula: `COUNTIF(${rng('I')}, "*LANJUTAN*") + COUNTIF(${rng('I')}, "*ULANG*")`, result: c.ulang }, {}],
      ['J', { formula: `COUNTIF(${rng('I')}, "*PULANG*")`, result: c.pulang }, {}],
      ['K', { formula: `COUNTIF(${rng('I')}, "*KONFIRMASI*")`, result: c.konfirmasi }, {}],
      ['L', { formula: `SUM(H${r}:K${r})`, result: c.awal + c.ulang + c.pulang + c.konfirmasi }, { bold: true, fill: 'E5F4F0' }],
      ['M', { formula: `COUNTIF(${rng('R')}, TRUE)`, result: c.pio }, { bold: true, fill: 'E8F7F4' }],
    ]
    for (const [col, value, opts] of cells) {
      const cell = ws.getCell(`${col}${r}`)
      cell.value = value
      style(cell, { numFmt: '#,##0', fill: opts.fill || stripe, ...opts })
    }
  })

  // Baris total
  ws.getRow(totalRow).height = 21
  const tl = ws.getCell(`B${totalRow}`)
  tl.value = 'TOTAL KESELURUHAN'
  style(tl, { size: 10, bold: true, fill: 'CCE8E7' })
  ws.mergeCells(`B${totalRow}:C${totalRow}`)
  const totalCols = {
    D: sum('l1'), E: sum('l2'), F: sum('l3'), G: totals.level,
    H: totals.awal, I: totals.ulang, J: sum('pulang'), K: sum('konfirmasi'),
    L: totals.awal + totals.ulang + sum('pulang') + sum('konfirmasi'), M: totals.pio,
  }
  for (const [col, result] of Object.entries(totalCols)) {
    const cell = ws.getCell(`${col}${totalRow}`)
    cell.value = { formula: `SUM(${col}${first}:${col}${last})`, result }
    style(cell, { size: 10, bold: true, fill: 'CCE8E7', numFmt: '#,##0' })
  }
  return ws
}

/**
 * Membuat workbook. `ExcelJS` dikirim sebagai parameter supaya library besar itu
 * hanya dimuat saat tombol unduh ditekan (lihat exportLogbookXlsx).
 *
 * @param {object} ExcelJS
 * @param {{ profiles: {id:string, full_name:string}[], assessments: object[], pioRecords?: object[], from: string, to: string }} input
 */
export function buildWorkbook(ExcelJS, { profiles, assessments, pioRecords = [], from, to }) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Logbook Apoteker Farmasi Klinis'
  wb.created = new Date()

  const period = periodInfo(from, to)
  const sheetNames = makeSheetNames(profiles)

  const byPharmacist = new Map(profiles.map((p) => [p.id, []]))
  for (const a of assessments) {
    if (byPharmacist.has(a.pharmacist_id)) byPharmacist.get(a.pharmacist_id).push(mapAssessmentRow(a))
  }

  const pioByPharmacist = new Map(profiles.map((p) => [p.id, []]))
  for (const r of pioRecords) {
    if (pioByPharmacist.has(r.pharmacist_id)) pioByPharmacist.get(r.pharmacist_id).push(mapPioRow(r))
  }

  buildJuknisSheet(wb)

  const entries = []
  for (const p of profiles) {
    const rows = byPharmacist.get(p.id)
    const sheetName = sheetNames.get(p.id)
    const pioRows = pioByPharmacist.get(p.id)
    buildPharmacistSheet(wb, sheetName, p, rows, pioRows)
    entries.push({
      sheetName,
      counts: { ...countRekap(rows), pio: pioRows.filter((r) => r.checklist).length },
      total: rows.length,
      pioTotal: pioRows.length,
    })
  }
  buildRekapSheet(wb, entries, period.label)

  return { workbook: wb, fileName: period.fileName, entries }
}

/**
 * Mengunduh logbook sebagai file .xlsx di browser.
 * Mengembalikan ringkasan jumlah baris per apoteker.
 */
export async function exportLogbookXlsx(input) {
  const mod = await import('exceljs')
  const ExcelJS = mod.default ?? mod
  const { workbook, fileName, entries } = buildWorkbook(ExcelJS, input)

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 5000)

  return { fileName, entries }
}
