import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import { distributePatients } from '../lib/distribution'
import { parsePatientLines, normName } from '../lib/newPatients'
import { addDays, defaultIntervalForLevel, fmtDateId, parseInterval, MAX_INTERVAL_DAYS } from '../lib/reassessment'
import { cleanName } from '../lib/rekap'

const REASON_LABEL = { own: 'Ruangan sendiri', overflow: 'Limpahan', nopj: 'Ruangan tanpa PJ bertugas', manual: 'Diatur manual' }
const esc = (t) => t.replace(/[\\%_]/g, '\\$&')

/**
 * Pembagian pasien baru:
 * 1) semua apoteker menginput nama pasien per ruangan (banyak sekaligus),
 * 2) antrean dibagi ke apoteker yang bertugas (prioritas ruangan PJ, sisanya dilimpahkan),
 * 3) tiap apoteker memasukkan bagiannya ke asesmen hari ini; jadwal asesmen ulang dibuat otomatis
 *    menurut level ruangan dan bisa diubah per pasien.
 */
export default function NewPatientDistribution() {
  const { session, isAdmin } = useAuth()
  const myId = session?.user?.id
  const navigate = useNavigate()
  const today = todayLocal()

  const [date, setDate] = useState(today)
  const [wards, setWards] = useState([])
  const [profiles, setProfiles] = useState([])
  const [activeIds, setActiveIds] = useState(null)
  const [wardOwners, setWardOwners] = useState([])
  const [queue, setQueue] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [wardId, setWardId] = useState(null)
  const [text, setText] = useState('')
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')

  const [onDuty, setOnDuty] = useState(() => new Set())
  const [draft, setDraft] = useState(null)
  const [quota, setQuota] = useState(new Map())
  const [saving, setSaving] = useState(false)

  const [skip, setSkip] = useState(() => new Set())
  const [schedOpt, setSchedOpt] = useState({}) // id -> { aktif, interval }
  const [processing, setProcessing] = useState(false)

  useEffect(() => {
    supabase.from('wards').select('id, name, level, is_active').order('level').order('name').then(({ data }) => setWards(data || []))
    supabase.from('profiles').select('id, full_name').order('full_name').then(({ data }) => setProfiles(data || []))
    supabase.rpc('active_pharmacists').then(({ data, error: err }) => setActiveIds(err ? null : new Set((data || []).map((d) => d.id))))
    supabase.from('ward_assignments').select('ward_id, pharmacist_id').then(({ data }) => setWardOwners(data || []))
  }, [])

  useEffect(() => {
    loadQueue()
    setDraft(null)
    setSkip(new Set())
  }, [date])

  async function loadQueue() {
    setLoading(true)
    const { data, error: err } = await supabase
      .from('new_patient_queue')
      .select('*')
      .eq('tanggal', date)
      .order('created_at', { ascending: true })
    if (err) {
      setError('Antrean pasien baru belum bisa dimuat. Pastikan migrasi update_pembagian_pasien_baru.sql sudah dijalankan.')
      setQueue([])
    } else {
      setError('')
      setQueue(data || [])
    }
    setLoading(false)
  }

  const wardById = useMemo(() => new Map(wards.map((w) => [w.id, w])), [wards])
  const nameOf = (id) => cleanName(profiles.find((p) => p.id === id)?.full_name)
  const activeWards = wards.filter((w) => w.is_active !== false)
  const candidates = (activeIds ? profiles.filter((p) => activeIds.has(p.id)) : profiles)
  const ownerMap = useMemo(() => {
    const m = new Map()
    for (const o of wardOwners) {
      if (!m.has(o.ward_id)) m.set(o.ward_id, [])
      m.get(o.ward_id).push(o.pharmacist_id)
    }
    return m
  }, [wardOwners])

  const waiting = queue.filter((q) => q.status === 'menunggu')
  const countByWard = useMemo(() => {
    const m = new Map()
    for (const q of queue) m.set(q.ward_id, (m.get(q.ward_id) || 0) + 1)
    return m
  }, [queue])
  const parsed = useMemo(() => parsePatientLines(text), [text])

  // ---------- 1. input ----------
  async function addPatients() {
    setNotice('')
    if (!wardId) return setNotice('Pilih ruangan asal dulu.')
    if (parsed.items.length === 0) return setNotice('Ketik atau tempel minimal satu nama pasien.')
    const existing = new Set(queue.filter((q) => q.ward_id === wardId).map((q) => normName(q.nama_pasien)))
    const fresh = parsed.items.filter((p) => !existing.has(normName(p.nama)))
    const dupExisting = parsed.items.length - fresh.length
    if (fresh.length === 0) return setNotice(`Semua nama sudah ada di antrean ruangan ini (${dupExisting}).`)
    setAdding(true)
    const { error: err } = await supabase.from('new_patient_queue').insert(
      fresh.map((p) => ({ tanggal: date, ward_id: wardId, nama_pasien: p.nama, nomor_kamar: p.kamar, created_by: myId }))
    )
    setAdding(false)
    if (err) return setNotice('Gagal menambahkan: ' + err.message)
    setText('')
    setDraft(null)
    const skipped = dupExisting + parsed.duplicates
    setNotice(`${fresh.length} pasien ditambahkan ke ${wardById.get(wardId)?.name}${skipped ? ` (${skipped} nama ganda dilewati)` : ''}.`)
    loadQueue()
  }

  async function removeItem(q) {
    if (!confirm(`Hapus ${q.nama_pasien} dari antrean?`)) return
    const { error: err } = await supabase.from('new_patient_queue').delete().eq('id', q.id)
    if (err) alert('Gagal menghapus: ' + err.message)
    else {
      setDraft(null)
      loadQueue()
    }
  }

  // ---------- 2. pembagian ----------
  function toggleDuty(id) {
    setOnDuty((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setDraft(null)
  }

  const dutyIds = candidates.filter((p) => onDuty.has(p.id)).map((p) => p.id)

  function compute() {
    setNotice('')
    if (dutyIds.length === 0) return setNotice('Pilih minimal satu apoteker yang bertugas.')
    if (waiting.length === 0) return setNotice('Tidak ada pasien yang menunggu untuk dibagi.')
    const res = distributePatients({
      patients: waiting.map((q) => ({ id: q.id, ward_id: q.ward_id, next_due: q.created_at })),
      pharmacistIds: dutyIds,
      wardOwners: ownerMap,
    })
    setDraft(res.assignments)
    setQuota(res.quota)
  }

  function moveTo(id, pharmacistId) {
    setDraft((prev) => {
      const next = new Map(prev)
      next.set(id, { pharmacistId, reason: 'manual' })
      return next
    })
  }

  async function saveDraft() {
    if (!draft) return
    setSaving(true)
    const byPharm = new Map()
    for (const [id, v] of draft) {
      if (!byPharm.has(v.pharmacistId)) byPharm.set(v.pharmacistId, [])
      byPharm.get(v.pharmacistId).push(id)
    }
    for (const [pid, ids] of byPharm) {
      const { error: err } = await supabase.from('new_patient_queue').update({ assigned_to: pid }).in('id', ids)
      if (err) {
        setSaving(false)
        return setNotice('Gagal menyimpan pembagian: ' + err.message)
      }
    }
    setSaving(false)
    setDraft(null)
    setNotice(`Pembagian tersimpan untuk ${draft.size} pasien.`)
    loadQueue()
  }

  const groups = useMemo(() => {
    if (!draft) return []
    return dutyIds.map((id) => ({ id, items: waiting.filter((q) => draft.get(q.id)?.pharmacistId === id) }))
  }, [draft, dutyIds.join(','), queue])

  // ---------- 3. bagian saya ----------
  const mine = queue.filter((q) => q.assigned_to === myId && q.status === 'menunggu')
  const optOf = (id) => schedOpt[id] || { aktif: true, interval: '' }
  const intervalOf = (q) => {
    const o = optOf(q.id)
    return o.interval !== '' ? o.interval : String(defaultIntervalForLevel(wardById.get(q.ward_id)?.level))
  }
  const setOpt = (id, patch) => setSchedOpt((prev) => ({ ...prev, [id]: { ...optOf(id), ...patch } }))
  const toggleSkip = (id) =>
    setSkip((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const targets = mine.filter((q) => !skip.has(q.id))

  async function processMine() {
    if (targets.length === 0) return
    for (const q of targets) {
      if (optOf(q.id).aktif && !parseInterval(intervalOf(q))) {
        alert(`Interval asesmen ulang ${q.nama_pasien} harus bilangan bulat 1–${MAX_INTERVAL_DAYS} hari.`)
        return
      }
    }
    if (!confirm(`Masukkan ${targets.length} pasien baru ke asesmen tanggal ${fmtDateId(date)}?`)) return
    setProcessing(true)
    const summary = { added: 0, existed: 0, scheduled: 0, failed: [] }

    for (const q of targets) {
      try {
        const { data: dup, error: dupErr } = await supabase
          .from('assessments')
          .select('id')
          .eq('tanggal', date)
          .eq('ward_id', q.ward_id)
          .eq('pharmacist_id', myId)
          .ilike('nama_pasien', esc(q.nama_pasien))
          .limit(1)
        if (dupErr) throw dupErr

        let assessmentId
        if (dup && dup.length > 0) {
          assessmentId = dup[0].id
          summary.existed += 1
        } else {
          const { data: ins, error: insErr } = await supabase
            .from('assessments')
            .insert({
              tanggal: date,
              pharmacist_id: myId,
              ward_id: q.ward_id,
              nomor_kamar: q.nomor_kamar || null,
              nama_pasien: q.nama_pasien,
              status: 'Asesmen Baru',
            })
            .select('id')
            .single()
          if (insErr) throw insErr
          assessmentId = ins.id
          summary.added += 1
        }

        const opt = optOf(q.id)
        if (opt.aktif) {
          const { data: ex, error: exErr } = await supabase
            .from('reassessment_schedules')
            .select('id')
            .eq('is_active', true)
            .eq('ward_id', q.ward_id)
            .ilike('nama_pasien', esc(q.nama_pasien))
            .limit(1)
          if (exErr) throw exErr
          if (!ex || ex.length === 0) {
            const interval = parseInterval(intervalOf(q))
            const { error: schErr } = await supabase.from('reassessment_schedules').insert({
              assessment_id: assessmentId,
              pharmacist_id: myId,
              ward_id: q.ward_id,
              nama_pasien: q.nama_pasien,
              nomor_kamar: q.nomor_kamar || null,
              interval_hari: interval,
              next_due: addDays(date, interval),
            })
            if (schErr) throw schErr
            summary.scheduled += 1
          }
        }

        const { error: updErr } = await supabase.from('new_patient_queue').update({ status: 'selesai', assessment_id: assessmentId }).eq('id', q.id)
        if (updErr) throw updErr
      } catch (err) {
        summary.failed.push(`${q.nama_pasien}: ${err.message}`)
      }
    }

    setProcessing(false)
    await loadQueue()
    const parts = []
    if (summary.added) parts.push(`${summary.added} pasien baru masuk asesmen`)
    if (summary.existed) parts.push(`${summary.existed} sudah ada`)
    if (summary.scheduled) parts.push(`${summary.scheduled} dijadwalkan asesmen ulang`)
    if (summary.failed.length > 0) {
      alert('Sebagian gagal diproses:\n' + summary.failed.join('\n'))
      return
    }
    navigate('/assessments', { state: { notice: parts.join(' · ') } })
  }

  // ---------- tampilan ----------
  const queueByWard = useMemo(() => {
    const m = new Map()
    for (const q of queue) {
      if (!m.has(q.ward_id)) m.set(q.ward_id, [])
      m.get(q.ward_id).push(q)
    }
    return [...m.entries()].sort((a, b) => (wardById.get(a[0])?.name || '').localeCompare(wardById.get(b[0])?.name || ''))
  }, [queue, wardById])

  return (
    <>
      <section className="panel">
        <div className="rk-head">
          <h2>1. Input pasien baru</h2>
          <label className="np-date">
            Tanggal
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
        </div>
        <p className="abx-hint">Klik ruangan asal, lalu ketik atau tempel semua nama pasiennya (satu nama per baris). Nomor kamar tidak perlu diisi; apoteker mengisinya saat melakukan asesmen.</p>
        <div className="np-chips" role="group" aria-label="Ruangan asal">
          {activeWards.map((w) => (
            <button key={w.id} type="button" className={`np-chip ${wardId === w.id ? 'is-on' : ''}`} onClick={() => setWardId(w.id)}>
              {w.name}
              {countByWard.get(w.id) ? <span className="np-chip-count">{countByWard.get(w.id)}</span> : null}
            </button>
          ))}
        </div>
        <textarea
          className="np-text"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={wardId ? `Nama pasien ${wardById.get(wardId)?.name}, satu per baris\nmis. TN. BUDI SANTOSO` : 'Pilih ruangan di atas dulu'}
          disabled={!wardId}
        />
        <div className="np-add-row">
          <span className="muted">
            {parsed.items.length > 0 ? `${parsed.items.length} nama terbaca${parsed.duplicates ? `, ${parsed.duplicates} ganda dibuang` : ''}` : ' '}
          </span>
          <button type="button" onClick={addPatients} disabled={adding || !wardId || parsed.items.length === 0}>
            {adding ? 'Menambahkan…' : `Tambahkan ${parsed.items.length || ''} pasien`}
          </button>
        </div>
        {notice && <p className="abx-hint np-notice">{notice}</p>}
      </section>

      <section className="panel">
        <h2>
          Antrean pasien baru · {fmtDateId(date)}
          <span className="muted sched-count"> · {queue.length} pasien, {waiting.length} menunggu</span>
        </h2>
        {loading && <p>Memuat…</p>}
        {error && <p className="form-error">{error}</p>}
        {!loading && !error && queue.length === 0 && (
          <div className="empty-box">
            <p>Belum ada pasien baru yang diinput untuk tanggal ini.</p>
          </div>
        )}
        <div className="np-queue">
          {queueByWard.map(([wid, items]) => (
            <div key={wid} className="np-ward">
              <div className="np-ward-head">
                <strong>{wardById.get(wid)?.name || 'Ruangan'}</strong>
                <span className="muted">{items.length} pasien</span>
              </div>
              {items.map((q) => (
                <div key={q.id} className={`np-item ${q.status === 'selesai' ? 'is-done' : ''}`}>
                  <span>
                    {q.nama_pasien}
                    {q.nomor_kamar ? <span className="muted"> · kamar {q.nomor_kamar}</span> : null}
                  </span>
                  <span className="np-item-side">
                    {q.status === 'selesai' ? (
                      <span className="chip">Sudah diasesmen</span>
                    ) : q.assigned_to ? (
                      <span className="chip">Bagian: {nameOf(q.assigned_to)}</span>
                    ) : (
                      <span className="muted">Belum dibagi</span>
                    )}
                    {q.status !== 'selesai' && (q.created_by === myId || isAdmin) && (
                      <button type="button" className="link-btn link-btn--danger" onClick={() => removeItem(q)} aria-label={`Hapus ${q.nama_pasien}`}>
                        Hapus
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>2. Bagi ke apoteker</h2>
        <p className="abx-hint">
          Penanggung jawab ruangan diatur admin di halaman Admin. Pasien di ruangan PJ diprioritaskan ke apotekernya, kelebihan dilimpahkan ke apoteker yang masih kurang. Hasil bisa disesuaikan manual.
        </p>
        <strong>Apoteker bertugas</strong>
        <div className="dist-duty">
          {candidates.map((p) => (
            <label key={p.id} className="check-row">
              <input type="checkbox" checked={onDuty.has(p.id)} onChange={() => toggleDuty(p.id)} />
              {cleanName(p.full_name)}
              {p.id === myId ? ' (saya)' : ''}
            </label>
          ))}
        </div>
        <button type="button" onClick={compute} disabled={waiting.length === 0}>
          Hitung pembagian ({waiting.length} pasien)
        </button>

        {draft && (
          <div className="dist-result np-result">
            {groups.map((g) => (
              <div key={g.id} className="dist-group">
                <div className="dist-group-head">
                  <span>
                    <strong>{nameOf(g.id)}</strong>
                    <span className="muted">
                      {' '}
                      · {g.items.length} pasien{quota.has(g.id) ? ` (kuota ${quota.get(g.id)})` : ''}
                    </span>
                  </span>
                </div>
                {g.items.length === 0 && <p className="muted">Tidak ada pasien.</p>}
                {g.items.map((q) => {
                  const d = draft.get(q.id)
                  return (
                    <div key={q.id} className="dist-patient">
                      <span>
                        {q.nama_pasien} <span className="muted">· {wardById.get(q.ward_id)?.name}</span>
                      </span>
                      <span className="dist-patient-side">
                        <span className={`chip dist-reason dist-reason--${d.reason}`}>{REASON_LABEL[d.reason]}</span>
                        <select value={d.pharmacistId} onChange={(e) => moveTo(q.id, e.target.value)} aria-label={`Pindahkan ${q.nama_pasien}`}>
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
            ))}
            <div className="form-actions">
              <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>
                Batal
              </button>
              <button type="button" onClick={saveDraft} disabled={saving}>
                {saving ? 'Menyimpan…' : 'Simpan pembagian'}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>
          3. Bagian saya
          <span className="muted sched-count"> · {mine.length} pasien menunggu</span>
        </h2>
        {mine.length === 0 ? (
          <div className="empty-box">
            <p>Belum ada pasien baru yang dibagikan ke Anda untuk tanggal ini.</p>
          </div>
        ) : (
          <>
            <p className="abx-hint">Jadwal asesmen ulang dibuat otomatis menurut level ruangan (level 1 dan 2 tiap 3 hari, level 3 tiap hari). Bisa diubah atau dimatikan per pasien.</p>
            <div className="np-mine">
              {mine.map((q) => {
                const o = optOf(q.id)
                const w = wardById.get(q.ward_id)
                return (
                  <div key={q.id} className={`np-mine-row ${skip.has(q.id) ? 'is-skip' : ''}`}>
                    <label className="check-row np-mine-name">
                      <input type="checkbox" checked={!skip.has(q.id)} onChange={() => toggleSkip(q.id)} />
                      <span>
                        <strong>{q.nama_pasien}</strong>
                        <span className="muted">
                          {' '}
                          · {w?.name}
                          {w ? ` · L${w.level}` : ''}
                          {q.nomor_kamar ? ` · kamar ${q.nomor_kamar}` : ''}
                        </span>
                      </span>
                    </label>
                    <span className="np-sched">
                      <label className="check-row">
                        <input type="checkbox" checked={o.aktif} onChange={(e) => setOpt(q.id, { aktif: e.target.checked })} />
                        Asesmen ulang tiap
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={MAX_INTERVAL_DAYS}
                        value={intervalOf(q)}
                        disabled={!o.aktif}
                        onChange={(e) => setOpt(q.id, { interval: e.target.value })}
                        aria-label={`Interval asesmen ulang ${q.nama_pasien}`}
                      />
                      hari
                    </span>
                  </div>
                )
              })}
            </div>
            <div className="form-actions">
              <button type="button" onClick={processMine} disabled={processing || targets.length === 0}>
                {processing ? 'Memproses…' : `Masukkan ${targets.length} ke asesmen ${date === today ? 'hari ini' : fmtDateId(date)}`}
              </button>
            </div>
          </>
        )}
      </section>
    </>
  )
}
