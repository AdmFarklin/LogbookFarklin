import { useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import PageHero, { StatCard, Icons } from './PageHero'

const PAGE_SIZE = 50
const STATUS_PENANYA = ['Dokter', 'Perawat', 'Apoteker', 'Tenaga kesehatan lain', 'Pasien', 'Keluarga pasien', 'Lainnya']
const WAKTU_JAWAB = ['Kurang dari 24 jam', 'Lebih dari 24 jam']
const PERIOD_OPTIONS = [
  { value: 'date', label: 'Tanggal tertentu' },
  { value: 'range', label: 'Rentang tanggal' },
  { value: 'all', label: 'Semua tanggal' },
]

function fmtDateId(iso) {
  const [y, m, d] = String(iso).split('-')
  return `${d}/${m}/${y}`
}

function emptyForm(tanggal) {
  return {
    tanggal,
    nama_penanya: '',
    status_penanya: 'Dokter',
    pertanyaan: '',
    jawaban: '',
    pustaka: '',
    waktu_jawab: 'Kurang dari 24 jam',
    checklist: true,
  }
}

/**
 * Logbook PIO (Pelayanan Informasi Obat).
 * mode="mine" -> PIO milik akun yang login (bisa tambah baru).
 * mode="all"  -> PIO semua apoteker.
 */
export default function PioView({ mode = 'mine' }) {
  const { session, isAdmin } = useAuth()
  const todayStr = todayLocal()
  const isMine = mode === 'mine'

  const [rows, setRows] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [doneCount, setDoneCount] = useState(0)
  const [period, setPeriod] = useState('date')
  const [filterDate, setFilterDate] = useState(todayStr)
  const [rangeFrom, setRangeFrom] = useState(todayStr)
  const [rangeTo, setRangeTo] = useState(todayStr)
  const [filterStatus, setFilterStatus] = useState('')
  const [filterPharmacist, setFilterPharmacist] = useState('')
  const [pharmacists, setPharmacists] = useState([])
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState(emptyForm(todayStr))
  const [editingId, setEditingId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const requestRef = useRef(0)

  useEffect(() => {
    if (isMine) return
    supabase
      .from('profiles')
      .select('id, full_name')
      .order('full_name')
      .then(({ data }) => setPharmacists(data || []))
  }, [isMine])

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    loadRows(PAGE_SIZE)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, filterDate, rangeFrom, rangeTo, filterStatus, filterPharmacist, debouncedSearch, mode])

  useEffect(() => {
    if (!toast) return undefined
    const t = setTimeout(() => setToast(null), 2000)
    return () => clearTimeout(t)
  }, [toast])

  function applyFilters(query) {
    if (period === 'date') query = query.eq('tanggal', filterDate)
    if (period === 'range') {
      const from = rangeFrom <= rangeTo ? rangeFrom : rangeTo
      const to = rangeFrom <= rangeTo ? rangeTo : rangeFrom
      query = query.gte('tanggal', from).lte('tanggal', to)
    }
    if (filterStatus) query = query.eq('status_penanya', filterStatus)
    if (isMine) query = query.eq('pharmacist_id', session.user.id)
    else if (filterPharmacist) query = query.eq('pharmacist_id', filterPharmacist)
    if (debouncedSearch) {
      const term = debouncedSearch.replace(/[,()]/g, ' ').replace(/[\\%_]/g, '\\$&')
      query = query.or(`nama_penanya.ilike.%${term}%,pertanyaan.ilike.%${term}%`)
    }
    return query
  }

  async function loadRows(nextLimit = limit) {
    const reqId = ++requestRef.current
    if (nextLimit > PAGE_SIZE) setLoadingMore(true)
    else setLoading(true)

    const [dataRes, doneRes] = await Promise.all([
      applyFilters(supabase.from('pio_records').select('*, profiles(full_name)', { count: 'exact' }))
        .order('tanggal', { ascending: false })
        .order('created_at', { ascending: false })
        .range(0, nextLimit - 1),
      applyFilters(supabase.from('pio_records').select('id', { count: 'exact', head: true })).eq('checklist', true),
    ])
    if (reqId !== requestRef.current) return
    if (dataRes.error) {
      setLoadError(
        'Gagal memuat data PIO: ' +
          dataRes.error.message +
          ' (pastikan SQL update_desember_2026.sql sudah dijalankan di Supabase).'
      )
      setRows([])
      setTotalCount(0)
    } else {
      setLoadError('')
      setRows(dataRes.data || [])
      setTotalCount(dataRes.count ?? 0)
      setDoneCount(doneRes.count ?? 0)
      setLimit(nextLimit)
    }
    setLoading(false)
    setLoadingMore(false)
  }

  function startNew() {
    setEditingId(null)
    setForm(emptyForm(period === 'date' ? filterDate : todayStr))
    setError('')
    setShowForm(true)
  }

  function startEdit(row) {
    setEditingId(row.id)
    setForm({
      tanggal: row.tanggal,
      nama_penanya: row.nama_penanya,
      status_penanya: row.status_penanya,
      pertanyaan: row.pertanyaan,
      jawaban: row.jawaban || '',
      pustaka: row.pustaka || '',
      waktu_jawab: row.waktu_jawab,
      checklist: !!row.checklist,
    })
    setError('')
    setShowForm(true)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const payload = {
      ...form,
      nama_penanya: form.nama_penanya.trim(),
      pertanyaan: form.pertanyaan.trim(),
      jawaban: form.jawaban.trim() || null,
      pustaka: form.pustaka.trim() || null,
    }
    const result = editingId
      ? await supabase.from('pio_records').update(payload).eq('id', editingId)
      : await supabase.from('pio_records').insert({ ...payload, pharmacist_id: session.user.id })
    setSaving(false)
    if (result.error) {
      setError('Gagal menyimpan: ' + result.error.message)
      return
    }
    setShowForm(false)
    setToast({ id: Date.now(), message: editingId ? 'PIO diperbarui' : 'PIO disimpan' })
    loadRows(PAGE_SIZE)
  }

  async function handleDelete(id) {
    if (!confirm('Hapus catatan PIO ini?')) return
    const { error } = await supabase.from('pio_records').delete().eq('id', id)
    if (error) alert('Gagal menghapus: ' + error.message)
    else {
      setToast({ id: Date.now(), message: 'PIO dihapus' })
      loadRows(PAGE_SIZE)
    }
  }

  const periodLabel =
    period === 'date'
      ? fmtDateId(filterDate)
      : period === 'range'
      ? `${fmtDateId(rangeFrom <= rangeTo ? rangeFrom : rangeTo)} – ${fmtDateId(rangeFrom <= rangeTo ? rangeTo : rangeFrom)}`
      : 'Semua tanggal'
  const hasMore = rows.length < totalCount
  const fmtStamp = (iso) => (iso ? new Date(iso).toLocaleString('id-ID') : '')

  return (
    <>
      <PageHero
        wide
        title={isMine ? 'PIO Saya' : 'Semua PIO'}
        subtitle={
          isMine
            ? 'Pelayanan Informasi Obat — catatan pertanyaan dan jawaban (milik saya)'
            : 'Pelayanan Informasi Obat — catatan dari seluruh apoteker klinis'
        }
        tabs={[
          { to: '/pio', label: 'PIO Saya', end: true },
          { to: '/pio/all', label: 'Semua PIO' },
        ]}
        action={isMine ? <button onClick={startNew}>+ PIO baru</button> : null}
      />

      <div className="page page--wide page-body">
        <div className="stats-row no-print">
          <StatCard icon={Icons.pill} tone="teal" value={loading ? '—' : totalCount} label={`Layanan PIO · ${periodLabel}`} />
          <StatCard icon={Icons.report} tone="violet" value={loading ? '—' : doneCount} label="Sudah dichecklist" />
        </div>

        <div className="toolbar no-print">
          <label className="toolbar-search">
            {Icons.search}
            <input
              type="text"
              placeholder="Cari nama penanya / pertanyaan…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select className="toolbar-period" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Periode">
            {PERIOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {period === 'date' && (
            <input type="date" className="toolbar-date" value={filterDate} onChange={(e) => setFilterDate(e.target.value)} />
          )}
          {period === 'range' && (
            <>
              <input type="date" className="toolbar-date" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} aria-label="Dari tanggal" />
              <span className="toolbar-time">s/d</span>
              <input type="date" className="toolbar-date" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} aria-label="Sampai tanggal" />
            </>
          )}
          <select className="toolbar-ward" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} aria-label="Status penanya">
            <option value="">Semua penanya</option>
            {STATUS_PENANYA.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          {!isMine && (
            <select className="toolbar-ward" value={filterPharmacist} onChange={(e) => setFilterPharmacist(e.target.value)} aria-label="Apoteker">
              <option value="">Semua apoteker</option>
              {pharmacists.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="btn-outline" onClick={() => loadRows(PAGE_SIZE)} disabled={loading}>
            {Icons.refresh} Muat ulang
          </button>
        </div>

        {showForm && (
          <form className="panel-form no-print" onSubmit={handleSubmit}>
            <div className="form-section-title" role="heading" aria-level={3}>
              Penanya
            </div>
            <div className="form-grid">
              <label>
                Tanggal PIO
                <input type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} required />
              </label>
              <label>
                Nama penanya
                <input value={form.nama_penanya} onChange={(e) => setForm({ ...form, nama_penanya: e.target.value })} required />
              </label>
              <label>
                Status penanya
                <select value={form.status_penanya} onChange={(e) => setForm({ ...form, status_penanya: e.target.value })}>
                  {STATUS_PENANYA.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Waktu jawab
                <select value={form.waktu_jawab} onChange={(e) => setForm({ ...form, waktu_jawab: e.target.value })}>
                  {WAKTU_JAWAB.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="form-section-title" role="heading" aria-level={3}>
              Pertanyaan &amp; Jawaban
            </div>
            <label>
              Pertanyaan
              <textarea rows={3} value={form.pertanyaan} onChange={(e) => setForm({ ...form, pertanyaan: e.target.value })} required />
            </label>
            <label>
              Jawaban
              <textarea rows={4} value={form.jawaban} onChange={(e) => setForm({ ...form, jawaban: e.target.value })} />
            </label>
            <label>
              Pustaka
              <textarea rows={2} value={form.pustaka} onChange={(e) => setForm({ ...form, pustaka: e.target.value })} placeholder="mis. Drug Information Handbook, PIONAS, jurnal…" />
            </label>
            <label className="check-row">
              <input type="checkbox" checked={form.checklist} onChange={(e) => setForm({ ...form, checklist: e.target.checked })} />
              Checklist — pertanyaan sudah dijawab (dihitung di rekap Excel)
            </label>

            {error && <p className="form-error">{error}</p>}
            <div className="form-actions">
              <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>
                Batal
              </button>
              <button type="submit" disabled={saving}>
                {saving ? 'Menyimpan…' : 'Simpan'}
              </button>
            </div>
          </form>
        )}

        {loadError && <p className="form-error">{loadError}</p>}
        {loading && <p>Memuat…</p>}
        {!loading && !loadError && rows.length === 0 && (
          <div className="empty-state">
            <p>
              {debouncedSearch || filterStatus || filterPharmacist
                ? 'Tidak ada PIO yang cocok dengan pencarian/filter.'
                : 'Belum ada catatan PIO pada periode ini.'}
            </p>
            {isMine && (
              <button type="button" onClick={startNew}>
                + Tambah PIO
              </button>
            )}
          </div>
        )}

        <div className="assessment-list">
          {!loading &&
            rows.map((row) => {
              const canEdit = row.pharmacist_id === session.user.id || isAdmin
              return (
                <article key={row.id} className="assessment-card pcard pcard--pio">
                  <div className="pcard-top">
                    <h3 className="pcard-name">{row.nama_penanya}</h3>
                    <span className="chip chip--room">{row.status_penanya}</span>
                    <span className="chip chip--date">{fmtDateId(row.tanggal)}</span>
                    <span className="chip">{row.waktu_jawab}</span>
                    {row.checklist ? (
                      <span className="flag flag--meso">Selesai</span>
                    ) : (
                      <span className="flag flag--pending">Belum selesai</span>
                    )}
                  </div>
                  <div className="pcard-body">
                    <div className="fbox fbox--wide">
                      <span className="info-label">Pertanyaan</span>
                      <p>{row.pertanyaan}</p>
                    </div>
                    {row.jawaban && (
                      <div className="fbox fbox--wide">
                        <span className="info-label">Jawaban</span>
                        <p>{row.jawaban}</p>
                      </div>
                    )}
                    {row.pustaka && (
                      <div className="fbox">
                        <span className="info-label">Pustaka</span>
                        <p>{row.pustaka}</p>
                      </div>
                    )}
                  </div>
                  <div className="pcard-foot no-print">
                    <span className="pcard-time">
                      Dicatat {fmtStamp(row.created_at)}
                      {!isMine && row.profiles?.full_name ? ` · oleh ${row.profiles.full_name}` : ''}
                    </span>
                    {canEdit && (
                      <span className="row-actions">
                        <button className="link-btn" onClick={() => startEdit(row)}>
                          Ubah
                        </button>
                        <button className="link-btn link-btn--danger" onClick={() => handleDelete(row.id)}>
                          Hapus
                        </button>
                      </span>
                    )}
                  </div>
                </article>
              )
            })}
        </div>

        {!loading && rows.length > 0 && (
          <div className="load-more no-print">
            <span className="muted">
              Menampilkan {rows.length} dari {totalCount} catatan
            </span>
            {hasMore && (
              <button type="button" className="btn-outline" onClick={() => loadRows(limit + PAGE_SIZE)} disabled={loadingMore}>
                {loadingMore ? 'Memuat…' : `Muat ${Math.min(PAGE_SIZE, totalCount - rows.length)} lagi`}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="toast-region no-print" role="status" aria-live="polite">
        {toast && (
          <div className="toast" key={toast.id}>
            {toast.message}
          </div>
        )}
      </div>
    </>
  )
}
