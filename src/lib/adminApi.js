import { supabase } from '../supabaseClient'

/**
 * Memanggil Edge Function `admin-users` (lihat supabase/functions/admin-users).
 * Function itu yang memegang service_role key dan memastikan pemanggil adalah admin.
 */
async function call(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('quick-function', {
    body: { action, ...payload },
  })

  if (error) {
    let message = error.message
    // Respons non-2xx: pesan sebenarnya ada di body JSON
    try {
      const body = await error.context.json()
      message = body?.error || body?.message || message
      if (body?.code === 'NOT_FOUND') {
        message = 'Edge Function "admin-users" belum di-deploy di Supabase. Lihat README bagian Manajemen akun apoteker.'
      }
    } catch {
      if (/failed to send a request/i.test(message)) {
        message =
          'Tidak bisa menghubungi Edge Function "admin-users". Pastikan sudah di-deploy dan koneksi internet aktif.'
      }
    }
    throw new Error(message)
  }
  if (data?.error) throw new Error(data.error)
  return data
}

export async function listUsers() {
  const data = await call('list')
  return data.users
}

export function createUser({ email, password, full_name, role }) {
  return call('create', { email, password, full_name, role })
}

export function resetPassword(user_id, password) {
  return call('reset_password', { user_id, password })
}

export function setUserActive(user_id, active) {
  return call('set_active', { user_id, active })
}

export function updateProfile(user_id, patch) {
  return call('update_profile', { user_id, ...patch })
}

/** Kata sandi acak 12 karakter tanpa karakter yang mudah tertukar (0/O, 1/l/I). */
export function generatePassword(length = 12) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const bytes = new Uint32Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}
