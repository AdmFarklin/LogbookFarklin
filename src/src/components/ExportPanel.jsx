import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import { fetchAssessments, fetchPioRecords, exportLogbookXlsx } from '../lib/exportLogbook'

const pad = (n) => String(n).padStart(2, '0')
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`

function monthRange(offset = 0) {
  const [y, m] = todayLocal().split('-').map(Number)
  const d = new Date(y, m - 1 + offset, 1)
  const year = d.getFullYear()
  const month = d.getMonth() + 1
  const lastDay = new Date(year, month, 0).getDate()
  return { from: iso(year, month, 1), to: iso(year, month, lastDay) }
}

/**
 * selfOnly: untuk semua akun — hanya logbook milik akun yang sedang login (tanpa pilihan apoteker lain).
 * Tanpa selfOnly: panel admin dengan pilihan banyak apoteker.
 */
export default function ExportPanel({ selfOnly = false }) {
  const { session } = useAuth()
  const myId = session?.user?.id
  const [range, setRange] = useState(monthRange(0))
  const [profiles, setProfiles] = useState([])
  const [selected, setSelected] = useState(() => new Set())
  const [loadingProfiles, setLoadingProfiles] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    let q = supabase.from('profiles').select('id, full_name, role').order('full_name')
    if (selfOnly) q = q.eq('id', myId)
    q.then(({ data }) => {
        const list = data || []
        setProfiles(list)
        // Default: semua akun berperan apoteker
        setSelected(new Set(selfOnly ? list.map((p) => p.id) : list.filter((p) => p.role === 'apoteker').map((p) => p.id)))
        setLoadingProfiles(false)
      })
  }, [selfOnly, myId])

  const allSelected = useMemo(
    () => profiles.length > 0 && profiles.every((p) => selected.has(p.id)),
    [profiles, selected]
  )

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(profiles.map((p) => p.id)))
  }

  async function handleExport(e) {
    e.preventDefault()
    setError('')
    setResult(null)
    if (!range.from || !range.to) return setError('Isi tanggal mulai dan tanggal akhir.')
    if (range.from > range.to) return setError('Tanggal mulai tidak boleh setelah tanggal akhir.')
    if (selected.size === 0) return setError('Pilih minimal satu apoteker.')

    setBusy(true)
    try {
      const chosen = profiles.filter((p) => selected.has(p.id))
      const assessments = await fetchAssessments(supabase, {
        from: range.from,
        to: range.to,
        pharmacistIds: chosen.map((p) => p.id),
      })
      const pioRecords = await fetchPioRecords(supabase, {
        from: range.from,
        to: range.to,
        pharmacistIds: chosen.map((p) => p.id),
      })
      const { fileName, entries } = await exportLogbookXlsx({
        profiles: chosen,
        assessments,
        pioRecords,
        from: range.from,
        to: range.to,
      })
      setResult({ fileName, total: assessments.length, pio: pioRecords.length, sheets: entries.length })
    } catch (err) {
      setError('Gagal membuat file Excel: ' + err.message)
    }
    setBusy(false)
  }

  return (
    <section className={selfOnly ? 'panel' : 'admin-section'}>
      <h2>{selfOnly ? 'Unduh Logbook Saya (Excel)' : 'Unduh Logbook (Excel)'}</h2>
      <p className="section-note">
        {selfOnly
          ? 'Menghasilkan file Excel format logbook bulanan berisi data asesmen dan PIO milik Anda saja.'
          : 'Menghasilkan file Excel dengan format logbook bulanan: satu sheet per apoteker, ditambah sheet JUKNIS dan REKAPITULASI. Blok PIO (kolom K–R) terisi dari menu PIO.'}
      </p>

      <form className="export-form" onSubmit={handleExport}>
        <div className="export-range">
          <label>
            Dari tanggal
            <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          </label>
          <label>
            Sampai tanggal
            <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          </label>
          <span className="row-actions">
            <button type="button" className="btn-ghost" onClick={() => setRange(monthRange(0))}>
              Bulan ini
            </button>
            <button type="button" className="btn-ghost" onClick={() => setRange(monthRange(-1))}>
              Bulan lalu
            </button>
          </span>
        </div>

        {!selfOnly && (
        <fieldset className="export-people">
          <legend>Apoteker yang disertakan</legend>
          {loadingProfiles ? (
            <p>Memuat…</p>
          ) : (
            <>
              <label className="export-check export-check--all">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                Semua akun
              </label>
              <div className="export-check-grid">
                {profiles.map((p) => (
                  <label className="export-check" key={p.id}>
                    <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                    {p.full_name}
                    {p.role === 'admin' && <span className="muted"> (admin)</span>}
                  </label>
                ))}
              </div>
            </>
          )}
        </fieldset>
        )}

        <div>
          <button type="submit" disabled={busy || loadingProfiles}>
            {busy ? 'Menyiapkan file…' : 'Unduh Excel'}
          </button>
        </div>
      </form>

      {error && <p className="form-error">{error}</p>}
      {result && (
        <p className="save-confirm">
          {result.fileName} diunduh — {result.total.toLocaleString('id-ID')} asesmen dan {(result.pio ?? 0).toLocaleString('id-ID')} catatan PIO di {result.sheets} sheet apoteker.
        </p>
      )}
    </section>
  )
}
