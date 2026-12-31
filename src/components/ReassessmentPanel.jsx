import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import { dueStatus, fmtDateId } from '../lib/reassessment'
import { changeDate, dismissPatient, escLike, finishSchedule, stopSchedule } from '../lib/schedule'
import UnscheduledPatients from './UnscheduledPatients'

const DUE_FILTERS = [
  { value: '', label: 'Semua jadwal' },
  { value: 'due', label: 'Jatuh tempo & terlambat' },
  { value: 'upcoming', label: 'Mendatang' },
]

/**
 * Panel jadwal asesmen ulang: menampilkan jadwal seluruh apoteker.
 * Bisa difilter per apoteker, ruang perawatan, dan status jatuh tempo.
 * Pemilik jadwal (atau admin) dapat membuat asesmen ulang, mengubah tanggal, atau menonaktifkan.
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
  const [sortBy, setSortBy] = useState('due') // 'due' | 'ward' | 'level'
  const [bulkDate, setBulkDate] = useState('')
  const [filterShare, setFilterShare] = useState('') // '' | 'mine' | 'unassigned'
  const [assignments, setAssignments] = useState(() => new Map()) // jadwal -> apoteker yang kebagian hari ini
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const myId = session?.user?.id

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
    // Pembagian hari ini (kosong bila migrasi pembagian belum dijalankan)
    const { data: asg } = await supabase.from('reassessment_assignments').select('schedule_id, pharmacist_id').eq('tanggal', todayLocal())
    setAssignments(new Map((asg || []).map((a) => [a.schedule_id, a.pharmacist_id])))
    setLoading(false)
  }

  const visible = useMemo(
    () =>
      rows.filter((r) => {
        if (filterPharmacist && r.pharmacist_id !== filterPharmacist) return false
        if (filterWard && r.ward_id !== Number(filterWard)) return false
        if (filterShare === 'mine' && assignments.get(r.id) !== myId) return false
        if (filterShare === 'unassigned' && assignments.has(r.id)) return false
        const st = dueStatus(r.next_due, today).level
        if (filterDue === 'due' && st === 'upcoming') return false
        if (filterDue === 'upcoming' && st !== 'upcoming') return false
        return true
      }).sort(
        (a, b) =>
          (sortBy === 'level' ? (a.wards?.level || 0) - (b.wards?.level || 0) : 0) ||
          (sortBy !== 'due' ? (a.wards?.name || '').localeCompare(b.wards?.name || '') : a.next_due.localeCompare(b.next_due)) ||
          a.nama_pasien.localeCompare(b.nama_pasien)
      ),
    [rows, filterPharmacist, filterWard, filterDue, filterShare, assignments, myId, today, sortBy]
  )

  const dueCount = useMemo(() => rows.filter((r) => dueStatus(r.next_due, today).level !== 'upcoming').length, [rows, today])
  const hasFilter = filterPharmacist || filterWard || filterDue || filterShare

  // Hanya jadwal milik sendiri yang bisa dipilih (asesmen tercatat atas nama apoteker yang login)
  // Yang bisa dipilih: bagian saya hari ini; bila jadwal belum dibagi, jadwal milik saya
  const canPick = (r) => (assignments.has(r.id) ? assignments.get(r.id) === myId : r.pharmacist_id === myId)
  const nameOf = (id) => pharmacists.find((p) => p.id === id)?.full_name || 'Apoteker'
  const canStop = (r) => r.pharmacist_id === myId || isAdmin || canPick(r)
  const selectable = visible.filter(canStop)
  const selectedCount = rows.filter((r) => selected.has(r.id) && canStop(r)).length
  const pickCount = rows.filter((r) => selected.has(r.id) && canPick(r)).length
  const dueSelectable = selectable.filter((r) => dueStatus(r.next_due, today).level !== 'upcoming')

  function toggleSelected(id) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Masukkan semua jadwal terpilih ke asesmen hari ini (status Asesmen Ulang, data klinis disalin dari asesmen terakhir),
  // lalu tutup jadwalnya (tanggal berikutnya dipilih manual). Pasien yang sudah punya asesmen hari ini tidak dibuat dobel.
  async function addSelectedToToday() {
    const targets = rows.filter((r) => selected.has(r.id) && canPick(r))
    if (targets.length === 0) return
    if (!confirm(`Masukkan ${targets.length} pasien ke asesmen hari ini (${fmtDateId(today)})?`)) return
    setBulkBusy(true)
    const esc = (t) => t.replace(/[\\%_]/g, '\\$&')
    const summary = { added: 0, existed: 0, failed: [] }

    for (const r of targets) {
      try {
        const { data: dup, error: dupErr } = await supabase
          .from('assessments')
          .select('id')
          .eq('tanggal', today)
          .eq('ward_id', r.ward_id)
          .eq('pharmacist_id', myId)
          .ilike('nama_pasien', esc(r.nama_pasien))
          .limit(1)
        if (dupErr) throw dupErr

        if (dup && dup.length > 0) {
          summary.existed += 1
        } else {
          const { data: last, error: lastErr } = await supabase
            .from('assessments')
            .select('catatan_klinis, riwayat_alergi, riwayat_obat, ada_eso, meso_dilaporkan')
            .eq('ward_id', r.ward_id)
            .ilike('nama_pasien', esc(r.nama_pasien))
            .order('tanggal', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(1)
          if (lastErr) throw lastErr
          const prev = (last && last[0]) || {}
          const { error: insErr } = await supabase.from('assessments').insert({
            tanggal: today,
            pharmacist_id: myId,
            ward_id: r.ward_id,
            nomor_kamar: r.nomor_kamar || null,
            nama_pasien: r.nama_pasien,
            catatan_klinis: prev.catatan_klinis || null,
            riwayat_alergi: prev.riwayat_alergi || null,
            riwayat_obat: prev.riwayat_obat || null,
            status: 'Asesmen Ulang',
            ada_eso: !!prev.ada_eso,
            meso_dilaporkan: !!prev.meso_dilaporkan,
          })
          if (insErr) throw insErr
          summary.added += 1
        }

        await finishSchedule(r.id, today)
      } catch (err) {
        summary.failed.push(`${r.nama_pasien}: ${err.message}`)
      }
    }

    setBulkBusy(false)
    setSelected(new Set())
    await load()

    const parts = []
    if (summary.added > 0) parts.push(`${summary.added} pasien masuk asesmen hari ini`)
    if (summary.existed > 0) parts.push(`${summary.existed} sudah ada hari ini`)
    if (summary.failed.length > 0) {
      alert('Sebagian gagal diproses:\n' + summary.failed.join('\n'))
      return
    }
    navigate('/assessments', { state: { notice: parts.join(' · ') + ' · pilih jadwal berikutnya di menu Jadwal Asesmen' } })
  }

  function startReassess(row) {
    navigate('/assessments', { state: { reassess: row } })
  }

  function startEditDate(row) {
    setEditingId(row.id)
    setEditValue(row.next_due)
  }

  async function saveDate(row) {
    if (!editValue || editValue < today) return alert('Pilih tanggal hari ini atau sesudahnya.')
    setBusyId(row.id)
    try {
      await changeDate(row.id, editValue, today)
      setEditingId(null)
      await load()
    } catch (err) {
      alert('Gagal menyimpan: ' + err.message)
    }
    setBusyId(null)
  }

  async function changeSelectedDate() {
    if (!bulkDate || bulkDate < today) return alert('Pilih tanggal hari ini atau sesudahnya.')
    setBulkBusy(true)
    const failed = []
    for (const r of rows.filter((x) => selected.has(x.id) && canPick(x))) {
      try {
        await changeDate(r.id, bulkDate, today)
      } catch (err) {
        failed.push(`${r.nama_pasien}: ${err.message}`)
      }
    }
    setBulkBusy(false)
    setSelected(new Set())
    if (failed.length) alert('Sebagian gagal diubah:\n' + failed.join('\n'))
    load()
  }

  // Nonaktifkan jadwal dan tandai pasiennya tidak perlu asesmen ulang (tidak muncul lagi di "Belum dijadwalkan")
  async function deactivate(targets) {
    if (targets.length === 0) return
    const who = targets.length === 1 ? targets[0].nama_pasien : `${targets.length} pasien`
    if (!confirm(`Nonaktifkan jadwal asesmen ulang ${who}?`)) return
    setBulkBusy(true)
    const failed = []
    for (const r of targets) {
      try {
        await stopSchedule(r.id)
        const { data, error: err } = await supabase
          .from('assessments')
          .select('id, ward_id, nama_pasien, nomor_kamar')
          .eq('ward_id', r.ward_id)
          .ilike('nama_pasien', escLike(r.nama_pasien))
          .order('tanggal', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1)
        if (err) throw err
        if (data?.[0]) await dismissPatient(data[0], myId)
      } catch (err) {
        failed.push(`${r.nama_pasien}: ${err.message}`)
      }
    }
    setBulkBusy(false)
    setSelected(new Set())
    if (failed.length) alert('Sebagian gagal dinonaktifkan:\n' + failed.join('\n'))
    load()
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

      {!loading && !error && <UnscheduledPatients activeRows={rows} wards={wards} onSaved={load} />}

      <div className="sched-filters">
        <select className="toolbar-ward" value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Urutkan jadwal">
          <option value="due">Urut tanggal</option>
          <option value="ward">Urut ruangan</option>
          <option value="level">Urut level asesmen</option>
        </select>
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
        {assignments.size > 0 && (
          <select className="toolbar-ward" value={filterShare} onChange={(e) => setFilterShare(e.target.value)} aria-label="Pembagian hari ini">
            <option value="">Semua pembagian</option>
            <option value="mine">Bagian saya hari ini</option>
            <option value="unassigned">Belum dibagi</option>
          </select>
        )}
        <Link to="/pembagian" className="btn-outline">
          Bagi jadwal hari ini
        </Link>
        {hasFilter && (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setFilterShare('')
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

      {!loading && !error && selectable.length > 0 && (
        <div className="sched-select-bar">
          <span className="muted">
            {selectedCount > 0
              ? `${selectedCount} jadwal dipilih`
              : 'Klik jadwal untuk memilih, lalu pilih tindakan'}
          </span>
          <span className="sched-select-actions">
            {dueSelectable.length > 0 && (
              <button
                type="button"
                className="link-btn"
                onClick={() => setSelected(new Set(dueSelectable.map((r) => r.id)))}
              >
                Pilih yang jatuh tempo ({dueSelectable.length})
              </button>
            )}
            <button type="button" className="link-btn" onClick={() => setSelected(new Set(selectable.map((r) => r.id)))}>
              Pilih semua ({selectable.length})
            </button>
            {selectedCount > 0 && (
              <>
                <button type="button" className="link-btn" onClick={() => setSelected(new Set())}>
                  Batal pilihan
                </button>
                {pickCount > 0 && (
                  <>
                <input type="date" value={bulkDate} min={today} onChange={(e) => setBulkDate(e.target.value)} aria-label="Tanggal baru" />
                <button type="button" className="btn-ghost" onClick={changeSelectedDate} disabled={bulkBusy || !bulkDate}>
                  Ubah tanggal
                </button>
                <button type="button" onClick={addSelectedToToday} disabled={bulkBusy}>
                  {bulkBusy ? 'Memproses…' : `Masukkan ${pickCount} ke asesmen hari ini`}
                </button>
                  </>
                )}
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => deactivate(rows.filter((r) => selected.has(r.id) && canStop(r)))}
                  disabled={bulkBusy}
                >
                  Nonaktifkan ({selectedCount})
                </button>
              </>
            )}
          </span>
        </div>
      )}

      <div className="antibiotic-list">
        {visible.map((r) => {
          const st = dueStatus(r.next_due, today)
          const canEdit = r.pharmacist_id === session?.user?.id || isAdmin
          const editing = editingId === r.id
          const isMine = canStop(r)
          const sharedTo = assignments.get(r.id)
          const isSelected = selected.has(r.id)
          return (
            <div
              key={r.id}
              className={`antibiotic-row sched-row sched-row--${st.level} ${isMine ? 'sched-row--selectable' : ''} ${isSelected ? 'is-selected' : ''}`}
              onClick={isMine && !editing ? () => toggleSelected(r.id) : undefined}
            >
              <div className="antibiotic-row-top">
                {isMine && (
                  <input
                    type="checkbox"
                    className="sched-check"
                    checked={isSelected}
                    onChange={() => toggleSelected(r.id)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={`Pilih ${r.nama_pasien}`}
                  />
                )}
                <div className="antibiotic-row-main">
                  <strong>{r.nama_pasien}</strong>
                  <span className="muted">
                    {' '}
                    · {r.wards?.name}
                    {r.wards ? ` · L${r.wards.level}` : ''}
                    {r.nomor_kamar ? ` · Kamar ${r.nomor_kamar}` : ''}
                  </span>
                  <p className="muted">
                    {r.profiles?.full_name || 'Apoteker'} · jadwal {fmtDateId(r.next_due)}
                    {r.last_done ? ` · terakhir ${fmtDateId(r.last_done)}` : ''}
                  </p>
                  {sharedTo && (
                    <p className="sched-shared">
                      Bagian hari ini: <strong>{nameOf(sharedTo)}{sharedTo === myId ? ' (saya)' : ''}</strong>
                    </p>
                  )}
                </div>
                <div className="antibiotic-row-side">
                  <span className={`badge sched-badge sched-badge--${st.level}`}>{st.label}</span>
                </div>
              </div>

              {canEdit && (
                <div className="sched-actions" onClick={(e) => e.stopPropagation()}>
                  {editing ? (
                    <>
                      <input type="date" value={editValue} min={today} onChange={(e) => setEditValue(e.target.value)} aria-label="Tanggal asesmen ulang" />
                      <button type="button" onClick={() => saveDate(r)} disabled={busyId === r.id}>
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
                      <button type="button" className="link-btn" onClick={() => startEditDate(r)}>
                        Ubah tanggal
                      </button>
                      <button type="button" className="link-btn link-btn--danger" onClick={() => deactivate([r])} disabled={bulkBusy}>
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
