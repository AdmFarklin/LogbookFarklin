import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import { addDays, fmtDateId } from '../lib/reassessment'
import { dismissPatient, patientKey, setSchedule } from '../lib/schedule'

const LOOKBACK_DAYS = 7

/**
 * Pasien saya (asesmen 7 hari terakhir, belum pulang) yang belum punya jadwal asesmen ulang.
 * Apoteker mencentang pasien, memilih tanggal di kalender, lalu menyimpan.
 */
export default function UnscheduledPatients({ activeRows, wards, onSaved }) {
  const { session } = useAuth()
  const myId = session?.user?.id
  const today = todayLocal()
  const [items, setItems] = useState([])
  const [selected, setSelected] = useState(() => new Set())
  const [sort, setSort] = useState('ward')
  const [level, setLevel] = useState('')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const all = []
    for (let from = 0; ; from += 1000) {
      const { data, error: err } = await supabase
        .from('assessments')
        .select('id, tanggal, ward_id, nama_pasien, nomor_kamar, status, pharmacist_id, created_at')
        .gte('tanggal', addDays(today, -LOOKBACK_DAYS))
        .order('tanggal', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, from + 999)
      if (err) return setError('Daftar pasien belum bisa dimuat: ' + err.message)
      all.push(...data)
      if (data.length < 1000) break
    }
    // Jadwal nonaktif (dinonaktifkan atau "tidak perlu asesmen ulang")
    const { data: off, error: offErr } = await supabase
      .from('reassessment_schedules')
      .select('ward_id, nama_pasien, last_done, updated_at')
      .eq('is_active', false)
      .gte('updated_at', addDays(today, -LOOKBACK_DAYS - 1))
      .order('updated_at', { ascending: false })
      .limit(1000)
    if (offErr) return setError('Daftar pasien belum bisa dimuat: ' + offErr.message)
    const latest = new Map() // asesmen terbaru tiap pasien
    for (const a of all) {
      const key = patientKey(a.ward_id, a.nama_pasien)
      if (!latest.has(key)) latest.set(key, a)
    }
    setError('')
    // Disembunyikan bila jadwalnya dinonaktifkan setelah asesmen terakhir. Jadwal yang tertutup karena
    // asesmen ulang selesai (last_done = tanggal asesmen) tetap dimunculkan agar bisa dijadwalkan lagi.
    const stopped = (a) =>
      off.some(
        (r) =>
          patientKey(r.ward_id, r.nama_pasien) === patientKey(a.ward_id, a.nama_pasien) &&
          Date.parse(r.updated_at) >= Date.parse(a.created_at) &&
          !(r.last_done && r.last_done >= a.tanggal)
      )
    setItems([...latest.values()].filter((a) => a.pharmacist_id === myId && a.status !== 'Pulang' && !stopped(a)))
  }

  // Muat ulang juga setiap jadwal aktif berubah
  useEffect(() => {
    load()
  }, [activeRows])

  const wardById = useMemo(() => new Map(wards.map((w) => [w.id, w])), [wards])
  const pending = useMemo(() => {
    const scheduled = new Set(activeRows.map((r) => patientKey(r.ward_id, r.nama_pasien)))
    const name = (a) => wardById.get(a.ward_id)?.name || ''
    const lvl = (a) => wardById.get(a.ward_id)?.level || 0
    return items
      .filter((a) => !scheduled.has(patientKey(a.ward_id, a.nama_pasien)))
      .sort(
        (a, b) =>
          (sort === 'level' ? lvl(a) - lvl(b) : 0) ||
          name(a).localeCompare(name(b)) ||
          a.nama_pasien.localeCompare(b.nama_pasien)
      )
  }, [items, activeRows, wardById, sort])
  const visible = pending.filter((a) => !level || String(wardById.get(a.ward_id)?.level) === level)
  const picked = visible.filter((a) => selected.has(a.id))

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function run(action) {
    setBusy(true)
    const failed = []
    for (const a of picked) {
      try {
        await action(a)
      } catch (err) {
        failed.push(`${a.nama_pasien}: ${err.message}`)
      }
    }
    setBusy(false)
    setSelected(new Set())
    if (failed.length) alert('Sebagian gagal diproses:\n' + failed.join('\n'))
    await load()
    onSaved()
  }

  function schedule() {
    if (!date || date < today) return alert('Pilih tanggal asesmen ulang (hari ini atau sesudahnya).')
    run((a) => setSchedule({ wardId: a.ward_id, nama: a.nama_pasien, kamar: a.nomor_kamar, assessmentId: a.id, date, myId, today }))
  }

  function dismiss() {
    if (!confirm(`${picked.length} pasien tidak perlu asesmen ulang?`)) return
    run((a) => dismissPatient(a, myId))
  }

  if (error) return <p className="form-error">{error}</p>
  if (pending.length === 0) return null

  return (
    <div className="dist-box">
      <h3 className="dist-title">Belum dijadwalkan ({pending.length} pasien)</h3>
      <p className="abx-hint">Pasien Anda dalam {LOOKBACK_DAYS} hari terakhir. Centang, pilih tanggal, lalu jadwalkan.</p>
      <div className="sched-filters">
        <select className="toolbar-ward" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Urutkan">
          <option value="ward">Urut ruangan</option>
          <option value="level">Urut level asesmen</option>
        </select>
        <select
          className="toolbar-ward"
          value={level}
          onChange={(e) => {
            setLevel(e.target.value)
            setSelected(new Set())
          }}
          aria-label="Level asesmen"
        >
          <option value="">Semua level</option>
          <option value="1">Level 1</option>
          <option value="2">Level 2</option>
          <option value="3">Level 3</option>
        </select>
      </div>
      <label className="check-row">
        <input
          type="checkbox"
          checked={visible.length > 0 && picked.length === visible.length}
          onChange={(e) => setSelected(new Set(e.target.checked ? visible.map((a) => a.id) : []))}
        />
        Pilih semua ({visible.length})
      </label>
      {visible.map((a) => (
        <label key={a.id} className="check-row">
          <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
          <span>
            {a.nama_pasien}
            <span className="muted">
              {' '}
              · {wardById.get(a.ward_id)?.name} · L{wardById.get(a.ward_id)?.level}
              {a.nomor_kamar ? ` · Kamar ${a.nomor_kamar}` : ''} · asesmen {fmtDateId(a.tanggal)}
            </span>
          </span>
        </label>
      ))}
      {picked.length > 0 && (
        <div className="sched-filters">
          <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} aria-label="Tanggal asesmen ulang" />
          <button type="button" onClick={schedule} disabled={busy || !date}>
            {busy ? 'Menyimpan…' : `Jadwalkan ${picked.length} pasien`}
          </button>
          <button type="button" className="btn-ghost" onClick={dismiss} disabled={busy}>
            Tidak perlu asesmen ulang
          </button>
        </div>
      )}
    </div>
  )
}
