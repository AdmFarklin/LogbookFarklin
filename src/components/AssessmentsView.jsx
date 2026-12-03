import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import PageHero, { StatCard, Icons } from './PageHero'

const STATUS_OPTIONS = ['Asesmen Baru', 'Asesmen Ulang', 'Pulang', 'Konfirmasi']

function emptyForm(tanggal) {
  return {
    tanggal,
    ward_id: '',
    nomor_kamar: '',
    nama_pasien: '',
    catatan_klinis: '',
    riwayat_alergi: '',
    riwayat_obat: '',
    drp_terkonfirmasi: '',
    feedback_usul: '',
    status: 'Asesmen Baru',
    ada_eso: false,
    meso_dilaporkan: false,
  }
}

// Input antibiotik opsional saat membuat asesmen baru (tersimpan terpisah dari form asesmen).
// Satu pasien bisa punya lebih dari satu antibiotik -> items berupa daftar.
// tanggal kosong = ikut tanggal asesmen.
const emptyAbxItem = { nama: '', tanggal: '', catatan: '' }
const emptyAbx = { aktif: false, items: [emptyAbxItem] }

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
      <rect x="14" y="10" width="36" height="46" rx="5" />
      <path d="M25 10V7h14v3" />
      <path d="M22 26h20M22 34h20M22 42h12" />
    </svg>
  )
}

function initials(name) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

/**
 * Komponen bersama untuk menampilkan logbook asesmen.
 * mode="mine" -> hanya menampilkan asesmen milik akun yang sedang login (bisa tambah baru).
 * mode="all"  -> menampilkan asesmen semua akun (read-focused, tanpa form tambah baru).
 */
