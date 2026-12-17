import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { hitungHariKe, statusReview, EVALUATION_THRESHOLD_DAYS } from '../lib/antibiotic'
import { getSetting, SETTINGS_KEYS } from '../lib/settings'
import { todayLocal } from '../lib/date'
import { useAuth } from '../context/AuthContext'
import PageHero, { StatCard, Icons } from '../components/PageHero'
import ReassessmentPanel from '../components/ReassessmentPanel'

const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

function greeting() {
  const h = new Date().getHours()
  if (h < 11) return 'Selamat pagi'
  if (h < 15) return 'Selamat siang'
  if (h < 18) return 'Selamat sore'
  return 'Selamat malam'
}

function shiftDay(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  return dt.toISOString().slice(0, 10)
}

// Ambil kolom pharmacist_id untuk semua asesmen sejak awal bulan (Supabase membatasi 1000 baris per permintaan)
async function fetchMonthPharmacistIds(monthStart) {
  const ids = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from('assessments')
      .select('pharmacist_id')
      .gte('tanggal', monthStart)
      .order('id', { ascending: true })
      .range(offset, offset + 999)
    if (error) return null
    ids.push(...data.map((r) => r.pharmacist_id))
    if (data.length < 1000) break
  }
  return ids
}

export default function Dashboard() {
  const { session, profile } = useAuth()
  const [monthCount, setMonthCount] = useState(null)
  const [pioMonth, setPioMonth] = useState(null)
  const [perPharmacist, setPerPharmacist] = useState([])
  const [todayCount, setTodayCount] = useState(null)
  const [todayTrend, setTodayTrend] = useState(null)
  const [spark, setSpark] = useState(null)
  const [progress, setProgress] = useState(null) // { baru, ulang, due, done }
  const [reviewList, setReviewList] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    load()
  }, [])

  async function load() {
    setLoading(true)
    const today = todayLocal()
    const monthStart = today.slice(0, 8) + '01'
    const reviewDays = Number(await getSetting(SETTINGS_KEYS.ANTIBIOTIC_REVIEW_DAYS)) || EVALUATION_THRESHOLD_DAYS

    const { count } = await supabase
      .from('assessments')
      .select('*', { count: 'exact', head: true })
      .eq('tanggal', today)

    // Hari kemarin (basis tanggal sama dengan `today` di atas) untuk indikator tren
    const yesterday = shiftDay(today, -1)
    const { count: yesterdayCount, error: yesterdayError } = await supabase
      .from('assessments')
      .select('*', { count: 'exact', head: true })
      .eq('tanggal', yesterday)

    // Tren 7 hari terakhir (kartu statistik) dan progres hari ini
    const days = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6))
    const countOn = (d) => supabase.from('assessments').select('*', { count: 'exact', head: true }).eq('tanggal', d)
    const [sparkRes, baruRes, ulangRes, dueRes, doneRes] = await Promise.all([
      Promise.all(days.map(countOn)),
      supabase.from('assessments').select('*', { count: 'exact', head: true }).eq('tanggal', today).eq('status', 'Asesmen Baru'),
      supabase.from('assessments').select('*', { count: 'exact', head: true }).eq('tanggal', today).eq('status', 'Asesmen Ulang'),
      supabase.from('reassessment_schedules').select('*', { count: 'exact', head: true }).eq('is_active', true).lte('next_due', today),
      supabase.from('reassessment_schedules').select('*', { count: 'exact', head: true }).eq('is_active', true).eq('last_done', today),
    ])
    setSpark(sparkRes.some((r) => r.error) ? null : sparkRes.map((r) => r.count ?? 0))
    setProgress(
      dueRes.error || doneRes.error
        ? null
        : { baru: baruRes.count ?? 0, ulang: ulangRes.count ?? 0, due: dueRes.count ?? 0, done: doneRes.count ?? 0 }
    )

    const { data: antibiotics } = await supabase
      .from('antibiotic_monitoring')
      .select('*')
      .eq('is_active', true)

    const withStatus = (antibiotics || [])
      .map((a) => {
        const hariKe = hitungHariKe(a.tanggal_mulai)
        return { ...a, hariKe, status: statusReview(hariKe, reviewDays) }
      })
      .filter((a) => a.status.level !== 'normal')
      .sort((a, b) => b.hariKe - a.hariKe)

    // Ringkasan bulan ini: total, per apoteker, dan PIO
    const [ids, profilesRes, pioRes] = await Promise.all([
      fetchMonthPharmacistIds(monthStart),
      supabase.from('profiles').select('id, full_name').order('full_name'),
      supabase.from('pio_records').select('id', { count: 'exact', head: true }).gte('tanggal', monthStart),
    ])
    if (ids) {
      const tally = new Map()
      for (const id of ids) tally.set(id, (tally.get(id) || 0) + 1)
      const names = new Map((profilesRes.data || []).map((p) => [p.id, p.full_name]))
      setPerPharmacist(
        [...tally.entries()]
          .map(([id, n]) => ({ id, name: names.get(id) || 'Apoteker', count: n }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      )
      setMonthCount(ids.length)
    } else {
      setMonthCount(null)
      setPerPharmacist([])
    }
    setPioMonth(pioRes.error ? null : pioRes.count ?? 0)

    const diff = (count ?? 0) - (yesterdayCount ?? 0)
    setTodayTrend(
      yesterdayError || diff === 0
        ? null
        : { dir: diff > 0 ? 'up' : 'down', value: Math.abs(diff), label: 'dibanding kemarin' }
    )
    setTodayCount(count ?? 0)
    setReviewList(withStatus)
    setLoading(false)
  }

  return (
    <>
    <PageHero title="Dashboard" subtitle={`${greeting()}${profile?.full_name ? `, ${profile.full_name}` : ''} — ringkasan asesmen harian dan pemantauan antibiotik`} />
    <div className="page page-body">
      <div className="stats-row">
        <StatCard
          icon={Icons.patients}
          tone="teal"
          value={loading ? '—' : todayCount}
          label="Asesmen hari ini"
          trend={loading ? undefined : todayTrend}
          spark={loading ? undefined : spark}
        />
        <StatCard
          icon={Icons.report}
          tone="violet"
          value={loading || monthCount === null ? '—' : monthCount}
          label={`Asesmen ${MONTHS_ID[Number(todayLocal().slice(5, 7)) - 1]}`}
        />
        <StatCard
          icon={Icons.pill}
          tone="teal"
          value={loading || pioMonth === null ? '—' : pioMonth}
          label="PIO bulan ini"
        />
        <StatCard
          icon={Icons.alert}
          tone="rose"
          value={loading ? '—' : reviewList.length}
          label="Antibiotik perlu perhatian"
        />
      </div>

      {!loading && progress && (
        <section className="panel today-panel">
          <h2>Ringkasan hari ini</h2>
          <div className="today-grid">
            <div className="today-item">
              <strong>{progress.baru}</strong>
              <span>Pasien baru</span>
            </div>
            <div className="today-item">
              <strong>{progress.ulang}</strong>
              <span>Asesmen ulang tercatat</span>
            </div>
            <Link to="/pembagian" className={`today-item today-item--link${progress.due > 0 ? ' is-due' : ''}`}>
              <strong>{progress.due}</strong>
              <span>Asesmen ulang jatuh tempo →</span>
            </Link>
          </div>
          {progress.done + progress.due > 0 && (
            <div className="today-progress">
              <div className="today-progress-head">
                <span>Progres asesmen ulang</span>
                <strong>
                  {progress.done} dari {progress.done + progress.due} selesai
                </strong>
              </div>
              <span className="pharm-bar-track">
                <span className="pharm-bar-fill" style={{ width: `${(progress.done / (progress.done + progress.due)) * 100}%` }} />
              </span>
            </div>
          )}
        </section>
      )}

      <section className="panel">
        <h2>Asesmen per apoteker bulan ini</h2>
        {loading && <p>Memuat…</p>}
        {!loading && perPharmacist.length === 0 && (
          <div className="empty-box">
            <span className="empty-box-icon">{Icons.check}</span>
            <p>Belum ada asesmen yang tercatat bulan ini.</p>
          </div>
        )}
        {perPharmacist.length > 0 && (
        <div className="pharm-bars">
          {perPharmacist.map((p) => (
            <div key={p.id} className={`pharm-bar ${p.id === session?.user?.id ? 'pharm-bar--me' : ''}`}>
              <div className="pharm-bar-head">
                <span className="pharm-bar-name">
                  {p.name}
                  {p.id === session?.user?.id ? ' (saya)' : ''}
                </span>
                <strong className="pharm-bar-count">{p.count}</strong>
              </div>
              <span className="pharm-bar-track">
                <span className="pharm-bar-fill" style={{ width: `${(p.count / perPharmacist[0].count) * 100}%` }} />
              </span>
            </div>
          ))}
        </div>
        )}
      </section>

      <ReassessmentPanel />

      <section className="panel">
        <h2>Perlu review hari ini</h2>
        {loading && <p>Memuat…</p>}
        {!loading && reviewList.length === 0 && (
          <div className="empty-box">
            <span className="empty-box-icon">{Icons.check}</span>
            <p>Tidak ada pasien dengan antibiotik yang perlu direview hari ini.</p>
          </div>
        )}
        <div className="antibiotic-list">
          {reviewList.map((a) => (
            <div key={a.id} className={`antibiotic-row antibiotic-row--${a.status.level}`}>
              <div className="antibiotic-row-main">
                <strong>{a.nama_pasien}</strong>
                <span className="muted"> · {a.nama_antibiotik}</span>
              </div>
              <span className="badge">{a.status.label}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="quick-links">
        <Link to="/assessments">+ Tambah asesmen</Link>
        <Link to="/antibiotics">+ Tambah antibiotik</Link>
        <Link to="/pio">+ Tambah PIO</Link>
      </div>
    </div>
    </>
  )
}
