import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { todayLocal } from '../lib/date'
import PageHero, { StatCard, Icons } from './PageHero'
import WardCombobox from './WardCombobox'
import { addDays, defaultIntervalForLevel, parseInterval, MAX_INTERVAL_DAYS } from '../lib/reassessment'

const STATUS_OPTIONS = ['Asesmen Baru', 'Asesmen Ulang', 'Pulang', 'Konfirmasi']
const PAGE_SIZE = 50
const PERIOD_OPTIONS = [
  { value: 'date', label: 'Tanggal tertentu' },
  { value: 'range', label: 'Rentang tanggal' },
  { value: 'all', label: 'Semua tanggal' },
]

// Preferensi tampilan disimpan per perangkat
function readPref(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writePref(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* penyimpanan tidak tersedia */
  }
}

function fmtDateId(iso) {
  const [y, m, d] = String(iso).split('-')
  return `${d}/${m}/${y}`
}

function emptyForm(tanggal, wardId = '') {
  return {
    tanggal,
    ward_id: wardId,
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

// Jadwal asesmen ulang. interval kosong = otomatis mengikuti level ruangan (L1/L2 = 3 hari, L3 = 1 hari).
// nextDue kosong = otomatis (tanggal asesmen + interval); bisa diketik manual.
const emptySched = { aktif: true, interval: '', nextDue: '' }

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
  const [lastWardId, setLastWardId] = useState('') // ruangan asesmen terakhir milik apoteker ini
  const [rows, setRows] = useState([])
  const [period, setPeriod] = useState('date')
  const [filterDate, setFilterDate] = useState(todayStr)
  const [rangeFrom, setRangeFrom] = useState(todayStr)
  const [rangeTo, setRangeTo] = useState(todayStr)
  const [filterWard, setFilterWard] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterPharmacist, setFilterPharmacist] = useState('')
  const [pharmacists, setPharmacists] = useState([])
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [totalCount, setTotalCount] = useState(0)
  const [esoCount, setEsoCount] = useState(0)
  const [mesoCount, setMesoCount] = useState(0)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [loadingMore, setLoadingMore] = useState(false)
  const requestRef = useRef(0)
  const [form, setForm] = useState(emptyForm(todayStr))
  const [editingId, setEditingId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [copiedId, setCopiedId] = useState(null)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [moveDate, setMoveDate] = useState('')
  const [moving, setMoving] = useState(false)
  const [filterEso, setFilterEso] = useState(false)
  const [compact, setCompact] = useState(() => readPref('logbook-compact') === '1')
  const [grouped, setGrouped] = useState(() => readPref('logbook-grouped') === '1')
  const [collapsedWards, setCollapsedWards] = useState(() => new Set())
  const [expandedIds, setExpandedIds] = useState(() => new Set())
  const searchRef = useRef(null)
  const swipeRef = useRef(null)
  const startNewRef = useRef(null)
  const [updatedAt, setUpdatedAt] = useState(null)
  const [toast, setToast] = useState(null)
  const [abx, setAbx] = useState(emptyAbx)
  const [sched, setSched] = useState(emptySched)
  const [reassessSchedule, setReassessSchedule] = useState(null) // jadwal yang sedang ditindaklanjuti (dari panel)
  const [editingSchedule, setEditingSchedule] = useState(null) // jadwal aktif milik pasien yang asesmennya sedang diubah
  const scheduleReqRef = useRef(0)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    supabase
      .from('wards')
      .select('*')
      .order('level')
      .order('name')
      .then(({ data }) => setWards(data || []))
  }, [])

  // Ambil ruangan dari asesmen terakhir apoteker ini (tersimpan di database, jadi ikut di perangkat mana pun)
  useEffect(() => {
    if (!session?.user?.id) return
    supabase
      .from('assessments')
      .select('ward_id')
      .eq('pharmacist_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (data && data[0]) setLastWardId(String(data[0].ward_id))
      })
  }, [session?.user?.id])

  useEffect(() => {
    if (isMineMode) return
    supabase
      .from('profiles')
      .select('id, full_name')
      .order('full_name')
      .then(({ data }) => setPharmacists(data || []))
  }, [isMineMode])

  // Pencarian nama pasien ditunda sebentar supaya tidak memanggil server di setiap ketukan
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    loadRows(PAGE_SIZE)
    setSelectedIds(new Set())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, filterDate, rangeFrom, rangeTo, filterWard, filterStatus, filterEso, filterPharmacist, debouncedSearch, mode])

  useEffect(() => {
    if (!toast) return undefined
    const t = setTimeout(() => setToast(null), 2000)
    return () => clearTimeout(t)
  }, [toast])

  // Interval yang berlaku di form: isian manual, atau default menurut level ruangan terpilih
  const selectedWard = wards.find((w) => String(w.id) === String(form.ward_id))
  const autoInterval = defaultIntervalForLevel(selectedWard?.level)
  const effectiveInterval = sched.interval !== '' ? sched.interval : String(autoInterval)
  const parsedInterval = parseInterval(effectiveInterval)
  // Tanggal asesmen ulang berikutnya: isian ketikan manual, atau tanggal asesmen + interval
  const effectiveNext = sched.nextDue || (parsedInterval && form.tanggal ? addDays(form.tanggal, parsedInterval) : '')
  const fmtShort = (iso) => iso.split('-').reverse().join('/')

  // Dibuka dari Dashboard: siapkan form asesmen ulang (satu pasien) atau tampilkan hasil penambahan massal
  useEffect(() => {
    const target = location.state?.reassess
    const notice = location.state?.notice
    if (!isMineMode || (!target && !notice)) return
    navigate(location.pathname, { replace: true, state: null })
    if (notice) showToast(notice)
    if (target) startReassess(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, isMineMode])

  async function startReassess(schedule) {
    setEditingId(null)
    setReassessSchedule(schedule)
    const base = emptyForm(todayStr, String(schedule.ward_id))
    base.nama_pasien = schedule.nama_pasien
    base.nomor_kamar = schedule.nomor_kamar || ''
    base.status = 'Asesmen Ulang'
    setForm(base)
    setAbx(emptyAbx)
    setEditingSchedule(null)
    setSched({ aktif: true, interval: String(schedule.interval_hari), nextDue: '' })
    setError('')
    setShowForm(true)
    // Salin data klinis dari asesmen terakhir pasien ini agar tinggal diperbarui
    const { data } = await supabase
      .from('assessments')
      .select('catatan_klinis, riwayat_alergi, riwayat_obat')
      .eq('ward_id', schedule.ward_id)
      .ilike('nama_pasien', schedule.nama_pasien.replace(/[\\%_]/g, '\\$&'))
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
    if (data && data[0]) {
      setForm((f) => ({
        ...f,
        catatan_klinis: f.catatan_klinis || data[0].catatan_klinis || '',
        riwayat_alergi: f.riwayat_alergi || data[0].riwayat_alergi || '',
        riwayat_obat: f.riwayat_obat || data[0].riwayat_obat || '',
      }))
    }
  }

  // Modal form: kunci scroll halaman di belakang dan tutup dengan Esc, posisi daftar tetap
  useEffect(() => {
    if (!showForm) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => e.key === 'Escape' && setShowForm(false)
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [showForm])

  // Pintasan keyboard (laptop): "/" fokus ke pencarian, "N" asesmen baru
  useEffect(() => {
    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || showForm) return
      const tag = (e.target.tagName || '').toLowerCase()
      if (['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable) return
      if (e.key === '/') {
        e.preventDefault()
        searchRef.current?.focus()
      } else if ((e.key === 'n' || e.key === 'N') && isMineMode) {
        e.preventDefault()
        startNewRef.current?.()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showForm, isMineMode])

  function showToast(message) {
    setToast({ id: Date.now(), message })
  }

  // Terapkan semua filter yang aktif ke sebuah query asesmen
  function applyFilters(query) {
    if (period === 'date') query = query.eq('tanggal', filterDate)
    if (period === 'range') {
      const from = rangeFrom <= rangeTo ? rangeFrom : rangeTo
      const to = rangeFrom <= rangeTo ? rangeTo : rangeFrom
      query = query.gte('tanggal', from).lte('tanggal', to)
    }
    if (filterWard) query = query.eq('ward_id', Number(filterWard))
    if (filterStatus) query = query.eq('status', filterStatus)
    if (filterEso) query = query.eq('ada_eso', true)
    if (isMineMode) query = query.eq('pharmacist_id', session.user.id)
    else if (filterPharmacist) query = query.eq('pharmacist_id', filterPharmacist)
    if (debouncedSearch) query = query.ilike('nama_pasien', `%${debouncedSearch.replace(/[\\%_]/g, '\\$&')}%`)
    return query
  }

  async function loadRows(nextLimit = limit) {
    const reqId = ++requestRef.current
    const isMore = nextLimit > PAGE_SIZE
    if (isMore) setLoadingMore(true)
    else setLoading(true)

    const dataQuery = applyFilters(
      supabase.from('assessments').select('*, wards(name, level), profiles(full_name)', { count: 'exact' })
    )
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false })
      .range(0, nextLimit - 1)
    const esoQuery = applyFilters(supabase.from('assessments').select('id', { count: 'exact', head: true })).eq(
      'ada_eso',
      true
    )
    const mesoQuery = applyFilters(supabase.from('assessments').select('id', { count: 'exact', head: true })).eq(
      'meso_dilaporkan',
      true
    )
    const [dataRes, esoRes, mesoRes] = await Promise.all([dataQuery, esoQuery, mesoQuery])

    if (reqId !== requestRef.current) return // ada permintaan yang lebih baru
    if (!dataRes.error) {
      setRows(dataRes.data || [])
      setTotalCount(dataRes.count ?? (dataRes.data || []).length)
      setEsoCount(esoRes.count ?? 0)
      setMesoCount(mesoRes.count ?? 0)
      setLimit(nextLimit)
    }
    setUpdatedAt(new Date())
    setLoading(false)
    setLoadingMore(false)
  }

  const visibleRows = rows
  const periodLabel =
    period === 'date'
      ? fmtDateId(filterDate)
      : period === 'range'
      ? `${fmtDateId(rangeFrom <= rangeTo ? rangeFrom : rangeTo)} – ${fmtDateId(rangeFrom <= rangeTo ? rangeTo : rangeFrom)}`
      : 'Semua tanggal'
  const hasMore = rows.length < totalCount
  const hasActiveFilter = !!(filterWard || filterStatus || filterEso || filterPharmacist || debouncedSearch)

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

  // Pindah tanggal asesmen yang dipilih: delta = geser N hari (per baris), atau target = tanggal tujuan
  async function moveSelected({ delta = 0, target = '' }) {
    const picked = rows.filter((r) => selectedIds.has(r.id))
    const movable = picked.filter((r) => r.pharmacist_id === session.user.id || isAdmin)
    const skipped = picked.length - movable.length
    if (movable.length === 0) {
      showToast('Hanya asesmen milik Anda yang bisa dipindah tanggalnya')
      return
    }
    if (target && !/^\d{4}-\d{2}-\d{2}$/.test(target)) {
      showToast('Pilih tanggal tujuan dulu')
      return
    }
    const label = target ? `ke ${fmtDateId(target)}` : delta > 0 ? `${delta} hari ke depan` : `${-delta} hari ke belakang`
    if (!window.confirm(`Pindahkan ${movable.length} asesmen ${label}?${skipped ? `\n${skipped} asesmen milik apoteker lain dilewati.` : ''}`)) return

    setMoving(true)
    const results = await Promise.all(
      movable.map((r) => supabase.from('assessments').update({ tanggal: target || addDays(r.tanggal, delta) }).eq('id', r.id))
    )
    setMoving(false)
    const failed = results.filter((x) => x.error)
    if (failed.length) alert(`${failed.length} asesmen gagal dipindah:\n${failed[0].error.message}`)
    const okCount = movable.length - failed.length
    clearSelection()
    setMoveDate('')
    await loadRows()
    showToast(`${okCount} asesmen dipindah ${label}${skipped ? ` · ${skipped} dilewati` : ''}`)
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
    const lastWard = wards.find((w) => String(w.id) === lastWardId && w.is_active !== false)
    setForm(emptyForm(period === 'date' ? filterDate : todayStr, lastWard ? String(lastWard.id) : ''))
    setAbx(emptyAbx)
    setSched(emptySched)
    setReassessSchedule(null)
    setEditingSchedule(null)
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
    setReassessSchedule(null)
    setEditingSchedule(null)
    setSched({ aktif: false, interval: '', nextDue: '' })
    setError('')
    setShowForm(true)
    // Muat jadwal asesmen ulang aktif milik pasien ini (bila ada) agar bisa dilihat/diubah
    const reqId = ++scheduleReqRef.current
    supabase
      .from('reassessment_schedules')
      .select('*')
      .eq('is_active', true)
      .eq('ward_id', row.ward_id)
      .ilike('nama_pasien', row.nama_pasien.replace(/[\\%_]/g, '\\$&'))
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (reqId !== scheduleReqRef.current || !data || !data[0]) return
        setEditingSchedule(data[0])
        setSched({ aktif: true, interval: String(data[0].interval_hari), nextDue: data[0].next_due })
      })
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

  // Simpan jadwal asesmen ulang: buat baru, majukan (asesmen ulang dari panel), atau ubah (saat mengubah asesmen).
  // Mengembalikan teks ringkas untuk toast, atau melempar Error bila gagal.
  async function saveSchedule(assessmentId) {
    const stopped = form.status === 'Pulang' || !sched.aktif
    const existing = reassessSchedule || editingSchedule

    if (existing) {
      const patch = stopped ? { is_active: false } : { interval_hari: parsedInterval, next_due: effectiveNext }
      if (reassessSchedule) patch.last_done = form.tanggal
      if (editingSchedule && !stopped) {
        patch.ward_id = Number(form.ward_id)
        patch.nama_pasien = form.nama_pasien.trim()
        patch.nomor_kamar = form.nomor_kamar.trim() || null
      }
      const { error: err } = await supabase.from('reassessment_schedules').update(patch).eq('id', existing.id)
      if (err) throw new Error(err.message)
      return stopped ? 'jadwal asesmen ulang dihentikan' : `asesmen ulang berikutnya ${fmtShort(effectiveNext)}`
    }

    if (stopped) return null
    const { error: err } = await supabase.from('reassessment_schedules').insert({
      assessment_id: assessmentId,
      pharmacist_id: session.user.id,
      ward_id: Number(form.ward_id),
      nama_pasien: form.nama_pasien.trim(),
      nomor_kamar: form.nomor_kamar.trim() || null,
      interval_hari: parsedInterval,
      next_due: effectiveNext,
    })
    if (err) throw new Error(err.message)
    return `asesmen ulang ${fmtShort(effectiveNext)}`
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
    if (sched.aktif && form.status !== 'Pulang') {
      if (!parsedInterval) {
        setError(`Interval asesmen ulang harus bilangan bulat 1–${MAX_INTERVAL_DAYS} hari.`)
        return
      }
      if (!effectiveNext || effectiveNext < form.tanggal) {
        setError('Tanggal asesmen ulang berikutnya tidak boleh sebelum tanggal asesmen.')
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
      : await supabase.from('assessments').insert({ ...payload, pharmacist_id: session.user.id }).select('id').single()

    let abxSummary = null
    if (!result.error && !editingId && abx.aktif) abxSummary = await saveAntibiotics()

    let schedNote = null
    let schedFailed = ''
    if (!result.error) {
      try {
        schedNote = await saveSchedule(editingId || result.data?.id || null)
      } catch (err) {
        schedFailed = err.message
      }
    }

    setSaving(false)
    if (!result.error && !editingId) setLastWardId(String(payload.ward_id))
    if (result.error) {
      setError('Gagal menyimpan: ' + result.error.message)
      return
    }
    setShowForm(false)
    setReassessSchedule(null)
    setEditingSchedule(null)
    loadRows()
    if (schedFailed) {
      alert('Asesmen tersimpan, tetapi jadwal asesmen ulang gagal disimpan:\n' + schedFailed)
    }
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
      if (schedNote) parts.push(schedNote)
      showToast(parts.join(' · '))
    } else {
      const base = editingId ? 'Asesmen diperbarui' : 'Asesmen disimpan'
      showToast(schedNote ? `${base} · ${schedNote}` : base)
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

  startNewRef.current = startNew

  function toggleWardCollapsed(id) {
    setCollapsedWards((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleExpanded(id) {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Geser kartu di layar sentuh: kanan = Ubah, kiri = Hapus (hanya untuk pemilik asesmen/admin)
  function onCardTouchStart(e) {
    if (e.target.closest('input, select, textarea, button, a')) {
      swipeRef.current = null
      return
    }
    const t = e.touches[0]
    swipeRef.current = { x: t.clientX, y: t.clientY }
  }
  function onCardTouchEnd(e, row, canEdit) {
    const start = swipeRef.current
    swipeRef.current = null
    if (!start || !canEdit) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (Math.abs(dx) > 90 && Math.abs(dy) < 40) {
      if (dx > 0) startEdit(row)
      else handleDelete(row.id)
    }
  }

  function renderCard(row) {
    const isSelected = selectedIds.has(row.id)
    const statusSlug = row.status.replace(/\s+/g, '-').toLowerCase()
    const canEdit = row.pharmacist_id === session.user.id || isAdmin
    const extras = [
      row.riwayat_obat && { label: 'Riwayat obat', text: row.riwayat_obat, cls: '' },
      row.drp_terkonfirmasi && { label: 'DRP', text: row.drp_terkonfirmasi, cls: 'fbox--drp' },
      row.feedback_usul && { label: 'Feedback / usul', text: row.feedback_usul, cls: '' },
    ].filter(Boolean)
    // Tampilan padat: terapi dan alergi (informasi keselamatan) tetap tampil; sisanya lewat tombol Detail
    const showExtras = !compact || expandedIds.has(row.id)
    const hasDetail = row.catatan_klinis || row.riwayat_alergi || (showExtras && extras.length > 0)
    const urgency = row.ada_eso ? (row.meso_dilaporkan ? ' pcard--meso' : ' pcard--eso') : ''
    return (
      <article
        key={row.id}
        className={`assessment-card pcard pcard--${statusSlug}${urgency}${compact ? ' pcard--compact' : ''} ${isSelected ? 'is-selected-for-print' : ''}`}
        onTouchStart={onCardTouchStart}
        onTouchEnd={(e) => onCardTouchEnd(e, row, canEdit)}
      >
        <div className="pcard-top">
          <label className="print-checkbox no-print" title="Pilih untuk dicetak">
            <input type="checkbox" checked={isSelected} onChange={() => toggleSelected(row.id)} aria-label={`Cetak ${row.nama_pasien}`} />
          </label>
          <h3 className="pcard-name">{row.nama_pasien}</h3>
          {period !== 'date' && <span className="chip chip--date">{fmtDateId(row.tanggal)}</span>}
          {row.wards && !grouped && (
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
                  className="copyable-text therapy-text"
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
            {showExtras &&
              extras.map((x) => (
                <div key={x.label} className={`fbox ${x.cls}`}>
                  <span className="info-label">{x.label}</span>
                  <p>{x.text}</p>
                </div>
              ))}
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
          <span className="row-actions">
            {compact && extras.length > 0 && (
              <button type="button" className="link-btn" onClick={() => toggleExpanded(row.id)} aria-expanded={expandedIds.has(row.id)}>
                {expandedIds.has(row.id) ? 'Sembunyikan detail' : `Detail (${extras.length})`}
              </button>
            )}
            {canEdit && (
              <>
                <button className="link-btn" onClick={() => startEdit(row)}>
                  Ubah
                </button>
                <button className="link-btn link-btn--danger" onClick={() => handleDelete(row.id)}>
                  Hapus
                </button>
              </>
            )}
          </span>
        </div>
      </article>
    )
  }

  // Kelompok per ruangan (urutan sesuai kemunculan pertama di daftar)
  const wardGroups = (() => {
    if (!grouped) return []
    const m = new Map()
    for (const r of visibleRows) {
      const key = r.ward_id ?? 0
      if (!m.has(key)) m.set(key, { id: key, name: r.wards?.name || 'Tanpa ruangan', level: r.wards?.level, items: [] })
      m.get(key).items.push(r)
    }
    return [...m.values()]
  })()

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
            value={loading ? '—' : totalCount}
            label={isMineMode ? `Pasien saya · ${periodLabel}` : `Total pasien · ${periodLabel}`}
          />
          <StatCard icon={Icons.alert} tone="rose" value={loading ? '—' : esoCount} label="Pasien dengan ESO" />
          <StatCard icon={Icons.report} tone="violet" value={loading ? '—' : mesoCount} label="MESO dilaporkan" />
        </div>

        <div className="toolbar no-print">
          <label className="toolbar-search">
            {Icons.search}
            <input
              type="text"
              ref={searchRef}
              placeholder="Cari nama pasien…  (tekan /)"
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
          <select className="toolbar-ward" value={filterWard} onChange={(e) => setFilterWard(e.target.value)}>
            <option value="">Semua ruangan</option>
            {wards.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} (Level {w.level})
              </option>
            ))}
          </select>
          {!isMineMode && (
            <select className="toolbar-ward" value={filterPharmacist} onChange={(e) => setFilterPharmacist(e.target.value)} aria-label="Apoteker">
              <option value="">Semua apoteker</option>
              {pharmacists.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          )}
          {(hasActiveFilter || search) && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setSearch('')
                setFilterWard('')
                setFilterStatus('')
                setFilterEso(false)
                setFilterPharmacist('')
              }}
            >
              Hapus filter
            </button>
          )}
          <button type="button" className="btn-outline" onClick={() => loadRows(PAGE_SIZE)} disabled={loading}>
            {Icons.refresh} Muat ulang
          </button>
          {updatedAt && <span className="toolbar-time">Diperbarui {fmtTime(updatedAt)}</span>}
        </div>

      <div className="quick-filters no-print">
        <div className="quick-chips" role="group" aria-label="Filter cepat">
          <button
            type="button"
            className={`fchip${!filterStatus && !filterEso ? ' is-on' : ''}`}
            aria-pressed={!filterStatus && !filterEso}
            onClick={() => {
              setFilterStatus('')
              setFilterEso(false)
            }}
          >
            Semua
          </button>
          {STATUS_OPTIONS.map((st) => (
            <button
              key={st}
              type="button"
              className={`fchip${filterStatus === st ? ' is-on' : ''}`}
              aria-pressed={filterStatus === st}
              onClick={() => setFilterStatus(filterStatus === st ? '' : st)}
            >
              {st}
            </button>
          ))}
          <button
            type="button"
            className={`fchip fchip--eso${filterEso ? ' is-on' : ''}`}
            aria-pressed={filterEso}
            onClick={() => setFilterEso((v) => !v)}
          >
            Ada ESO
          </button>
        </div>
        <div className="view-toggles" role="group" aria-label="Tampilan daftar">
          <button
            type="button"
            className={`fchip${grouped ? ' is-on' : ''}`}
            aria-pressed={grouped}
            onClick={() => {
              setGrouped(!grouped)
              writePref('logbook-grouped', !grouped ? '1' : '0')
            }}
          >
            Per ruangan
          </button>
          <button
            type="button"
            className={`fchip${compact ? ' is-on' : ''}`}
            aria-pressed={compact}
            onClick={() => {
              setCompact(!compact)
              writePref('logbook-compact', !compact ? '1' : '0')
            }}
          >
            Tampilan padat
          </button>
        </div>
      </div>
      <p className="swipe-hint no-print">Geser kartu ke kanan untuk Ubah, ke kiri untuk Hapus.</p>

      {!loading && visibleRows.length > 0 && (
        <div className="print-bar no-print">
          <span className="muted">
            {selectedIds.size > 0
              ? `${selectedIds.size} pasien dipilih`
              : 'Pilih pasien untuk dicetak (referensi visite) atau dipindah tanggalnya'}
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
                <span className="move-group">
                  <button type="button" className="btn-outline" disabled={moving} onClick={() => moveSelected({ delta: -1 })} title="Mundurkan 1 hari">
                    ‹ −1 hari
                  </button>
                  <button type="button" className="btn-outline" disabled={moving} onClick={() => moveSelected({ delta: 1 })} title="Majukan 1 hari">
                    +1 hari ›
                  </button>
                  <input type="date" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} aria-label="Tanggal tujuan" />
                  <button type="button" className="btn-outline" disabled={moving || !moveDate} onClick={() => moveSelected({ target: moveDate })}>
                    {moving ? 'Memindah…' : 'Pindah ke tanggal'}
                  </button>
                </span>
              </>
            )}
          </span>
        </div>
      )}

      {showForm && (
        <div className="modal-backdrop no-print" role="dialog" aria-modal="true" aria-label="Form asesmen">
        <form className="panel-form modal-card" onSubmit={handleSubmit}>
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
              <WardCombobox
                wards={wards}
                value={form.ward_id}
                onChange={(id) => setForm((f) => ({ ...f, ward_id: id }))}
              />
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
            Jadwal Asesmen Ulang
          </div>
          {reassessSchedule && (
            <p className="abx-hint">Asesmen ulang terjadwal untuk {reassessSchedule.nama_pasien}. Setelah disimpan, jadwal berikutnya dihitung dari tanggal asesmen ini.</p>
          )}
          {editingId && !editingSchedule && (
            <p className="abx-hint">Pasien ini belum punya jadwal asesmen ulang aktif. Centang di bawah untuk membuatnya.</p>
          )}
          <label className="check-row">
            <input type="checkbox" checked={sched.aktif} onChange={(e) => setSched({ ...sched, aktif: e.target.checked })} />
            {reassessSchedule || editingSchedule ? 'Jadwal asesmen ulang aktif' : 'Jadwalkan asesmen ulang untuk pasien ini'}
          </label>
          {sched.aktif && form.status !== 'Pulang' && (
            <div className="sched-box">
              <div className="form-grid">
                <label>
                  Asesmen ulang tiap (hari)
                  <input
                    type="number"
                    min={1}
                    max={MAX_INTERVAL_DAYS}
                    value={effectiveInterval}
                    onChange={(e) => setSched({ ...sched, interval: e.target.value, nextDue: '' })}
                  />
                </label>
                <label>
                  Jadwal asesmen ulang berikutnya
                  <input
                    type="date"
                    value={effectiveNext}
                    min={form.tanggal}
                    onChange={(e) => setSched({ ...sched, nextDue: e.target.value })}
                  />
                </label>
              </div>
              <p className="abx-hint">
                {selectedWard
                  ? `Default level ${selectedWard.level}: tiap ${autoInterval} hari. `
                  : 'Pilih ruangan untuk default interval (level 1 dan 2: 3 hari, level 3: tiap hari). '}
                Interval atau tanggal bisa diketik sendiri; mengubah interval menghitung ulang tanggal.
              </p>
            </div>
          )}
          {form.status === 'Pulang' && <p className="abx-hint">Status Pulang: jadwal asesmen ulang tidak dibuat / dihentikan.</p>}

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
        </div>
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
            {search || hasActiveFilter
              ? 'Tidak ada asesmen yang cocok dengan pencarian/filter.'
              : isMineMode
              ? period === 'all' ? 'Belum ada asesmen yang kamu buat.' : 'Belum ada asesmen yang kamu buat pada periode ini.'
              : period === 'all' ? 'Belum ada asesmen.' : 'Belum ada asesmen pada periode ini.'}
          </p>
          {isMineMode && (
            <div className="empty-actions">
              <button type="button" onClick={startNew}>
                + Buat asesmen
              </button>
              {!search && !hasActiveFilter && (
                <button type="button" className="btn-outline" onClick={() => navigate('/assessments/ruangan')}>
                  Tempel dari Input per Ruangan
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="print-header">
        <span>
          <strong>Logbook Asesmen Farmasi Klinis</strong> — {periodLabel}
          {filterWard && wards.find((w) => w.id === Number(filterWard))
            ? ` — ${wards.find((w) => w.id === Number(filterWard)).name}`
            : ''}
        </span>
        <span>
          {selectedIds.size} pasien · dicetak {fmtStamp(new Date().toISOString())}
        </span>
      </div>

      {grouped ? (
        <div className="assessment-groups">
          {!loading &&
            wardGroups.map((g) => {
              const collapsed = collapsedWards.has(g.id)
              return (
                <section key={g.id} className="ward-group">
                  <button
                    type="button"
                    className="ward-group-head no-print"
                    aria-expanded={!collapsed}
                    onClick={() => toggleWardCollapsed(g.id)}
                  >
                    <span className={`ward-group-caret${collapsed ? ' is-closed' : ''}`} aria-hidden="true">
                      ▾
                    </span>
                    <strong>{g.name}</strong>
                    {g.level && <span className={`chip chip--level-${g.level}`}>L{g.level}</span>}
                    <span className="ward-group-count">{g.items.length} pasien</span>
                  </button>
                  {!collapsed && <div className="assessment-list">{g.items.map(renderCard)}</div>}
                </section>
              )
            })}
        </div>
      ) : (
        <div className="assessment-list">{!loading && visibleRows.map(renderCard)}</div>
      )}

      {!loading && rows.length > 0 && (
        <div className="load-more no-print">
          <span className="muted">
            Menampilkan {rows.length} dari {totalCount} asesmen
          </span>
          {hasMore && (
            <button type="button" className="btn-outline" onClick={() => loadRows(limit + PAGE_SIZE)} disabled={loadingMore}>
              {loadingMore ? 'Memuat…' : `Muat ${Math.min(PAGE_SIZE, totalCount - rows.length)} lagi`}
            </button>
          )}
        </div>
      )}
      </div>

      {isMineMode && !showForm && (
        <button type="button" className="fab no-print" onClick={startNew} aria-label="Asesmen baru" title="Asesmen baru (N)">
          +
        </button>
      )}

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
