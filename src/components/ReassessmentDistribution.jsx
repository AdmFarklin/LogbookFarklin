import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { distributePatients } from '../lib/distribution'
import { fmtDateId } from '../lib/reassessment'

const REASON_LABEL = {
  own: 'Ruangan sendiri',
  overflow: 'Limpahan',
  nopj: 'Ruangan tanpa PJ bertugas',
}

/**
 * Pembagian jadwal asesmen ulang hari ini antar apoteker.
 * 1) Atur penanggung jawab (PJ) ruangan per apoteker.
 * 2) Pilih apoteker yang bertugas hari ini, hitung pembagian, sesuaikan manual bila perlu, lalu simpan.
 */
export default function ReassessmentDistribution({ rows, wards, pharmacists, assignments, today, myId, onSaved }) {
  const [wardOwners, setWardOwners] = useState([]) // [{ ward_id, pharmacist_id }]
  const [ownersError, setOwnersError] = useState('')
  const [onDuty, setOnDuty] = useState(() => new Set())
  const [draft, setDraft] = useState(null) // Map<scheduleId, { pharmacistId, reason }>
  const [quota, setQuota] = useState(new Map())
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [prefilled, setPrefilled] = useState(false)

  useEffect(() => {
    loadOwners()
  }, [])

  // Bila hari ini sudah ada pembagian, tandai apoteker yang sudah kebagian sebagai bertugas
  useEffect(() => {
    if (prefilled || assignments.size === 0) return
    setOnDuty(new Set(assignments.values()))
    setPrefilled(true)
  }, [assignments, prefilled])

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

  const activeWards = wards.filter((w) => w.is_active !== false)
  const nameOf = (id) => pharmacists.find((p) => p.id === id)?.full_name || 'Apoteker'
  const wardName = (id) => wards.find((w) => w.id === id)?.name || ''
  const duePatients = rows.filter((r) => r.next_due <= today)

  async function toggleWard(pharmacistId, wardId, checked) {
    const { error: err } = checked
      ? await supabase.from('ward_assignments').insert({ ward_id: wardId, pharmacist_id: pharmacistId })
      : await supabase.from('ward_assignments').delete().eq('ward_id', wardId).eq('pharmacist_id', pharmacistId)
    if (err) alert('Gagal menyimpan penanggung jawab: ' + err.message)
    loadOwners()
    setDraft(null)
  }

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
    const ids = pharmacists.filter((p) => onDuty.has(p.id)).map((p) => p.id)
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

  const groups = useMemo(() => {
    if (!draft) return []
    const ids = pharmacists.filter((p) => onDuty.has(p.id)).map((p) => p.id)
    return ids.map((id) => ({
      id,
      items: duePatients.filter((r) => draft.get(r.id)?.pharmacistId === id),
    }))
  }, [draft, pharmacists, onDuty, rows, today])

  return (
    <div className="dist-box">
      <h3 className="dist-title">Pembagian jadwal hari ini · {fmtDateId(today)}</h3>

      <details className="dist-details">
        <summary>1. Penanggung jawab ruangan</summary>
        {ownersError && <p className="form-error">{ownersError}</p>}
        <p className="abx-hint">Centang ruangan yang menjadi tanggung jawab tiap apoteker. Perubahan langsung tersimpan.</p>
        {pharmacists.map((p) => (
          <details key={p.id} className="dist-pharm">
            <summary>
              {p.full_name} <span className="muted">· {wardsByPharmacist.get(p.id)?.size || 0} ruangan</span>
            </summary>
            <div className="dist-wards">
              {activeWards.map((w) => (
                <label key={w.id} className="check-row">
                  <input
                    type="checkbox"
                    checked={wardsByPharmacist.get(p.id)?.has(w.id) || false}
                    onChange={(e) => toggleWard(p.id, w.id, e.target.checked)}
                  />
                  {w.name} (L{w.level})
                </label>
              ))}
            </div>
          </details>
        ))}
      </details>

      <div className="dist-step">
        <strong>2. Apoteker bertugas hari ini</strong>
        <div className="dist-duty">
          {pharmacists.map((p) => (
            <label key={p.id} className="check-row">
              <input type="checkbox" checked={onDuty.has(p.id)} onChange={() => toggleDuty(p.id)} />
              {p.full_name}
              {p.id === myId ? ' (saya)' : ''}
            </label>
          ))}
        </div>
        <p className="abx-hint">
          {duePatients.length} pasien jatuh tempo/terlambat akan dibagi
          {onDuty.size > 0 ? ` ke ${onDuty.size} apoteker` : ''}.
          {assignments.size > 0 ? ` Hari ini sudah ada pembagian untuk ${assignments.size} pasien; menyimpan akan menggantikannya.` : ''}
        </p>
        <button type="button" onClick={compute}>
          Hitung pembagian
        </button>
      </div>

      {error && <p className="form-error">{error}</p>}
      {message && <p className="abx-hint">{message}</p>}

      {draft && (
        <div className="dist-result">
          <strong>3. Hasil pembagian (bisa disesuaikan)</strong>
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
