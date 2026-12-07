import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import { addDays, dueStatus, fmtDateId, parseInterval, MAX_INTERVAL_DAYS } from '../lib/reassessment'

const DUE_FILTERS = [
  { value: '', label: 'Semua jadwal' },
  { value: 'due', label: 'Jatuh tempo & terlambat' },
  { value: 'upcoming', label: 'Mendatang' },
]

/**
 * Panel jadwal asesmen ulang: menampilkan jadwal seluruh apoteker.
 * Bisa difilter per apoteker, ruang perawatan, dan status jatuh tempo.
 * Pemilik jadwal (atau admin) dapat membuat asesmen ulang, mengubah interval, atau menonaktifkan.
 */
export default function ReassessmentPanel() {
  const { session, isAdmin } = useAuth()
  const navigate = useNavigate()
  const today = todayLocal()

  const [rows, setRows] = useState([])
  const [wards, setWards] = useState([])
  const [pharmacists, setPharmacists] = useState([])
  const [filterPharmacist, setFilterPharmacist] = useState('')
  const [filterWard, setFilterWard] = useState('')
  const [filterDue, setFilterDue] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [busyId, setBusyId] = useState(null)

  useEffect(() => {
    load()
    supabase.from('wards').select('id, name, level, is_active').order('level').order('name').then(({ data }) => setWards(data || []))
    supabase.from('profiles').select('id, full_name').order('full_name').then(({ data }) => setPharmacists(data || []))
  }, [])

  async function load() {
    setLoading(true)
    const { data, error: err } = await supabase
      .from('reassessment_schedules')
      .select('*, wards(name, level), profiles(full_name)')
      .eq('is_active', true)
      .order('next_due', { ascending: true })
      .order('nama_pasien', { ascending: true })
    if (err) {
      setError('Jadwal asesmen ulang belum bisa dimuat. Pastikan migrasi update_jadwal_asesmen_ulang.sql sudah dijalankan.')
      setRows([])
    } else {
      setError('')
      setRows(data || [])
    }
    setLoading(false)
  }

  const visible = useMemo(
    () =>
      rows.filter((r) => {
        if (filterPharmacist && r.pharmacist_id !== filterPharmacist) return false
        if (filterWard && r.ward_id !== Number(filterWard)) return false
        const st = dueStatus(r.next_due, today).level
        if (filterDue === 'due' && st === 'upcoming') return false
        if (filterDue === 'upcoming' && st !== 'upcoming') return false
        return true
      }),
    [rows, filterPharmacist, filterWard, filterDue, today]
  )

  const dueCount = useMemo(() => rows.filter((r) => dueStatus(r.next_due, today).level !== 'upcoming').length, [rows, today])
  const hasFilter = filterPharmacist || filterWard || filterDue

  function startReassess(row) {
    navigate('/assessments', { state: { reassess: row } })
  }

  function startEditInterval(row) {
    setEditingId(row.id)
    setEditValue(String(row.interval_hari))
  }

  async function saveInterval(row) {
    const n = parseInterval(editValue)
    if (!n) {
      alert(`Interval harus bilangan bulat 1–${MAX_INTERVAL_DAYS} hari.`)
      return
    }
    setBusyId(row.id)
    // Jatuh tempo berikutnya dihitung ulang dari asesmen terakhir (atau tanggal jadwal dibuat)
    const base = row.last_done || row.created_at.slice(0, 10)
    const { error: err } = await supabase
      .from('reassessment_schedules')
      .update({ interval_hari: n, next_due: addDays(base, n) })
      .eq('id', row.id)
    setBusyId(null)
    if (err) alert('Gagal menyimpan: ' + err.message)
    else {
      setEditingId(null)
      load()
    }
  }

  async function deactivate(row) {
    if (!confirm(`Nonaktifkan jadwal asesmen ulang ${row.nama_pasien}?`)) return
    setBusyId(row.id)
    const { error: err } = await supabase.from('reassessment_schedules').update({ is_active: false }).eq('id', row.id)
    setBusyId(null)
    if (err) alert('Gagal menonaktifkan: ' + err.message)
    else load()
  }

  return (
    <section className="panel">
      <h2>
        Jadwal asesmen ulang
        {!loading && !error && (
          <span className="muted sched-count">
            {' '}
            · {rows.length} aktif, {dueCount} jatuh tempo
          </span>
        )}
      </h2>

      <div className="sched-filters">
        <select className="toolbar-ward" value={filterPharmacist} onChange={(e) => setFilterPharmacist(e.target.value)} aria-label="Apoteker">
          <option value="">Semua apoteker</option>
          {pharmacists.map((p) => (
            <option key={p.id} value={p.id}>
              {p.full_name}
              {p.id === session?.user?.id ? ' (saya)' : ''}
            </option>
          ))}
        </select>
        <select className="toolbar-ward" value={filterWard} onChange={(e) => setFilterWard(e.target.value)} aria-label="Ruang perawatan">
          <option value="">Semua ruangan</option>
          {wards.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name} (Level {w.level}){w.is_active === false ? ' (nonaktif)' : ''}
            </option>
          ))}
        </select>
        <select className="toolbar-ward" value={filterDue} onChange={(e) => setFilterDue(e.target.value)} aria-label="Status jatuh tempo">
          {DUE_FILTERS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {hasFilter && (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setFilterPharmacist('')
              setFilterWard('')
              setFilterDue('')
            }}
          >
            Hapus filter
          </button>
        )}
      </div>

      {loading && <p>Memuat…</p>}
      {error && <p className="form-error">{error}</p>}
      {!loading && !error && visible.length === 0 && (
        <div className="empty-box">
          <p>{hasFilter ? 'Tidak ada jadwal yang cocok dengan filter.' : 'Belum ada jadwal asesmen ulang aktif.'}</p>
        </div>
      )}

      <div className="antibiotic-list">
        {visible.map((r) => {
          const st = dueStatus(r.next_due, today)
          const canEdit = r.pharmacist_id === session?.user?.id || isAdmin
          const editing = editingId === r.id
          return (
            <div key={r.id} className={`antibiotic-row sched-row sched-row--${st.level}`}>
              <div className="antibiotic-row-top">
                <div className="antibiotic-row-main">
                  <strong>{r.nama_pasien}</strong>
                  <span className="muted">
                    {' '}
                    · {r.wards?.name}
                    {r.wards ? ` · L${r.wards.level}` : ''}
                    {r.nomor_kamar ? ` · Kamar ${r.nomor_kamar}` : ''}
                  </span>
                  <p className="muted">
                    {r.profiles?.full_name || 'Apoteker'} · tiap {r.interval_hari} hari · jadwal {fmtDateId(r.next_due)}
                    {r.last_done ? ` · terakhir ${fmtDateId(r.last_done)}` : ''}
                  </p>
                </div>
                <div className="antibiotic-row-side">
                  <span className={`badge sched-badge sched-badge--${st.level}`}>{st.label}</span>
                </div>
              </div>

              {canEdit && (
                <div className="sched-actions">
                  {editing ? (
                    <>
                      <label className="sched-interval">
                        Tiap
                        <input
                          type="number"
                          min={1}
                          max={MAX_INTERVAL_DAYS}
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          aria-label="Interval hari"
                        />
                        hari
                      </label>
                      <button type="button" onClick={() => saveInterval(r)} disabled={busyId === r.id}>
                        Simpan
                      </button>
                      <button type="button" className="link-btn" onClick={() => setEditingId(null)}>
                        Batal
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => startReassess(r)}>
                        Asesmen ulang
                      </button>
                      <button type="button" className="link-btn" onClick={() => startEditInterval(r)}>
                        Ubah interval
                      </button>
                      <button type="button" className="link-btn link-btn--danger" onClick={() => deactivate(r)} disabled={busyId === r.id}>
                        Nonaktifkan
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
