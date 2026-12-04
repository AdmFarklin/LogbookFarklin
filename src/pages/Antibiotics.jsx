import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { hitungHariKe, statusReview, EVALUATION_THRESHOLD_DAYS } from '../lib/antibiotic'
import { getSetting, SETTINGS_KEYS } from '../lib/settings'
import PageHero from '../components/PageHero'

const todayStr = new Date().toISOString().slice(0, 10)

const emptyForm = {
  nama_pasien: '',
  ward_id: '',
  nama_antibiotik: '',
  tanggal_mulai: todayStr,
  catatan: '',
}

function EmptyIllustration() {
  return (
    <svg
      viewBox="0 0 64 64"
      width="96"
      height="96"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="8" y="22" width="48" height="20" rx="10" transform="rotate(-35 32 32)" />
      <path d="m24 24 16 16" />
    </svg>
  )
}

export default function Antibiotics() {
  const { session, isAdmin } = useAuth()

  const [wards, setWards] = useState([])
  const [rows, setRows] = useState([])
  const [showInactive, setShowInactive] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [reviewDays, setReviewDays] = useState(EVALUATION_THRESHOLD_DAYS)
  const [toast, setToast] = useState(null)

  useEffect(() => {
    supabase
      .from('wards')
      .select('*')
      .order('name')
      .then(({ data }) => setWards(data || []))
    getSetting(SETTINGS_KEYS.ANTIBIOTIC_REVIEW_DAYS).then((v) => setReviewDays(Number(v) || EVALUATION_THRESHOLD_DAYS))
  }, [])

  useEffect(() => {
    loadRows()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showInactive])

  useEffect(() => {
    if (!toast) return undefined
    const t = setTimeout(() => setToast(null), 2000)
    return () => clearTimeout(t)
  }, [toast])

  function showToast(message) {
    setToast({ id: Date.now(), message })
  }

  async function loadRows() {
    setLoading(true)
    let query = supabase
      .from('antibiotic_monitoring')
      .select('*, wards(name)')
      .order('tanggal_mulai', { ascending: false })
    if (!showInactive) query = query.eq('is_active', true)
    const { data, error } = await query
    if (!error) setRows(data || [])
    setLoading(false)
  }

  function startNew() {
    setEditingId(null)
    setForm(emptyForm)
    setError('')
    setShowForm(true)
  }

  function startEdit(row) {
    setEditingId(row.id)
    setForm({
      nama_pasien: row.nama_pasien,
      ward_id: row.ward_id || '',
      nama_antibiotik: row.nama_antibiotik,
      tanggal_mulai: row.tanggal_mulai,
      catatan: row.catatan || '',
    })
    setError('')
    setShowForm(true)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const payload = { ...form, ward_id: form.ward_id ? Number(form.ward_id) : null }

    const result = editingId
      ? await supabase.from('antibiotic_monitoring').update(payload).eq('id', editingId)
      : await supabase.from('antibiotic_monitoring').insert({ ...payload, created_by: session.user.id })

    setSaving(false)
    if (result.error) {
      setError('Gagal menyimpan: ' + result.error.message)
      return
    }
    setShowForm(false)
    loadRows()
    showToast(editingId ? 'Data monitoring diperbarui' : 'Data monitoring disimpan')
  }

  async function toggleActive(row) {
    await supabase.from('antibiotic_monitoring').update({ is_active: !row.is_active }).eq('id', row.id)
    loadRows()
  }

  async function handleDelete(id) {
    if (!confirm('Hapus catatan monitoring ini?')) return
    const { error } = await supabase.from('antibiotic_monitoring').delete().eq('id', id)
    if (error) alert('Gagal menghapus: ' + error.message)
    else {
      loadRows()
      showToast('Catatan monitoring dihapus')
    }
  }

  return (
    <>
    <PageHero title="Monitoring Antibiotik" subtitle="Pemantauan lama penggunaan antibiotik pasien rawat inap" />
    <div className="page page-body">
      <div className="page-header page-header--end">
        <div className="page-header-actions">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            Tampilkan yang sudah selesai
          </label>
          <button onClick={startNew}>+ Tambah pasien</button>
        </div>
      </div>

      <p className="section-note">
        Penanda evaluasi otomatis muncul saat antibiotik sudah digunakan {reviewDays} hari atau lebih.
        Interval ini bisa diubah lewat menu Admin.
      </p>

      {showForm && (
        <form className="panel-form" onSubmit={handleSubmit}>
          <div className="form-grid">
            <label>
              Nama pasien
              <input
                value={form.nama_pasien}
                onChange={(e) => setForm({ ...form, nama_pasien: e.target.value })}
                required
              />
            </label>
            <label>
              Ruangan (opsional)
              <select value={form.ward_id} onChange={(e) => setForm({ ...form, ward_id: e.target.value })}>
                <option value="">—</option>
                {wards
                  .filter((w) => w.is_active !== false || w.id === Number(form.ward_id))
                  .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}{w.is_active === false ? ' (nonaktif)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nama antibiotik
              <input
                value={form.nama_antibiotik}
                onChange={(e) => setForm({ ...form, nama_antibiotik: e.target.value })}
                required
              />
            </label>
            <label>
              Tanggal mulai
              <input
                type="date"
                value={form.tanggal_mulai}
                onChange={(e) => setForm({ ...form, tanggal_mulai: e.target.value })}
                required
              />
            </label>
          </div>
          <label>
            Catatan (opsional)
            <textarea rows={2} value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} />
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

      {loading && (
        <div className="antibiotic-list" aria-busy="true">
          <span className="sr-only" role="status">
            Memuat data monitoring…
          </span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton-card" aria-hidden="true">
              <div className="skeleton skeleton--title" />
              <div className="skeleton skeleton--line skeleton--short" />
            </div>
          ))}
        </div>
      )}
      {!loading && rows.length === 0 && (
        <div className="empty-state">
          <EmptyIllustration />
          <p>Belum ada data monitoring antibiotik.</p>
          <button type="button" onClick={startNew}>
            + Tambah pasien
          </button>
        </div>
      )}

      <div className="antibiotic-list">
        {!loading && rows.map((row) => {
          const hariKe = hitungHariKe(row.tanggal_mulai)
          const status = statusReview(hariKe, reviewDays)
          const level = row.is_active ? status.level : 'selesai'
          const showEvaluasi = row.is_active && status.level === 'review'
          return (
            <div key={row.id} className={`antibiotic-row antibiotic-row--${level}`}>
              <div className="antibiotic-row-top">
                <div className="antibiotic-row-main">
                  <strong>{row.nama_pasien}</strong>
                  <span className="muted">
                    {' '}
                    · {row.nama_antibiotik}
                    {row.wards?.name ? ` · ${row.wards.name}` : ''}
                  </span>
                  {row.catatan && <p className="muted">{row.catatan}</p>}
                </div>
                <div className="antibiotic-row-side">
                  <span className={`badge ${showEvaluasi ? 'badge--evaluasi' : ''}`}>
                    {showEvaluasi && <span className="badge-dot" aria-hidden="true" />}
                    {row.is_active ? status.label : 'Selesai'}
                  </span>
                  {(row.created_by === session.user.id || isAdmin) && (
                    <span className="row-actions">
                      <button className="link-btn" onClick={() => startEdit(row)}>
                        Ubah
                      </button>
                      <button className="link-btn" onClick={() => toggleActive(row)}>
                        {row.is_active ? 'Tandai selesai' : 'Aktifkan lagi'}
                      </button>
                      <button className="link-btn link-btn--danger" onClick={() => handleDelete(row.id)}>
                        Hapus
                      </button>
                    </span>
                  )}
                </div>
              </div>
              {showEvaluasi && (
                <div className="antibiotic-evaluation-note">
                  <strong>Keterangan evaluasi:</strong> {status.keterangan}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div className="toast" key={toast.id}>
            {toast.message}
          </div>
        )}
      </div>
    </div>
    </>
  )
}
