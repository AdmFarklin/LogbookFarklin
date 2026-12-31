import { supabase } from '../supabaseClient'
import { diffDays } from './reassessment'

// Jadwal asesmen ulang dipilih manual oleh apoteker (tidak ada interval otomatis).
// Baris "tidak perlu asesmen ulang" disimpan nonaktif dengan tanggal penanda ini.
export const DISMISSED_DATE = '1970-01-01'

export const escLike = (t) => t.replace(/[\\%_]/g, '\\$&')
export const patientKey = (wardId, nama) => `${wardId}|${String(nama).trim().toLowerCase()}`
// Kolom interval_hari wajib 1..30 di database; diisi sekadar sebagai catatan jarak hari
const gap = (from, to) => Math.min(30, Math.max(1, diffDays(from, to) || 1))

export async function findActiveSchedule(wardId, nama) {
  const { data, error } = await supabase
    .from('reassessment_schedules')
    .select('*')
    .eq('is_active', true)
    .eq('ward_id', wardId)
    .ilike('nama_pasien', escLike(nama.trim()))
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) throw error
  return data?.[0] || null
}

async function updateSchedule(id, patch) {
  const { data, error } = await supabase.from('reassessment_schedules').update(patch).eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Jadwal ini milik apoteker lain dan belum dibagikan kepada Anda.')
}

// Ganti tanggal jadwal yang sudah ada (pemilik jadwal tidak berubah)
export function changeDate(id, date, today) {
  return updateSchedule(id, { next_due: date, interval_hari: gap(today, date) })
}

// Jadwalkan pasien pada tanggal pilihan: perbarui jadwal aktifnya, atau buat baru
export async function setSchedule({ wardId, nama, kamar, assessmentId, date, myId, today, done }) {
  const existing = await findActiveSchedule(wardId, nama)
  const values = { next_due: date, interval_hari: gap(today, date), pharmacist_id: myId, nomor_kamar: kamar || null }
  if (done) values.last_done = done
  if (existing) return updateSchedule(existing.id, values)
  const { error } = await supabase
    .from('reassessment_schedules')
    .insert({ ...values, assessment_id: assessmentId, ward_id: wardId, nama_pasien: nama.trim() })
  if (error) throw error
}

// Asesmen ulang selesai tanpa tanggal baru: jadwal ditutup, pasien masuk "Belum dijadwalkan"
export function finishSchedule(id, date) {
  return updateSchedule(id, { is_active: false, last_done: date })
}

// Samakan data pasien pada jadwal bila asesmennya diubah
export function renameSchedule(id, { wardId, nama, kamar }) {
  return updateSchedule(id, { ward_id: wardId, nama_pasien: nama.trim(), nomor_kamar: kamar || null })
}

export function stopSchedule(id) {
  return updateSchedule(id, { is_active: false })
}

// Tandai asesmen ini tidak perlu asesmen ulang, agar tidak muncul lagi di "Belum dijadwalkan"
export async function dismissPatient(a, myId) {
  const { error } = await supabase.from('reassessment_schedules').insert({
    assessment_id: a.id,
    pharmacist_id: myId,
    ward_id: a.ward_id,
    nama_pasien: a.nama_pasien,
    nomor_kamar: a.nomor_kamar || null,
    interval_hari: 1,
    next_due: DISMISSED_DATE,
    is_active: false,
  })
  if (error) throw error
}
