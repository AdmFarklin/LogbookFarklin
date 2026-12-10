import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'

/**
 * Admin: penanggung jawab (PJ) ruangan, dipakai sebagai posisi default pembagian jadwal asesmen ulang.
 * Daftar ruangan tertutup; nama apoteker baru tampil setelah admin mengklik sebuah ruangan.
 * Perubahan (centang) langsung tersimpan.
 */
export default function WardAssignmentsManager() {
  const [wards, setWards] = useState([])
  const [pharmacists, setPharmacists] = useState([])
  const [assignments, setAssignments] = useState([]) // [{ ward_id, pharmacist_id }]
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openWardId, setOpenWardId] = useState(null)
  const [busyKey, setBusyKey] = useState(null)
  const [activeFilter, setActiveFilter] = useState(true)

  useEffect(() => {
    loadAll()
  }, [])

  async function loadAll() {
    setLoading(true)
    const [w, p, a] = await Promise.all([
      supabase.from('wards').select('id, name, level, is_active').order('level').order('name'),
      supabase.rpc('active_pharmacists'), // hanya apoteker aktif
      supabase.from('ward_assignments').select('ward_id, pharmacist_id'),
    ])
    setWards((w.data || []).filter((x) => x.is_active !== false))
    if (p.error) {
      // Migrasi belum dijalankan: tampilkan semua akun daripada daftar kosong
      const all = await supabase.from('profiles').select('id, full_name').order('full_name')
      setPharmacists(all.data || [])
      setActiveFilter(false)
    } else {
      setPharmacists(p.data || [])
      setActiveFilter(true)
    }
    if (a.error) {
      setError('Data penanggung jawab ruangan belum bisa dimuat. Pastikan migrasi update_pembagian_asesmen_ulang.sql sudah dijalankan.')
      setAssignments([])
    } else {
      setError('')
      setAssignments(a.data || [])
    }
    setLoading(false)
  }

  const byWard = useMemo(() => {
    // Hanya hitung PJ yang apotekernya aktif (PJ akun nonaktif tidak ditampilkan)
    const visibleIds = new Set(pharmacists.map((p) => p.id))
    const m = new Map()
    for (const a of assignments) {
      if (activeFilter && !visibleIds.has(a.pharmacist_id)) continue
      if (!m.has(a.ward_id)) m.set(a.ward_id, new Set())
      m.get(a.ward_id).add(a.pharmacist_id)
    }
    return m
  }, [assignments, pharmacists, activeFilter])

  const withoutPj = wards.filter((w) => !byWard.get(w.id)?.size).length

  async function toggle(wardId, pharmacistId, checked) {
    const key = `${wardId}:${pharmacistId}`
    setBusyKey(key)
    const { error: err } = checked
      ? await supabase.from('ward_assignments').insert({ ward_id: wardId, pharmacist_id: pharmacistId })
      : await supabase.from('ward_assignments').delete().eq('ward_id', wardId).eq('pharmacist_id', pharmacistId)
    setBusyKey(null)
    if (err) {
      alert('Gagal menyimpan penanggung jawab: ' + err.message)
      return
    }
    setAssignments((prev) =>
      checked
        ? [...prev, { ward_id: wardId, pharmacist_id: pharmacistId }]
        : prev.filter((a) => !(a.ward_id === wardId && a.pharmacist_id === pharmacistId))
    )
  }

  return (
    <section className="admin-section">
      <h2>Penanggung Jawab Ruangan</h2>
      <p className="section-note">
        Posisi default untuk pembagian jadwal asesmen ulang: pasien di ruangan ini diprioritaskan ke apoteker penanggung
        jawabnya. Satu apoteker bisa memegang beberapa ruangan, dan satu ruangan boleh punya lebih dari satu penanggung
        jawab. Klik sebuah ruangan untuk melihat dan mengatur apotekernya (hanya akun apoteker yang aktif).
      </p>

      {loading && <p>Memuat…</p>}
      {error && <p className="form-error">{error}</p>}

      {!loading && !error && (
        <>
          <p className="muted pj-summary">
            {wards.length} ruangan aktif
            {withoutPj > 0 ? ` · ${withoutPj} belum punya penanggung jawab` : ' · semua sudah punya penanggung jawab'}
          </p>
          <div className="pj-list">
            {wards.map((w) => {
              const count = byWard.get(w.id)?.size || 0
              const open = openWardId === w.id
              return (
                <div key={w.id} className={`pj-item ${open ? 'is-open' : ''}`}>
                  <button
                    type="button"
                    className="pj-head"
                    aria-expanded={open}
                    onClick={() => setOpenWardId(open ? null : w.id)}
                  >
                    <span>
                      {w.name} <span className="muted">· Level {w.level}</span>
                    </span>
                    <span className={`chip pj-count ${count === 0 ? 'pj-count--none' : ''}`}>
                      {count === 0 ? 'Belum ada PJ' : `${count} PJ`}
                    </span>
                  </button>
                  {open && (
                    <div className="pj-body">
                      {pharmacists.length === 0 && <p className="muted">Belum ada akun apoteker aktif.</p>}
                      {pharmacists.map((p) => (
                        <label key={p.id} className="check-row">
                          <input
                            type="checkbox"
                            checked={byWard.get(w.id)?.has(p.id) || false}
                            disabled={busyKey === `${w.id}:${p.id}`}
                            onChange={(e) => toggle(w.id, p.id, e.target.checked)}
                          />
                          {p.full_name}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
