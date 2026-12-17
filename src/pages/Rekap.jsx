import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import { aggregate, monthBounds, monthLabel, monthOptions, shiftMonth, shortName, cleanName } from '../lib/rekap'
import PageHero, { StatCard, Icons } from '../components/PageHero'
import ExportPanel from '../components/ExportPanel'
import { StackedBars, Donut, DailyColumns, HBars, Heatmap, Legend, LEVEL_COLORS, LEVEL_LABELS, STATUS_COLORS, STATUS_LABELS } from '../components/RekapCharts'

// Supabase membatasi 1000 baris per permintaan -> ambil bertahap
async function fetchMonth(table, columns, start, end) {
  const rows = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .gte('tanggal', start)
      .lte('tanggal', end)
      .order('id', { ascending: true })
      .range(offset, offset + 999)
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) break
  }
  return rows
}

export default function Rekap() {
  const { session } = useAuth()
  const meId = session?.user?.id
  const currentYm = todayLocal().slice(0, 7)
  const [ym, setYm] = useState(currentYm)
  const [raw, setRaw] = useState(null) // { assessments, pios }
  const [wards, setWards] = useState([])
  const [profiles, setProfiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [barView, setBarView] = useState('level') // 'level' | 'status'
  const reqRef = useRef(0)

  useEffect(() => {
    supabase.from('wards').select('id, name, level').then(({ data }) => setWards(data || []))
    supabase.from('profiles').select('id, full_name').then(({ data }) => setProfiles(data || []))
  }, [])

  useEffect(() => {
    const req = ++reqRef.current
    setLoading(true)
    setError('')
    const { start, end } = monthBounds(ym)
    Promise.all([
      fetchMonth('assessments', 'id, tanggal, pharmacist_id, ward_id, status, ada_eso, meso_dilaporkan', start, end),
      fetchMonth('pio_records', 'id, tanggal, pharmacist_id, status_penanya, waktu_jawab', start, end),
    ])
      .then(([assessments, pios]) => {
        if (req !== reqRef.current) return
        setRaw({ assessments, pios })
        setLoading(false)
      })
      .catch((err) => {
        if (req !== reqRef.current) return
        setError('Data rekapitulasi belum bisa dimuat: ' + (err.message || err))
        setLoading(false)
      })
  }, [ym])

  const agg = useMemo(() => {
    if (!raw) return null
    const a = aggregate({ ...raw, wards, profiles, ym })
    a.pharmacists = a.pharmacists.map((p) => ({ ...p, fullName: p.name, name: shortName(p.name) }))
    return a
  }, [raw, wards, profiles, ym])

  const hasData = agg && agg.totals.total + agg.totals.pio > 0
  const options = monthOptions(currentYm, 18)
  const levelRows = (agg?.pharmacists || []).filter((p) => p.total > 0).map((p) => ({
    id: p.id, name: p.name, fullName: p.fullName, total: p.total,
    segments: ['l1', 'l2', 'l3'].map((k) => ({ key: k, value: p[k], color: LEVEL_COLORS[k], label: LEVEL_LABELS[k] })),
  }))
  const statusRows = (agg?.pharmacists || []).filter((p) => p.total > 0).map((p) => ({
    id: p.id, name: p.name, fullName: p.fullName, total: p.total,
    segments: ['baru', 'ulang', 'pulang', 'konfirmasi'].map((k) => ({ key: k, value: p[k], color: STATUS_COLORS[k], label: STATUS_LABELS[k] })),
  }))
  const pioPct = agg && agg.pioTotal ? Math.round((agg.pioKurang / agg.pioTotal) * 100) : null

  return (
    <>
      <PageHero
        title="Rekapitulasi Kinerja"
        subtitle="Ringkasan layanan seluruh apoteker klinis per bulan"
        icon={Icons.report}
        breadcrumb={['Beranda', 'Rekapitulasi']}
      />
      <div className="page page-body">
        <div className="rk-toolbar">
          <button type="button" className="btn-outline" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="Bulan sebelumnya">
            ‹
          </button>
          <select value={ym} onChange={(e) => setYm(e.target.value)} aria-label="Pilih bulan" className="rk-month">
            {options.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
          <button type="button" className="btn-outline" onClick={() => setYm(shiftMonth(ym, 1))} disabled={ym >= currentYm} aria-label="Bulan berikutnya">
            ›
          </button>
          {agg && !loading && hasData && (
            <span className="muted rk-toolbar-note">
              {agg.workDays} hari ada asesmen · rata-rata {agg.avgPerDay} asesmen/hari
              {agg.peakDay && agg.peakDay.total > 0 ? ` · tersibuk tgl ${agg.peakDay.day} (${agg.peakDay.total})` : ''}
            </span>
          )}
        </div>

        {error && <p className="form-error">{error}</p>}

        <div className="stats-row">
          <StatCard icon={Icons.patients} tone="teal" value={loading || !agg ? '—' : agg.totals.total} label="Total asesmen klinis" />
          <StatCard icon={Icons.report} tone="teal" value={loading || !agg ? '—' : agg.totals.baru} label="Pasien baru / awal" />
          <StatCard icon={Icons.refresh} tone="violet" value={loading || !agg ? '—' : agg.totals.ulang} label="Asesmen ulang / lanjutan" />
          <StatCard icon={Icons.search} tone="rose" value={loading || !agg ? '—' : agg.totals.pio} label="Layanan PIO" />
        </div>

        {loading && <p>Memuat…</p>}

        {!loading && agg && !hasData && (
          <div className="panel">
            <div className="empty-box">
              <span className="empty-box-icon">{Icons.check}</span>
              <p>Belum ada asesmen atau PIO yang tercatat pada {monthLabel(ym)}.</p>
            </div>
          </div>
        )}

        {!loading && agg && hasData && (
          <>
            <section className="panel">
              <div className="rk-head">
                <h2>Asesmen per apoteker</h2>
                <div className="rk-seg" role="group" aria-label="Tampilan grafik">
                  <button type="button" className={barView === 'level' ? 'is-on' : ''} onClick={() => setBarView('level')}>
                    Menurut level
                  </button>
                  <button type="button" className={barView === 'status' ? 'is-on' : ''} onClick={() => setBarView('status')}>
                    Menurut status
                  </button>
                </div>
              </div>
              <Legend
                items={
                  barView === 'level'
                    ? ['l1', 'l2', 'l3'].map((k) => ({ label: LEVEL_LABELS[k], color: LEVEL_COLORS[k], value: agg.totals[k] }))
                    : ['baru', 'ulang', 'pulang', 'konfirmasi'].map((k) => ({ label: STATUS_LABELS[k], color: STATUS_COLORS[k], value: agg.totals[k] }))
                }
              />
              <StackedBars rows={barView === 'level' ? levelRows : statusRows} meId={meId} />
            </section>

            <div className="rk-grid-2">
              <section className="panel">
                <h2>Komposisi status pasien</h2>
                <Donut
                  centerLabel="asesmen"
                  segments={['baru', 'ulang', 'pulang', 'konfirmasi'].map((k) => ({ label: STATUS_LABELS[k], value: agg.statusTotals[k], color: STATUS_COLORS[k] }))}
                />
              </section>
              <section className="panel">
                <h2>Layanan informasi obat (PIO)</h2>
                {agg.pioTotal === 0 ? (
                  <p className="muted">Belum ada PIO pada bulan ini.</p>
                ) : (
                  <>
                    <HBars rows={agg.pioStatus.map((s) => ({ label: s.label, value: s.value, color: 'var(--accent, #0d9488)' }))} />
                    <p className="rk-note">
                      <strong>{pioPct}%</strong> dijawab kurang dari 24 jam ({agg.pioKurang} dari {agg.pioTotal} pertanyaan).
                    </p>
                  </>
                )}
              </section>
            </div>

            <section className="panel">
              <h2>Asesmen per hari</h2>
              <Legend items={['l1', 'l2', 'l3'].map((k) => ({ label: LEVEL_LABELS[k], color: LEVEL_COLORS[k] }))} />
              <div className="rk-heat-scroll">
                <DailyColumns days={agg.perDay} />
              </div>
              <p className="rk-note muted">Latar abu-abu = akhir pekan. Arahkan kursor ke batang untuk rincian.</p>
            </section>

            <div className="rk-grid-2">
              <section className="panel">
                <h2>Ruangan tersibuk</h2>
                <HBars
                  rows={agg.perWard.slice(0, 10).map((w) => ({ label: w.name, value: w.count, color: LEVEL_COLORS[`l${w.level}`], sub: `L${w.level}` }))}
                />
              </section>
              <section className="panel">
                <h2>Temuan klinis</h2>
                <div className="rk-mini">
                  <div>
                    <strong>{agg.eso}</strong>
                    <span>Asesmen dengan ESO</span>
                  </div>
                  <div>
                    <strong>{agg.meso}</strong>
                    <span>MESO dilaporkan</span>
                  </div>
                  <div>
                    <strong>{agg.totals.pulang}</strong>
                    <span>Pasien pulang</span>
                  </div>
                  <div>
                    <strong>{agg.totals.konfirmasi}</strong>
                    <span>Konfirmasi resep</span>
                  </div>
                </div>
              </section>
            </div>

            <section className="panel">
              <h2>Peta apoteker × ruangan</h2>
              <p className="rk-note muted">Jumlah asesmen di 12 ruangan tersibuk. Warna makin pekat = makin banyak; berguna untuk melihat sebaran dan menentukan penanggung jawab ruangan.</p>
              <Heatmap heat={agg.heat} nameOf={(p) => cleanName(p.name).split(' ').slice(0, 2).join(' ')} />
            </section>

            <section className="panel">
              <h2>Tabel rekapitulasi</h2>
              <div className="rk-heat-scroll">
                <table className="rk-table">
                  <thead>
                    <tr>
                      <th rowSpan={2}>Apoteker</th>
                      <th colSpan={4}>Zona asesmen</th>
                      <th colSpan={4}>Status pasien</th>
                      <th rowSpan={2}>PIO</th>
                    </tr>
                    <tr>
                      <th>L1</th>
                      <th>L2</th>
                      <th>L3</th>
                      <th>Total</th>
                      <th>Baru</th>
                      <th>Ulang</th>
                      <th>Pulang</th>
                      <th>Konfirmasi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agg.pharmacists.map((p) => (
                      <tr key={p.id} className={p.id === meId ? 'is-me' : ''}>
                        <th scope="row" title={cleanName(p.fullName)}>
                          {p.name}
                          {p.id === meId ? ' (saya)' : ''}
                        </th>
                        <td>{p.l1}</td>
                        <td>{p.l2}</td>
                        <td>{p.l3}</td>
                        <td><strong>{p.total}</strong></td>
                        <td>{p.baru}</td>
                        <td>{p.ulang}</td>
                        <td>{p.pulang}</td>
                        <td>{p.konfirmasi}</td>
                        <td>{p.pio}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Total</th>
                      <td>{agg.totals.l1}</td>
                      <td>{agg.totals.l2}</td>
                      <td>{agg.totals.l3}</td>
                      <td>{agg.totals.total}</td>
                      <td>{agg.totals.baru}</td>
                      <td>{agg.totals.ulang}</td>
                      <td>{agg.totals.pulang}</td>
                      <td>{agg.totals.konfirmasi}</td>
                      <td>{agg.totals.pio}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="rk-note muted">Level (L1/L2/L3) mengikuti level ruangan di pengaturan aplikasi, bukan zona yang diketik per baris di spreadsheet lama.</p>
            </section>
          </>
        )}

        <ExportPanel selfOnly />
      </div>
    </>
  )
}
