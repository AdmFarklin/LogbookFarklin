import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { hitungHariKe, statusReview, EVALUATION_THRESHOLD_DAYS } from '../lib/antibiotic'
import { getSetting, SETTINGS_KEYS } from '../lib/settings'
import PageHero, { StatCard, Icons } from '../components/PageHero'

export default function Dashboard() {
  const [todayCount, setTodayCount] = useState(null)
  const [reviewList, setReviewList] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    load()
  }, [])

  async function load() {
    setLoading(true)
    const today = new Date().toISOString().slice(0, 10)
    const reviewDays = Number(await getSetting(SETTINGS_KEYS.ANTIBIOTIC_REVIEW_DAYS)) || EVALUATION_THRESHOLD_DAYS

    const { count } = await supabase
      .from('assessments')
      .select('*', { count: 'exact', head: true })
      .eq('tanggal', today)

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

    setTodayCount(count ?? 0)
    setReviewList(withStatus)
    setLoading(false)
  }

  return (
    <>
    <PageHero title="Dashboard" subtitle="Ringkasan asesmen harian dan pemantauan antibiotik" />
    <div className="page page-body">
      <div className="stats-row">
        <StatCard icon={Icons.patients} tone="teal" value={loading ? '—' : todayCount} label="Asesmen hari ini" />
        <StatCard
          icon={Icons.alert}
          tone="rose"
          value={loading ? '—' : reviewList.length}
          label="Antibiotik perlu perhatian"
        />
      </div>

      <section>
        <h2>Perlu review hari ini</h2>
        {loading && <p>Memuat…</p>}
        {!loading && reviewList.length === 0 && (
          <p className="empty-note">Tidak ada pasien dengan antibiotik yang perlu direview hari ini.</p>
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
      </div>
    </div>
    </>
  )
}
