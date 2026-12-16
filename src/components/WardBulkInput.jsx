import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import { parseWardInput } from '../lib/wardInput'
import { addDays, defaultIntervalForLevel } from '../lib/reassessment'
import WardCombobox from './WardCombobox'

const PLACEHOLDER = `Tempel atau ketik per pasien. Pisahkan pasien dengan satu baris kosong.

TN. BUDI SANTOSO
Obs. Kolik Abdomen
Riw BPH
Inf RL 20 tpm
Inj omz 2x40 mg

NY. SITI AMINAH
abses mammae dextra
RL 20 TPM
INJ CEFOTAXIM 3X1GR`

/**
 * Input asesmen per ruangan: satu kotak teks untuk banyak pasien.
 * Baris pertama tiap blok = nama pasien; baris lain = catatan klinis (diagnosa, DPJP, terapi terkini).
 * Satu baris kosong memisahkan pasien. Hasil dicek di pratinjau, lalu disimpan sebagai asesmen
 * dan jadwal asesmen ulang otomatis sesuai level ruangan.
 */
export default function WardBulkInput() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const [date, setDate] = useState(todayLocal())
  const [wards, setWards] = useState([])
  const [wardId, setWardId] = useState('')
  const [text, setText] = useState('')
  const [rows, setRows] = useState(null) // pratinjau yang bisa diedit
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase
      .from('wards')
      .select('id, name, level, is_active')
      .order('level')
      .order('name')
      .then(({ data }) => setWards(data || []))
  }, [])

  const ward = useMemo(() => wards.find((w) => String(w.id) === String(wardId)), [wards, wardId])
  const parsed = useMemo(() => parseWardInput(text), [text])

  function readText() {
    setError('')
    setRows(parsed.items.map((it, i) => ({ key: i, ...it, nomor_kamar: '' })))
  }

  function update(key, patch) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }
  const remove = (key) => setRows((rs) => rs.filter((r) => r.key !== key))

  async function save() {
    if (!ward) return setError('Pilih ruangan dulu.')
    const valid = rows.filter((r) => r.nama.trim())
    if (valid.length === 0) return setError('Tidak ada pasien untuk disimpan.')
    setSaving(true)
    setError('')

    const payload = valid.map((r) => ({
      tanggal: date,
      pharmacist_id: session.user.id,
      ward_id: ward.id,
      nama_pasien: r.nama.trim(),
      nomor_kamar: r.nomor_kamar.trim() || null,
      catatan_klinis: r.catatan.trim() || null,
      status: 'Asesmen Baru',
    }))
    const { data, error: err } = await supabase.from('assessments').insert(payload).select('id, nama_pasien, nomor_kamar')
    if (err) {
      setSaving(false)
      setError('Gagal menyimpan: ' + err.message)
      return
    }

    const interval = defaultIntervalForLevel(ward.level)
    const { error: schedErr } = await supabase.from('reassessment_schedules').insert(
      (data || []).map((a) => ({
        assessment_id: a.id,
        pharmacist_id: session.user.id,
        ward_id: ward.id,
        nama_pasien: a.nama_pasien,
        nomor_kamar: a.nomor_kamar,
        interval_hari: interval,
        next_due: addDays(date, interval),
      }))
    )
    setSaving(false)
    const parts = [`${data?.length || 0} asesmen ${ward.name} tersimpan`]
    if (schedErr) alert('Asesmen tersimpan, tetapi jadwal asesmen ulang gagal dibuat:\n' + schedErr.message)
    else parts.push(`jadwal asesmen ulang tiap ${interval} hari`)
    navigate('/assessments', { state: { notice: parts.join(' · ') } })
  }

  return (
    <>
      <section className="panel">
        <div className="rk-head">
          <h2>1. Tempel data pasien</h2>
          <label className="np-date">
            Tanggal
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
        </div>
        <p className="abx-hint">
          Baris pertama tiap pasien adalah nama. Baris berikutnya (diagnosa, DPJP, terapi terkini) masuk ke satu kolom catatan klinis. Satu baris kosong
          memisahkan pasien berbeda.
        </p>
        <label>
          Ruangan
          <WardCombobox wards={wards} value={wardId} onChange={setWardId} />
        </label>
        <textarea
          className="np-text"
          rows={14}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setRows(null)
          }}
          placeholder={PLACEHOLDER}
        />
        <div className="np-add-row">
          <span className="muted">
            {parsed.items.length > 0 ? `${parsed.items.length} pasien terbaca${parsed.skipped ? `, ${parsed.skipped} blok tanpa nama dilewati` : ''}` : ' '}
          </span>
          <button type="button" onClick={readText} disabled={!wardId || parsed.items.length === 0}>
            Baca &amp; periksa
          </button>
        </div>
        {error && <p className="form-error">{error}</p>}
      </section>

      {rows && (
        <section className="panel">
          <h2>
            2. Periksa hasil bacaan <span className="muted sched-count">· {rows.length} pasien · {ward?.name}</span>
          </h2>
          <p className="abx-hint">Nama, nomor kamar, dan catatan klinis masih bisa diubah. Hapus pasien yang tidak perlu.</p>
          <div className="np-queue">
            {rows.map((r, i) => (
              <div key={r.key} className="np-ward">
                <div className="np-ward-head">
                  <strong>Pasien {i + 1}</strong>
                  <button type="button" className="btn-ghost" onClick={() => remove(r.key)}>
                    Hapus
                  </button>
                </div>
                <label>
                  Nama pasien
                  <input value={r.nama} onChange={(e) => update(r.key, { nama: e.target.value })} />
                </label>
                <label>
                  Nomor kamar (opsional)
                  <input value={r.nomor_kamar} onChange={(e) => update(r.key, { nomor_kamar: e.target.value })} />
                </label>
                <label>
                  Diagnosa, DPJP &amp; terapi terkini
                  <textarea rows={5} value={r.catatan} onChange={(e) => update(r.key, { catatan: e.target.value })} />
                </label>
              </div>
            ))}
          </div>
          <div className="np-add-row">
            <span className="muted">Disimpan sebagai Asesmen Baru atas nama Anda; asesmen ulang dijadwalkan otomatis menurut level ruangan.</span>
            <button type="button" onClick={save} disabled={saving || rows.length === 0}>
              {saving ? 'Menyimpan…' : `Simpan ${rows.length} pasien`}
            </button>
          </div>
        </section>
      )}
    </>
  )
}
