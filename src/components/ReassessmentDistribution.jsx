import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { distributePatients } from '../lib/distribution'
import { diffDays, fmtDateId } from '../lib/reassessment'

const REASON_LABEL = {
  own: 'Ruangan sendiri',
  overflow: 'Limpahan',
  nopj: 'Ruangan tanpa PJ bertugas',
}

/**
 * Pembagian jadwal asesmen ulang hari ini antar apoteker.
 * Penanggung jawab (PJ) ruangan dibaca dari pengaturan admin; di sini pilih apoteker yang bertugas hari ini,
 * hitung pembagian, sesuaikan manual bila perlu, lalu simpan.
 */
export default function ReassessmentDistribution({ rows, wards, pharmacists, assignments, today, myId, onSaved }) {
  const [wardOwners, setWardOwners] = useState([]) // [{ ward_id, pharmacist_id }]
  const [ownersError, setOwnersError] = useState('')
  const [onDuty, setOnDuty] = useState(() => new Set())
  const [draft, setDraft] = useState(null) // Map<scheduleId, { pharmacistId, reason }>
  const [quota, setQuota] = useState(new Map())
  const [saving, setSaving] = useState(false)
  const [picked, setPicked] = useState(() => new Set())
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [prefilled, setPrefilled] = useState(false)
  const [activeIds, setActiveIds] = useState(null) // Set id apoteker aktif; null bila belum termuat/tidak tersedia
  const [activeLoaded, setActiveLoaded] = useState(false)
  const [activeError, setActiveError] = useState('')

  useEffect(() => {
    loadOwners()
    // Hanya apoteker aktif yang ditampilkan sebagai pilihan bertugas
    supabase.rpc('active_pharmacists').then(({ data, error: err }) => {
      if (err) {
        setActiveError('Daftar apoteker aktif belum bisa dimuat, semua akun ditampilkan. Pastikan migrasi update_pembagian_asesmen_ulang.sql sudah dijalankan.')
        setActiveIds(null)
      } else {
        setActiveIds(new Set((data || []).map((d) => d.id)))
      }
      setActiveLoaded(true)
    })
  }, [])

  // Bila hari ini sudah ada pembagian, tandai apoteker yang sudah kebagian sebagai bertugas
  useEffect(() => {
    if (prefilled || !activeLoaded || assignments.size === 0) return
    setOnDuty(new Set([...assignments.values()].filter((id) => !activeIds || activeIds.has(id))))
    setPrefilled(true)
  }, [assignments, prefilled, activeLoaded, activeIds])

  async function loadOwners() {
    const { data, error: err } = await supabase.from('ward_assignments').select('ward_id, pharmacist_id')
    if (err) {
      setOwnersError('Data penanggung jawab ruangan belum bisa dimuat. Pastikan migrasi update_pembagian_asesmen_ulang.sql sudah dijalankan.')
      setWardOwners([])
    } else {
      setOwnersError('')
      setWardOwners(data || [])
    }
  }

  const ownerMap = useMemo(() => {
    const m = new Map()
    for (const o of wardOwners) {
      if (!m.has(o.ward_id)) m.set(o.ward_id, [])
      m.get(o.ward_id).push(o.pharmacist_id)
    }
    return m
  }, [wardOwners])

  const wardsByPharmacist = useMemo(() => {
    const m = new Map()
    for (const o of wardOwners) {
      if (!m.has(o.pharmacist_id)) m.set(o.pharmacist_id, new Set())
      m.get(o.pharmacist_id).add(o.ward_id)
    }
    return m
  }, [wardOwners])

  const nameOf = (id) => pharmacists.find((p) => p.id === id)?.full_name || 'Apoteker'
  const wardName = (id) => wards.find((w) => w.id === id)?.name || ''
  const duePatients = rows.filter((r) => r.next_due <= today)
  // Kandidat apoteker bertugas: hanya yang aktif
  const dutyCandidates = activeIds ? pharmacists.filter((p) => activeIds.has(p.id)) : pharmacists

  function toggleDuty(id) {
    setOnDuty((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setDraft(null)
  }

  function compute() {
    setMessage('')
    setError('')
    const ids = dutyCandidates.filter((p) => onDuty.has(p.id)).map((p) => p.id)
    if (ids.length === 0) {
      setError('Pilih minimal satu apoteker yang bertugas hari ini.')
      return
    }
    if (duePatients.length === 0) {
      setError('Tidak ada pasien jatuh tempo atau terlambat untuk dibagi.')
      return
    }
    const res = distributePatients({ patients: duePatients, pharmacistIds: ids, wardOwners: ownerMap })
    setDraft(res.assignments)
    setQuota(res.quota)
  }

  function moveTo(scheduleId, pharmacistId) {
    setDraft((prev) => {
      const next = new Map(prev)
      next.set(scheduleId, { pharmacistId, reason: 'manual' })
      return next
    })
  }

  async function save() {
    if (!draft) return
    if (assignments.size > 0 && !confirm('Hari ini sudah ada pembagian. Ganti dengan pembagian baru?')) return
    setSaving(true)
    setError('')
    const del = await supabase.from('reassessment_assignments').delete().eq('tanggal', today)
    if (del.error) {
      setSaving(false)
      setError('Gagal menyimpan pembagian: ' + del.error.message)
      return
    }
    const payload = [...draft.entries()].map(([scheduleId, v]) => ({
      tanggal: today,
      schedule_id: scheduleId,
      pharmacist_id: v.pharmacistId,
      assigned_by: myId,
    }))
    const ins = await supabase.from('reassessment_assignments').insert(payload)
    setSaving(false)
    if (ins.error) {
      setError('Gagal menyimpan pembagian: ' + ins.error.message)
      return
    }
    setMessage(`Pembagian ${fmtDateId(today)} tersimpan untuk ${payload.length} pasien.`)
    setDraft(null)
    onSaved()
  }

  // Hapus pembagian tersimpan (jadwal pasien tetap ada)
  const shared = rows.filter((r) => assignments.has(r.id))
  const toRemove = shared.filter((r) => picked.has(r.id))

  async function removeShared() {
    if (!confirm(`Hapus pembagian ${toRemove.length} pasien? Jadwal asesmen ulangnya tetap ada.`)) return
    setSaving(true)
    setError('')
    setMessage('')
    const { error: err } = await supabase
      .from('reassessment_assignments')
      .delete()
      .eq('tanggal', today)
      .in('schedule_id', toRemove.map((r) => r.id))
    setSaving(false)
    if (err) return setError('Gagal menghapus pembagian: ' + err.message)
    setMessage(`Pembagian ${toRemove.length} pasien dihapus.`)
    setPicked(new Set())
    setDraft(null)
    onSaved()
  }

  // Daftar pasien jatuh tempo per ruangan, ditampilkan sebelum pembagian dihitung
  const dueByWard = useMemo(() => {
    const m = new Map()
    for (const r of duePatients) {
      if (!m.has(r.ward_id)) m.set(r.ward_id, [])
      m.get(r.ward_id).push(r)
    }
    return [...m.entries()]
      .map(([wardId, items]) => ({
        wardId,
        items: items.sort((x, y) => x.next_due.localeCompare(y.next_due) || x.nama_pasien.localeCompare(y.nama_pasien)),
      }))
      .sort((x, y) => wardName(x.wardId).localeCompare(wardName(y.wardId)))
  }, [rows, wards, today])

  const groups = useMemo(() => {
    if (!draft) return []
    const ids = dutyCandidates.filter((p) => onDuty.has(p.id)).map((p) => p.id)
    return ids.map((id) => ({
      id,
      items: duePatients.filter((r) => draft.get(r.id)?.pharmacistId === id),
    }))
  }, [draft, dutyCandidates, onDuty, rows, today])

  return (
    <div className="dist-box">
      <h3 className="dist-title">Pembagian jadwal hari ini · {fmtDateId(today)}</h3>

      <p className="abx-hint">
        Penanggung jawab ruangan (default) diatur admin di halaman Admin. Pasien di ruangan PJ diprioritaskan ke apotekernya;
        hasil di bawah tetap bisa disesuaikan manual.
      </p>

      <div className="dist-step">
        <strong>1. Apoteker bertugas hari ini</strong>
        {activeError && <p className="form-error">{activeError}</p>}
        <div className="dist-duty">
          {dutyCandidates.length === 0 && activeLoaded && <span className="muted">Tidak ada apoteker aktif.</span>}
          {dutyCandidates.map((p) => (
            <label key={p.id} className="check-row">
              <input type="checkbox" checked={onDuty.has(p.id)} onChange={() => toggleDuty(p.id)} />
              {p.full_name}
              {p.id === myId ? ' (saya)' : ''}
            </label>
          ))}
        </div>
        <p className="abx-hint">
          {duePatients.length} pasien jatuh tempo/terlambat akan dibagi
          {dutyCandidates.some((p) => onDuty.has(p.id)) ? ` ke ${dutyCandidates.filter((p) => onDuty.has(p.id)).length} apoteker` : ''}.
          {assignments.size > 0 ? ` Hari ini sudah ada pembagian untuk ${assignments.size} pasien; menyimpan akan menggantikannya.` : ''}
        </p>
        <button type="button" onClick={compute}>
          Hitung pembagian
        </button>
      </div>

      {shared.length > 0 && (
        <div className="dist-step">
          <strong>Pembagian tersimpan ({shared.length})</strong>
          <label className="check-row">
            <input
              type="checkbox"
              checked={toRemove.length === shared.length}
              onChange={(e) => setPicked(new Set(e.target.checked ? shared.map((r) => r.id) : []))}
            />
            Pilih semua
          </label>
          {shared.map((r) => (
            <label key={r.id} className="check-row">
              <input
                type="checkbox"
                checked={picked.has(r.id)}
                onChange={() =>
                  setPicked((prev) => {
                    const next = new Set(prev)
                    if (next.has(r.id)) next.delete(r.id)
                    else next.add(r.id)
                    return next
                  })
                }
              />
              <span>
                {r.nama_pasien}
                <span className="muted">
                  {' '}
                  · {wardName(r.ward_id)} · {nameOf(assignments.get(r.id))}
                </span>
              </span>
            </label>
          ))}
          {toRemove.length > 0 && (
            <button type="button" className="btn-secondary" onClick={removeShared} disabled={saving}>
              Hapus pembagian ({toRemove.length})
            </button>
          )}
        </div>
      )}

      {error && <p className="form-error">{error}</p>}
      {message && <p className="abx-hint">{message}</p>}

      {!draft && (
        <div className="dist-step">
          <strong>Pasien yang akan dibagi ({duePatients.length})</strong>
          {duePatients.length === 0 && <p className="muted">Tidak ada pasien jatuh tempo atau terlambat hari ini.</p>}
          {dueByWard.map((g) => (
            <div key={g.wardId} className="dist-group">
              <div className="dist-group-head">
                <span>
                  <strong>{wardName(g.wardId) || 'Ruangan'}</strong>
                  <span className="muted"> · {g.items.length} pasien</span>
                </span>
              </div>
              {g.items.map((r) => {
                const late = diffDays(r.next_due, today)
                const assignedTo = assignments.get(r.id)
                return (
                  <div key={r.id} className="dist-patient">
                    <span>
                      {r.nama_pasien}
                      {r.nomor_kamar ? <span className="muted"> · kamar {r.nomor_kamar}</span> : null}
                    </span>
                    <span className="dist-patient-side">
                      <span className="muted">{late > 0 ? `terlambat ${late} hari` : 'hari ini'}</span>
                      {assignedTo && <span className="chip">Sudah dibagi: {nameOf(assignedTo)}</span>}
                    </span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}

      {draft && (
        <div className="dist-result">
          <strong>2. Hasil pembagian (bisa disesuaikan)</strong>
          {groups.map((g) => {
            const owned = [...(wardsByPharmacist.get(g.id) || [])].map(wardName).filter(Boolean)
            return (
              <div key={g.id} className="dist-group">
                <div className="dist-group-head">
                  <span>
                    <strong>{nameOf(g.id)}</strong>
                    <span className="muted"> · {g.items.length} pasien{quota.has(g.id) ? ` (kuota ${quota.get(g.id)})` : ''}</span>
                  </span>
                  {owned.length > 0 && <span className="muted dist-owned">PJ: {owned.join(', ')}</span>}
                </div>
                {g.items.length === 0 && <p className="muted">Tidak ada pasien.</p>}
                {g.items.map((r) => {
                  const d = draft.get(r.id)
                  return (
                    <div key={r.id} className="dist-patient">
                      <span>
                        {r.nama_pasien} <span className="muted">· {wardName(r.ward_id)}</span>
                      </span>
                      <span className="dist-patient-side">
                        <span className={`chip dist-reason dist-reason--${d.reason}`}>{REASON_LABEL[d.reason] || 'Diatur manual'}</span>
                        <select value={d.pharmacistId} onChange={(e) => moveTo(r.id, e.target.value)} aria-label={`Pindahkan ${r.nama_pasien}`}>
                          {groups.map((o) => (
                            <option key={o.id} value={o.id}>
                              {nameOf(o.id)}
                            </option>
                          ))}
                        </select>
                      </span>
                    </div>
                  )
                })}
              </div>
            )
          })}
          <div className="form-actions">
            <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>
              Batal
            </button>
            <button type="button" onClick={save} disabled={saving}>
              {saving ? 'Menyimpan…' : 'Simpan pembagian'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
