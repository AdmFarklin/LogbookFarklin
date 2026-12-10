import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import ReassessmentDistribution from './ReassessmentDistribution'

/** Tab "Asesmen Ulang" di menu Pembagian: membagi jadwal asesmen ulang yang jatuh tempo hari ini. */
export default function ReassessmentShare() {
  const { session } = useAuth()
  const today = todayLocal()
  const [rows, setRows] = useState([])
  const [wards, setWards] = useState([])
  const [pharmacists, setPharmacists] = useState([])
  const [assignments, setAssignments] = useState(() => new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('wards').select('id, name, level, is_active').order('level').order('name').then(({ data }) => setWards(data || []))
    supabase.from('profiles').select('id, full_name').order('full_name').then(({ data }) => setPharmacists(data || []))
    load()
  }, [])

  async function load() {
    setLoading(true)
    const { data, error: err } = await supabase
      .from('reassessment_schedules')
      .select('*')
      .eq('is_active', true)
      .order('next_due', { ascending: true })
    if (err) {
      setError('Jadwal asesmen ulang belum bisa dimuat. Pastikan migrasi update_jadwal_asesmen_ulang.sql sudah dijalankan.')
      setRows([])
    } else {
      setError('')
      setRows(data || [])
    }
    const { data: asg } = await supabase.from('reassessment_assignments').select('schedule_id, pharmacist_id').eq('tanggal', today)
    setAssignments(new Map((asg || []).map((a) => [a.schedule_id, a.pharmacist_id])))
    setLoading(false)
  }

  const dueCount = rows.filter((r) => r.next_due <= today).length

  return (
    <section className="panel">
      <h2>Pembagian jadwal asesmen ulang</h2>
      <p className="abx-hint">
        {loading ? 'Memuat…' : `${dueCount} pasien jatuh tempo atau terlambat hari ini.`} Setelah dibagi, tiap apoteker memilih bagiannya di panel jadwal pada{' '}
        <Link to="/">Dashboard</Link> lalu memasukkannya ke asesmen hari ini.
      </p>
      {error && <p className="form-error">{error}</p>}
      {!loading && !error && (
        <ReassessmentDistribution
          rows={rows}
          wards={wards}
          pharmacists={pharmacists}
          assignments={assignments}
          today={today}
          myId={session?.user?.id}
          onSaved={load}
        />
      )}
    </section>
  )
}
