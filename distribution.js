/**
 * Membagi pasien jatuh tempo ke apoteker yang bertugas hari ini.
 *
 * - Kuota tiap apoteker = N pasien / K apoteker; sisa pembagian (N mod K) diberikan
 *   satu per satu ke apoteker dengan pasien di ruangannya paling banyak.
 * - Prioritas: pasien di ruangan penanggung jawab (PJ) masuk ke apotekernya dulu sampai kuota penuh.
 * - Kelebihan (kuota PJ penuh) dan pasien di ruangan tanpa PJ yang bertugas dilimpahkan ke
 *   apoteker yang kuotanya masih tersisa; seri dipecah dengan memilih apoteker yang sudah
 *   memegang ruangan yang sama.
 *
 * patients  : [{ id, ward_id, next_due }]
 * pharmacistIds : [uuid] apoteker bertugas
 * wardOwners: Map<ward_id, uuid[]> penanggung jawab ruangan
 * Mengembalikan { assignments: Map<patientId, { pharmacistId, reason }>, quota: Map<uuid, number> }
 * reason: 'own' (ruangan PJ) | 'overflow' (kelebihan PJ) | 'nopj' (ruangan tanpa PJ yang bertugas)
 */
export function distributePatients({ patients, pharmacistIds, wardOwners }) {
  const assignments = new Map()
  const quota = new Map()
  const K = pharmacistIds.length
  const N = patients.length
  if (K === 0 || N === 0) return { assignments, quota }

  const onDuty = new Set(pharmacistIds)
  const ownersOf = (p) => (wardOwners.get(p.ward_id) || []).filter((id) => onDuty.has(id))
  // Paling terlambat diproses lebih dulu, sehingga yang tidak mendesak yang terlimpah
  const sorted = [...patients].sort((a, b) => a.next_due.localeCompare(b.next_due) || String(a.id).localeCompare(String(b.id)))

  const ownCount = new Map(pharmacistIds.map((id) => [id, 0]))
  for (const p of sorted) for (const o of ownersOf(p)) ownCount.set(o, ownCount.get(o) + 1)

  const base = Math.floor(N / K)
  const extra = N % K
  const order = [...pharmacistIds].sort(
    (a, b) => ownCount.get(b) - ownCount.get(a) || pharmacistIds.indexOf(a) - pharmacistIds.indexOf(b)
  )
  order.forEach((id, i) => quota.set(id, base + (i < extra ? 1 : 0)))

  const remaining = new Map(quota)
  const wardsHandled = new Map(pharmacistIds.map((id) => [id, new Set()]))
  const give = (p, id, reason) => {
    assignments.set(p.id, { pharmacistId: id, reason })
    remaining.set(id, remaining.get(id) - 1)
    wardsHandled.get(id).add(p.ward_id)
  }

  const spill = []
  for (const p of sorted) {
    const owners = ownersOf(p)
    if (owners.length === 0) {
      spill.push({ p, reason: 'nopj' })
      continue
    }
    let best = null
    for (const o of owners) {
      if (remaining.get(o) > 0 && (best === null || remaining.get(o) > remaining.get(best))) best = o
    }
    if (best === null) spill.push({ p, reason: 'overflow' })
    else give(p, best, 'own')
  }

  for (const { p, reason } of spill) {
    let best = null
    for (const id of pharmacistIds) {
      if (remaining.get(id) <= 0) continue
      if (best === null) {
        best = id
        continue
      }
      const diff = remaining.get(id) - remaining.get(best)
      if (diff > 0) best = id
      else if (diff === 0) {
        const sameWardId = wardsHandled.get(id).has(p.ward_id)
        const sameWardBest = wardsHandled.get(best).has(p.ward_id)
        if (sameWardId && !sameWardBest) best = id
      }
    }
    give(p, best, reason)
  }
  return { assignments, quota }
}
