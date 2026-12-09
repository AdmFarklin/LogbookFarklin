// Agregasi data untuk halaman Rekapitulasi (fungsi murni, tanpa akses database).

export const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
export const STATUSES = ['Asesmen Baru', 'Asesmen Ulang', 'Pulang', 'Konfirmasi']

const pad = (n) => String(n).padStart(2, '0')

/** 'YYYY-MM' -> { start, end, days } */
export function monthBounds(ym) {
  const [y, m] = ym.split('-').map(Number)
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(days)}`, days, year: y, month: m }
}

export function monthLabel(ym) {
  const { year, month } = monthBounds(ym)
  return `${MONTHS_ID[month - 1]} ${year}`
}

export function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
}

/** Daftar bulan terbaru -> terlama, mulai dari bulan `fromYm`. */
export function monthOptions(fromYm, count = 18) {
  return Array.from({ length: count }, (_, i) => shiftMonth(fromYm, -i))
}

/** "Apt. Muhammad Fajar Atma Dinata, S.Farm" -> "Muhammad Fajar Atma Dinata" */
export function cleanName(full) {
  let n = String(full || '').split(',')[0].trim()
  n = n.replace(/^apt\.?\s*/i, '').trim()
  return n || 'Apoteker'
}

export function shortName(full, max = 22) {
  const n = cleanName(full)
  if (n.length <= max) return n
  const two = n.split(/\s+/).slice(0, 2).join(' ') // nama panjang -> dua kata pertama
  return two.length <= max ? two : `${two.slice(0, max - 1)}…`
}

/**
 * assessments: [{ tanggal, pharmacist_id, ward_id, status, ada_eso, meso_dilaporkan }]
 * pios: [{ tanggal, pharmacist_id, status_penanya, waktu_jawab }]
 * wards: [{ id, name, level }]   profiles: [{ id, full_name }]
 */
export function aggregate({ assessments, pios, wards, profiles, ym }) {
  const { days, year, month } = monthBounds(ym)
  const wardById = new Map(wards.map((w) => [w.id, w]))
  const nameById = new Map(profiles.map((p) => [p.id, p.full_name]))

  const blank = (id) => ({ id, name: nameById.get(id) || 'Apoteker', l1: 0, l2: 0, l3: 0, total: 0, baru: 0, ulang: 0, pulang: 0, konfirmasi: 0, pio: 0, eso: 0, meso: 0 })
  const per = new Map()
  const get = (id) => {
    if (!per.has(id)) per.set(id, blank(id))
    return per.get(id)
  }

  const statusTotals = { baru: 0, ulang: 0, pulang: 0, konfirmasi: 0 }
  const perDay = Array.from({ length: days }, (_, i) => ({ day: i + 1, date: `${year}-${pad(month)}-${pad(i + 1)}`, l1: 0, l2: 0, l3: 0, other: 0, total: 0 }))
  const wardCount = new Map()
  const matrix = new Map() // wardId -> Map(pharmacistId -> n)
  let eso = 0
  let meso = 0

  for (const a of assessments) {
    const p = get(a.pharmacist_id)
    const w = wardById.get(a.ward_id)
    const lvl = w ? Number(w.level) : 0
    p.total++
    if (lvl === 1) p.l1++
    else if (lvl === 2) p.l2++
    else if (lvl === 3) p.l3++

    if (a.status === 'Asesmen Baru') { p.baru++; statusTotals.baru++ }
    else if (a.status === 'Asesmen Ulang') { p.ulang++; statusTotals.ulang++ }
    else if (a.status === 'Pulang') { p.pulang++; statusTotals.pulang++ }
    else if (a.status === 'Konfirmasi') { p.konfirmasi++; statusTotals.konfirmasi++ }
    if (a.ada_eso) { p.eso++; eso++ }
    if (a.meso_dilaporkan) { p.meso++; meso++ }

    const dayIdx = Number(String(a.tanggal).slice(8, 10)) - 1
    if (dayIdx >= 0 && dayIdx < days) {
      const d = perDay[dayIdx]
      d.total++
      if (lvl === 1) d.l1++
      else if (lvl === 2) d.l2++
      else if (lvl === 3) d.l3++
      else d.other++
    }

    if (w) {
      wardCount.set(w.id, (wardCount.get(w.id) || 0) + 1)
      if (!matrix.has(w.id)) matrix.set(w.id, new Map())
      const row = matrix.get(w.id)
      row.set(a.pharmacist_id, (row.get(a.pharmacist_id) || 0) + 1)
    }
  }

  const pioStatus = new Map()
  let pioKurang = 0
  let pioLebih = 0
  for (const o of pios) {
    get(o.pharmacist_id).pio++
    const k = o.status_penanya || 'Lainnya'
    pioStatus.set(k, (pioStatus.get(k) || 0) + 1)
    if (o.waktu_jawab === 'Lebih dari 24 jam') pioLebih++
    else pioKurang++
  }

  const pharmacists = [...per.values()].sort((a, b) => b.total - a.total || b.pio - a.pio || a.name.localeCompare(b.name))
  const perWard = [...wardCount.entries()]
    .map(([id, count]) => ({ id, name: wardById.get(id).name, level: Number(wardById.get(id).level), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

  const totals = pharmacists.reduce(
    (t, p) => {
      for (const k of ['l1', 'l2', 'l3', 'total', 'baru', 'ulang', 'pulang', 'konfirmasi', 'pio']) t[k] += p[k]
      return t
    },
    { l1: 0, l2: 0, l3: 0, total: 0, baru: 0, ulang: 0, pulang: 0, konfirmasi: 0, pio: 0 }
  )

  const topWards = perWard.slice(0, 12)
  const matrixPharm = pharmacists.filter((p) => p.total > 0)
  const heat = {
    wards: topWards,
    pharmacists: matrixPharm,
    cell: (wardId, pharmId) => matrix.get(wardId)?.get(pharmId) || 0,
    max: Math.max(1, ...topWards.flatMap((w) => matrixPharm.map((p) => matrix.get(w.id)?.get(p.id) || 0))),
  }

  const workDays = perDay.filter((d) => d.total > 0).length
  return {
    totals, pharmacists, statusTotals, perDay, perWard, heat, eso, meso, workDays,
    pioStatus: [...pioStatus.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
    pioKurang, pioLebih, pioTotal: pios.length,
    avgPerDay: workDays ? Math.round((totals.total / workDays) * 10) / 10 : 0,
    peakDay: perDay.reduce((best, d) => (d.total > (best?.total || 0) ? d : best), null),
  }
}

/** Langkah sumbu y yang rapi (1, 2, 5, 10, 20, 25, 50, ...) */
export function niceAxis(max, ticks = 4) {
  const raw = Math.max(1, max) / ticks
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]
  const step = steps.find((s) => s >= raw) || Math.ceil(raw)
  const top = step * Math.ceil(Math.max(1, max) / step)
  return { step, top, values: Array.from({ length: top / step + 1 }, (_, i) => i * step) }
}
