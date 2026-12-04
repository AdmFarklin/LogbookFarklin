// Edge Function: admin-users
// Dipakai halaman Admin untuk mengelola akun apoteker.
//
// Kenapa perlu Edge Function? Membuat akun login butuh `service_role` key, dan key itu
// TIDAK boleh ada di frontend (GitHub Pages bersifat publik). Function ini berjalan di
// server Supabase, memeriksa dulu bahwa pemanggil adalah admin, baru mengerjakan permintaan.
//
// Aksi (body JSON: { action, ... }):
//   list            -> daftar semua akun
//   create          -> { email, password, full_name, role? }
//   reset_password  -> { user_id, password }
//   set_active      -> { user_id, active }          (nonaktifkan / aktifkan akun)
//   update_profile  -> { user_id, full_name?, role? }

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const ROLES = ['apoteker', 'admin']
const MIN_PASSWORD = 8
// ~100 tahun: cara Supabase "menonaktifkan" akun (ban) tanpa menghapus datanya
const BAN_FOREVER = '876000h'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

    // --- 1. Pastikan pemanggil sudah login ---
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!token) throw new HttpError(401, 'Belum login.')
    const { data: caller, error: callerErr } = await admin.auth.getUser(token)
    if (callerErr || !caller?.user) throw new HttpError(401, 'Sesi tidak valid, silakan login ulang.')

    // --- 2. Pastikan pemanggil adalah admin (dicek dari database, bukan dari klaim di token) ---
    const { data: callerProfile } = await admin
      .from('profiles')
      .select('role')
      .eq('id', caller.user.id)
      .single()
    if (callerProfile?.role !== 'admin') throw new HttpError(403, 'Hanya admin yang boleh mengelola akun.')
    const callerId = caller.user.id

    const body = await req.json().catch(() => ({}))
    const action = body?.action

    // ------------------------------------------------------------------
    if (action === 'list') {
      const users: any[] = []
      for (let page = 1; page <= 20; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
        if (error) throw error
        users.push(...data.users)
        if (data.users.length < 1000) break
      }
      const { data: profiles, error: pErr } = await admin.from('profiles').select('id, full_name, role')
      if (pErr) throw pErr
      const byId = new Map((profiles ?? []).map((p) => [p.id, p]))
      const now = Date.now()
      const rows = users
        .map((u) => {
          const p = byId.get(u.id)
          return {
            id: u.id,
            email: u.email,
            full_name: p?.full_name ?? u.email,
            role: p?.role ?? 'apoteker',
            active: !(u.banned_until && new Date(u.banned_until).getTime() > now),
            last_sign_in_at: u.last_sign_in_at ?? null,
            created_at: u.created_at,
          }
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'id'))
      return json({ users: rows })
    }

    // ------------------------------------------------------------------
    if (action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase()
      const password = String(body.password ?? '')
      const fullName = String(body.full_name ?? '').trim()
      const role = body.role ?? 'apoteker'

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Format email tidak valid.')
      if (!fullName) throw new HttpError(400, 'Nama lengkap wajib diisi.')
      if (password.length < MIN_PASSWORD) throw new HttpError(400, `Kata sandi minimal ${MIN_PASSWORD} karakter.`)
      if (!ROLES.includes(role)) throw new HttpError(400, 'Peran tidak valid.')

      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true, // langsung aktif, tidak perlu verifikasi email
        user_metadata: { full_name: fullName },
      })
      if (error) {
        const msg = /already|registered|exists/i.test(error.message)
          ? 'Email ini sudah terdaftar.'
          : error.message
        throw new HttpError(400, msg)
      }

      // Trigger handle_new_user sudah membuat baris profiles (role default 'apoteker').
      // Pakai upsert supaya tetap benar walau trigger belum terpasang.
      const { error: pErr } = await admin
        .from('profiles')
        .upsert({ id: data.user.id, full_name: fullName, role })
      if (pErr) throw pErr

      return json({ user: { id: data.user.id, email, full_name: fullName, role } })
    }

    // ------------------------------------------------------------------
    if (action === 'reset_password') {
      const userId = String(body.user_id ?? '')
      const password = String(body.password ?? '')
      if (!userId) throw new HttpError(400, 'user_id wajib diisi.')
      if (password.length < MIN_PASSWORD) throw new HttpError(400, `Kata sandi minimal ${MIN_PASSWORD} karakter.`)
      const { error } = await admin.auth.admin.updateUserById(userId, { password })
      if (error) throw new HttpError(400, error.message)
      return json({ ok: true })
    }

    // ------------------------------------------------------------------
    if (action === 'set_active') {
      const userId = String(body.user_id ?? '')
      if (!userId) throw new HttpError(400, 'user_id wajib diisi.')
      if (userId === callerId && !body.active) throw new HttpError(400, 'Anda tidak bisa menonaktifkan akun sendiri.')
      const { error } = await admin.auth.admin.updateUserById(userId, {
        ban_duration: body.active ? 'none' : BAN_FOREVER,
      })
      if (error) throw new HttpError(400, error.message)
      return json({ ok: true })
    }

    // ------------------------------------------------------------------
    if (action === 'update_profile') {
      const userId = String(body.user_id ?? '')
      if (!userId) throw new HttpError(400, 'user_id wajib diisi.')
      const patch: Record<string, string> = {}
      if (body.full_name !== undefined) {
        const name = String(body.full_name).trim()
        if (!name) throw new HttpError(400, 'Nama lengkap tidak boleh kosong.')
        patch.full_name = name
      }
      if (body.role !== undefined) {
        if (!ROLES.includes(body.role)) throw new HttpError(400, 'Peran tidak valid.')
        if (userId === callerId && body.role !== 'admin') {
          throw new HttpError(400, 'Anda tidak bisa menurunkan peran akun sendiri.')
        }
        patch.role = body.role
      }
      if (Object.keys(patch).length === 0) throw new HttpError(400, 'Tidak ada perubahan.')
      const { error } = await admin.from('profiles').update(patch).eq('id', userId)
      if (error) throw new HttpError(400, error.message)
      return json({ ok: true })
    }

    throw new HttpError(400, 'Aksi tidak dikenal.')
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error(e)
    return json({ error: 'Terjadi kesalahan di server.' }, 500)
  }
})