export default function AssessmentsView({ mode = 'mine' }) {
  const { session, isAdmin } = useAuth()
  const todayStr = todayLocal()
  const isMineMode = mode === 'mine'

  const [wards, setWards] = useState([])
  const [rows, setRows] = useState([])
  const [filterDate, setFilterDate] = useState(todayStr)
  const [filterWard, setFilterWard] = useState('')
  const [search, setSearch] = useState('')
  const [form, setForm] = useState(emptyForm(todayStr))
  const [editingId, setEditingId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [copiedId, setCopiedId] = useState(null)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [updatedAt, setUpdatedAt] = useState(null)
  const [toast, setToast] = useState(null)
  const [abx, setAbx] = useState(emptyAbx)

  useEffect(() => {
    supabase
      .from('wards')
      .select('*')
      .order('level')
      .order('name')
      .then(({ data }) => setWards(data || []))
  }, [])

  useEffect(() => {
    loadRows()
    setSelectedIds(new Set())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterDate, filterWard, mode])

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
      .from('assessments')
      .select('*, wards(name, level), profiles(full_name)')
      .eq('tanggal', filterDate)
      .order('created_at', { ascending: false })
    if (filterWard) query = query.eq('ward_id', Number(filterWard))
    if (isMineMode) query = query.eq('pharmacist_id', session.user.id)
    const { data, error } = await query
    if (!error) setRows(data || [])
    setUpdatedAt(new Date())
    setLoading(false)
  }

  const visibleRows = rows.filter((row) =>
    row.nama_pasien.toLowerCase().includes(search.trim().toLowerCase())
  )

  function toggleSelected(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAllVisible() {
    setSelectedIds(new Set(visibleRows.map((r) => r.id)))
  }

  function clearSelection() {
    setSelectedIds(new Set())
  }

  function handlePrint() {
    window.print()
  }

  async function handleCopy(text, id) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      showToast('Teks disalin')
      setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500)
    } catch {
      const el = document.createElement('textarea')
      el.value = text
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      document.body.removeChild(el)
      setCopiedId(id)
      showToast('Teks disalin')
      setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500)
    }
  }

  function startNew() {
    setEditingId(null)
    setForm(emptyForm(filterDate))
    setAbx(emptyAbx)
    setError('')
    setShowForm(true)
  }

  function startEdit(row) {
    setEditingId(row.id)
    setForm({
      tanggal: row.tanggal,
      ward_id: row.ward_id,
      nomor_kamar: row.nomor_kamar || '',
      nama_pasien: row.nama_pasien,
      catatan_klinis: row.catatan_klinis || '',
      riwayat_alergi: row.riwayat_alergi || '',
      riwayat_obat: row.riwayat_obat || '',
      drp_terkonfirmasi: row.drp_terkonfirmasi || '',
      feedback_usul: row.feedback_usul || '',
      status: row.status,
      ada_eso: !!row.ada_eso,
      meso_dilaporkan: !!row.meso_dilaporkan,
    })
    setAbx(emptyAbx)
    setError('')
    setShowForm(true)
  }

  function updateAbxItem(index, patch) {
    setAbx((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }))
  }

  function addAbxItem() {
    setAbx((prev) => ({ ...prev, items: [...prev.items, emptyAbxItem] }))
  }

  function removeAbxItem(index) {
    setAbx((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }))
  }

  // Catat semua antibiotik ke tabel antibiotic_monitoring (dipanggil setelah asesmen baru berhasil disimpan).
  // Satu baris per antibiotik. Dilewati bila pasien yang sama sudah punya antibiotik aktif dengan nama yang sama.
  async function saveAntibiotics() {
    const namaPasien = form.nama_pasien.trim()
    const esc = (t) => t.replace(/[\\%_]/g, '\\$&')
    const summary = { ok: 0, exists: 0, failed: [] }

    for (const item of abx.items) {
      const namaAbx = item.nama.trim()
      if (!namaAbx) continue

      const { data: existing, error: checkError } = await supabase
        .from('antibiotic_monitoring')
        .select('id')
        .eq('is_active', true)
        .ilike('nama_pasien', esc(namaPasien))
        .ilike('nama_antibiotik', esc(namaAbx))
        .limit(1)
      if (checkError) {
        summary.failed.push(`${namaAbx}: ${checkError.message}`)
        continue
      }
      if (existing && existing.length > 0) {
        summary.exists += 1
        continue
      }

      const { error: insertError } = await supabase.from('antibiotic_monitoring').insert({
        nama_pasien: namaPasien,
        ward_id: Number(form.ward_id),
        nama_antibiotik: namaAbx,
        tanggal_mulai: item.tanggal || form.tanggal,
        catatan: item.catatan.trim() || null,
        created_by: session.user.id,
      })
      if (insertError) summary.failed.push(`${namaAbx}: ${insertError.message}`)
      else summary.ok += 1
    }
    return summary
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!editingId && abx.aktif) {
      const names = abx.items.map((item) => item.nama.trim().toLowerCase())
      if (names.some((n) => !n)) {
        setError('Isi nama setiap antibiotik, atau hapus baris yang kosong.')
        return
      }
      if (new Set(names).size !== names.length) {
        setError('Ada nama antibiotik yang sama lebih dari sekali.')
        return
      }
    }
    setSaving(true)
    setError('')

    const payload = {
      ...form,
      ward_id: Number(form.ward_id),
      nomor_kamar: form.nomor_kamar.trim() || null,
      // MESO hanya relevan jika pasien mengalami ESO
      meso_dilaporkan: form.ada_eso && form.meso_dilaporkan,
    }

    const result = editingId
      ? await supabase.from('assessments').update(payload).eq('id', editingId)
      : await supabase.from('assessments').insert({ ...payload, pharmacist_id: session.user.id })

    let abxSummary = null
    if (!result.error && !editingId && abx.aktif) abxSummary = await saveAntibiotics()

    setSaving(false)
    if (result.error) {
      setError('Gagal menyimpan: ' + result.error.message)
      return
    }
    setShowForm(false)
    loadRows()
    if (abxSummary && abxSummary.failed.length > 0) {
      alert(
        'Asesmen tersimpan, tetapi sebagian antibiotik gagal dicatat:\n' +
          abxSummary.failed.join('\n') +
          '\nTambahkan manual lewat menu Monitoring Antibiotik.'
      )
      showToast(
        abxSummary.ok > 0 ? `Asesmen disimpan · ${abxSummary.ok} antibiotik dipantau` : 'Asesmen disimpan'
      )
    } else if (abxSummary) {
      const parts = ['Asesmen disimpan']
      if (abxSummary.ok > 0) parts.push(`${abxSummary.ok} antibiotik dipantau`)
      if (abxSummary.exists > 0) parts.push(`${abxSummary.exists} sudah dipantau`)
      showToast(parts.join(' · '))
    } else {
      showToast(editingId ? 'Asesmen diperbarui' : 'Asesmen disimpan')
    }
  }

  async function handleDelete(id) {
    if (!confirm('Hapus catatan asesmen ini?')) return
    const { error } = await supabase.from('assessments').delete().eq('id', id)
    if (error) alert('Gagal menghapus: ' + error.message)
    else {
      loadRows()
      showToast('Asesmen dihapus')
    }
  }

  const totalEso = visibleRows.filter((r) => r.ada_eso).length
  const totalMeso = visibleRows.filter((r) => r.meso_dilaporkan).length
  const fmtTime = (d) => d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  const fmtStamp = (iso) => (iso ? new Date(iso).toLocaleString('id-ID') : '')

  return (
    <>
      <PageHero
        wide
        title={isMineMode ? 'Asesmen Pasien' : 'Semua Asesmen Pasien'}
        subtitle={
          isMineMode
            ? 'Catatan asesmen harian pasien oleh apoteker klinis (milik saya)'
            : 'Catatan asesmen pasien dari seluruh apoteker klinis'
        }
        tabs={[
          { to: '/assessments', label: 'Asesmen Saya', end: true },
          { to: '/assessments/all', label: 'Semua Asesmen' },
        ]}
        action={isMineMode ? <button onClick={startNew}>+ Asesmen baru</button> : null}
      />

      <div className="page page--wide page-body">
        <div className="stats-row no-print">
          <StatCard
            icon={Icons.patients}
            tone="teal"
            value={loading ? '—' : visibleRows.length}
            label={isMineMode ? `Pasien saya · ${filterDate}` : `Total pasien · ${filterDate}`}
          />
          <StatCard icon={Icons.alert} tone="rose" value={loading ? '—' : totalEso} label="Pasien dengan ESO" />
          <StatCard icon={Icons.report} tone="violet" value={loading ? '—' : totalMeso} label="MESO dilaporkan" />
        </div>

        <div className="toolbar no-print">
          <label className="toolbar-search">
            {Icons.search}
            <input
              type="text"
              placeholder="Cari nama pasien…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <input type="date" className="toolbar-date" value={filterDate} onChange={(e) => setFilterDate(e.target.value)} />
          <select className="toolbar-ward" value={filterWard} onChange={(e) => setFilterWard(e.target.value)}>
            <option value="">Semua ruangan</option>
            {wards.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} (Level {w.level})
              </option>
            ))}
          </select>
          <button type="button" className="btn-outline" onClick={loadRows} disabled={loading}>
            {Icons.refresh} Muat ulang
          </button>
          {updatedAt && <span className="toolbar-time">Diperbarui {fmtTime(updatedAt)}</span>}
        </div>

      {!loading && visibleRows.length > 0 && (
        <div className="print-bar no-print">
          <span className="muted">
            {selectedIds.size > 0
              ? `${selectedIds.size} pasien dipilih untuk dicetak`
              : 'Pilih pasien untuk dicetak sebagai referensi visite'}
          </span>
          <span className="print-bar-actions">
            <button type="button" className="link-btn" onClick={selectAllVisible}>
              Pilih semua ({visibleRows.length})
            </button>
            {selectedIds.size > 0 && (
              <>
                <button type="button" className="link-btn" onClick={clearSelection}>
                  Batal pilihan
                </button>
                <button type="button" onClick={handlePrint}>
                  🖨️ Cetak {selectedIds.size} pasien
                </button>
              </>
            )}
          </span>
        </div>
      )}

      {showForm && (
        <form className="panel-form no-print" onSubmit={handleSubmit}>
          <div className="form-section-title" role="heading" aria-level={3}>
            Identitas Pasien
          </div>
          <div className="form-grid">
            <label>
              Tanggal
              <input
                type="date"
                value={form.tanggal}
                onChange={(e) => setForm({ ...form, tanggal: e.target.value })}
                required
              />
            </label>
            <label>
              Ruangan
              <select
                value={form.ward_id}
                onChange={(e) => setForm({ ...form, ward_id: e.target.value })}
                required
              >
                <option value="">Pilih ruangan…</option>
                {wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} (Level {w.level})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nomor kamar
              <input
                value={form.nomor_kamar}
                onChange={(e) => setForm({ ...form, nomor_kamar: e.target.value })}
                placeholder="mis. 3B / Bed 2"
              />
            </label>
            <label>
              Nama pasien
              <input
                value={form.nama_pasien}
                onChange={(e) => setForm({ ...form, nama_pasien: e.target.value })}
                required
              />
            </label>
            <label>
              Status
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="form-section-title" role="heading" aria-level={3}>
            Data Klinis
          </div>
          <div className="eso-box">
            <span className="eso-box-title">Efek Samping Obat (penanda)</span>
            <label className="check-row">
              <input
                type="checkbox"
                checked={form.ada_eso}
                onChange={(e) =>
                  setForm({
                    ...form,
                    ada_eso: e.target.checked,
                    meso_dilaporkan: e.target.checked ? form.meso_dilaporkan : false,
                  })
                }
              />
              Pasien mengalami ESO
            </label>
            <label className={`check-row ${form.ada_eso ? '' : 'is-disabled'}`}>
              <input
                type="checkbox"
                checked={form.meso_dilaporkan}
                disabled={!form.ada_eso}
                onChange={(e) => setForm({ ...form, meso_dilaporkan: e.target.checked })}
              />
              Sudah ada pelaporan MESO
            </label>
          </div>

          <label>
            Diagnosa, DPJP &amp; terapi terkini
            <textarea
              rows={4}
              value={form.catatan_klinis}
              onChange={(e) => setForm({ ...form, catatan_klinis: e.target.value })}
            />
          </label>

          <div className="form-grid">
            <label>
              Riwayat alergi
              <textarea
                rows={2}
                value={form.riwayat_alergi}
                onChange={(e) => setForm({ ...form, riwayat_alergi: e.target.value })}
              />
            </label>
            <label>
              Riwayat penggunaan obat
              <textarea
                rows={2}
                value={form.riwayat_obat}
                onChange={(e) => setForm({ ...form, riwayat_obat: e.target.value })}
              />
            </label>
          </div>

          {!editingId && (
            <>
              <div className="form-section-title" role="heading" aria-level={3}>
                Antibiotik (opsional)
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={abx.aktif}
                  onChange={(e) => setAbx({ ...abx, aktif: e.target.checked })}
                />
                Pasien menggunakan antibiotik — catat ke Monitoring Antibiotik
              </label>
              {abx.aktif && (
                <div className="abx-box">
                  {abx.items.map((item, i) => (
                    <div key={i} className="abx-item" role="group" aria-label={`Antibiotik ${i + 1}`}>
                      <div className="abx-item-head">
                        <span>Antibiotik {i + 1}</span>
                        {abx.items.length > 1 && (
                          <button type="button" className="link-btn link-btn--danger" onClick={() => removeAbxItem(i)}>
                            Hapus
                          </button>
                        )}
                      </div>
                      <div className="form-grid">
                        <label>
                          Nama antibiotik
                          <input
                            value={item.nama}
                            onChange={(e) => updateAbxItem(i, { nama: e.target.value })}
                            placeholder="mis. Ceftriaxone 2 g IV"
                            required
                          />
                        </label>
                        <label>
                          Tanggal mulai
                          <input
                            type="date"
                            value={item.tanggal || form.tanggal}
                            onChange={(e) => updateAbxItem(i, { tanggal: e.target.value })}
                            required
                          />
                        </label>
                      </div>
                      <label>
                        Catatan (opsional)
                        <textarea
                          rows={2}
                          value={item.catatan}
                          onChange={(e) => updateAbxItem(i, { catatan: e.target.value })}
                        />
                      </label>
                    </div>
                  ))}
                  <button type="button" className="btn-outline abx-add" onClick={addAbxItem}>
                    + Tambah antibiotik lain
                  </button>
                  <p className="abx-hint">
                    Tiap antibiotik tercatat sebagai satu baris di menu Monitoring Antibiotik; penanda evaluasi muncul
                    otomatis sesuai interval hari.
                  </p>
                </div>
              )}
            </>
          )}

          <div className="form-section-title" role="heading" aria-level={3}>
            Tindak Lanjut
          </div>
          <label>
            DRP terkonfirmasi
            <textarea
              rows={2}
              value={form.drp_terkonfirmasi}
              onChange={(e) => setForm({ ...form, drp_terkonfirmasi: e.target.value })}
            />
          </label>
          <label>
            Feedback / usul
            <textarea
              rows={2}
              value={form.feedback_usul}
              onChange={(e) => setForm({ ...form, feedback_usul: e.target.value })}
            />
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
        <div className="assessment-list no-print" aria-busy="true">
          <span className="sr-only" role="status">
            Memuat data asesmen…
          </span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton-card" aria-hidden="true">
              <div className="skeleton skeleton--title" />
              <div className="skeleton skeleton--line" />
              <div className="skeleton skeleton--line skeleton--short" />
            </div>
          ))}
        </div>
      )}
      {!loading && visibleRows.length === 0 && (
        <div className="empty-state">
          <EmptyIllustration />
          <p>
            {search
              ? 'Tidak ada pasien yang cocok dengan pencarian.'
              : isMineMode
              ? 'Belum ada asesmen yang kamu buat pada tanggal ini.'
              : 'Belum ada asesmen pada tanggal ini.'}
          </p>
          {isMineMode && (
            <button type="button" onClick={startNew}>
              + Buat asesmen
            </button>
          )}
        </div>
      )}

      <div className="print-header">
        <span>
          <strong>Logbook Asesmen Farmasi Klinis</strong> — {filterDate}
          {filterWard && wards.find((w) => w.id === Number(filterWard))
            ? ` — ${wards.find((w) => w.id === Number(filterWard)).name}`
            : ''}
        </span>
        <span>
          {selectedIds.size} pasien · dicetak {fmtStamp(new Date().toISOString())}
        </span>
      </div>

      <div className="assessment-list">
        {!loading && visibleRows.map((row) => {
          const isSelected = selectedIds.has(row.id)
          const statusSlug = row.status.replace(/\s+/g, '-').toLowerCase()
          const canEdit = row.pharmacist_id === session.user.id || isAdmin
          const hasDetail =
            row.catatan_klinis || row.riwayat_alergi || row.riwayat_obat || row.drp_terkonfirmasi || row.feedback_usul
          return (
            <article
              key={row.id}
              className={`assessment-card pcard pcard--${statusSlug} ${isSelected ? 'is-selected-for-print' : ''}`}
            >
              <div className="pcard-top">
                <label className="print-checkbox no-print" title="Pilih untuk dicetak">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelected(row.id)}
                    aria-label={`Cetak ${row.nama_pasien}`}
                  />
                </label>
                <h3 className="pcard-name">{row.nama_pasien}</h3>
                {row.wards && (
                  <span className={`chip chip--level-${row.wards.level}`}>
                    {row.wards.name} · L{row.wards.level}
                  </span>
                )}
                {row.nomor_kamar && <span className="chip chip--room">Kamar {row.nomor_kamar}</span>}
                {row.ada_eso && <span className="flag flag--eso">ESO</span>}
                {row.ada_eso &&
                  (row.meso_dilaporkan ? (
                    <span className="flag flag--meso">MESO dilaporkan</span>
                  ) : (
                    <span className="flag flag--pending">Belum lapor MESO</span>
                  ))}
                <span className={`status-pill status-pill--${statusSlug} pcard-status`}>{row.status}</span>
              </div>

              {hasDetail && (
                <div className="pcard-body">
                  {row.catatan_klinis && (
                    <div className="fbox fbox--wide">
                      <span className="info-label">
                        Diagnosa &amp; terapi
                        {copiedId === row.id && <em className="copied-note"> · tersalin</em>}
                      </span>
                      <p
                        className="copyable-text"
                        role="button"
                        tabIndex={0}
                        title="Klik untuk menyalin"
                        onClick={() => handleCopy(row.catatan_klinis, row.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            handleCopy(row.catatan_klinis, row.id)
                          }
                        }}
                      >
                        {row.catatan_klinis}
                      </p>
                    </div>
                  )}
                  {row.riwayat_alergi && (
                    <div className="fbox fbox--alergi">
                      <span className="info-label">Alergi</span>
                      <p>{row.riwayat_alergi}</p>
                    </div>
                  )}
                  {row.riwayat_obat && (
                    <div className="fbox">
                      <span className="info-label">Riwayat obat</span>
                      <p>{row.riwayat_obat}</p>
                    </div>
                  )}
                  {row.drp_terkonfirmasi && (
                    <div className="fbox fbox--drp">
                      <span className="info-label">DRP</span>
                      <p>{row.drp_terkonfirmasi}</p>
                    </div>
                  )}
                  {row.feedback_usul && (
                    <div className="fbox">
                      <span className="info-label">Feedback / usul</span>
                      <p>{row.feedback_usul}</p>
                    </div>
                  )}
                </div>
              )}

              <div className="print-notes" aria-hidden="true">
                <span>Catatan</span>
              </div>

              <div className="pcard-foot no-print">
                <span className="pcard-time">
                  Dicatat {fmtStamp(row.created_at)}
                  {!isMineMode && row.profiles?.full_name ? ` · oleh ${row.profiles.full_name}` : ''}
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
