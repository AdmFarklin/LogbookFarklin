import { useEffect, useState } from 'react'
import { toLoginEmail } from '../lib/username'
import { useAuth } from '../context/AuthContext'
import {
  listUsers,
  createUser,
  resetPassword,
  setUserActive,
  updateProfile,
  generatePassword,
} from '../lib/adminApi'

const ROLE_LABEL = { apoteker: 'Apoteker', admin: 'Admin' }
const MIN_PASSWORD = 8

function emptyForm() {
  return { full_name: '', email: '', password: generatePassword(), role: 'apoteker' }
}

function fmtDate(iso) {
  if (!iso) return 'Belum pernah'
  return new Date(iso).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const el = document.createElement('textarea')
    el.value = text
    document.body.appendChild(el)
    el.select()
    document.execCommand('copy')
    document.body.removeChild(el)
  }
}

export default function AccountManager() {
  const { session } = useAuth()
  const myId = session?.user?.id

  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [form, setForm] = useState(emptyForm())
  const [showPassword, setShowPassword] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')
  // Kredensial akun yang baru dibuat — ditampilkan sekali agar admin bisa menyerahkannya.
  const [created, setCreated] = useState(null)
  const [copied, setCopied] = useState(false)

  const [editingId, setEditingId] = useState(null)
  const [edit, setEdit] = useState({ full_name: '', role: 'apoteker' })
  const [resetId, setResetId] = useState(null)
  const [resetPw, setResetPw] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [rowError, setRowError] = useState('')
  const [rowNotice, setRowNotice] = useState('')

  useEffect(() => {
    load()
  }, [])

  async function load() {
    setLoading(true)
    setLoadError('')
    try {
      setUsers(await listUsers())
    } catch (e) {
      setLoadError(e.message)
    }
    setLoading(false)
  }

  async function handleCreate(e) {
    e.preventDefault()
    setCreateError('')
    setCreated(null)
    if (!form.full_name.trim()) return setCreateError('Nama lengkap wajib diisi.')
    if (!form.email.trim()) return setCreateError('Nama pengguna atau email wajib diisi.')
    if (form.password.length < MIN_PASSWORD) return setCreateError(`Kata sandi minimal ${MIN_PASSWORD} karakter.`)

    setCreating(true)
    try {
      await createUser({
        email: toLoginEmail(form.email),
        password: form.password,
        full_name: form.full_name.trim(),
        role: form.role,
      })
      setCreated({ name: form.full_name.trim(), email: toLoginEmail(form.email), password: form.password })
      setForm(emptyForm())
      setShowPassword(false)
      load()
    } catch (err) {
      setCreateError(err.message)
    }
    setCreating(false)
  }

  async function handleCopyCredentials() {
    if (!created) return
    await copyText(`Email: ${created.email}\nKata sandi: ${created.password}`)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  function startEdit(u) {
    setEditingId(u.id)
    setEdit({ full_name: u.full_name, role: u.role })
    setResetId(null)
    setRowError('')
    setRowNotice('')
  }

  async function saveEdit(u) {
    setBusyId(u.id)
    setRowError('')
    try {
      const patch = {}
      if (edit.full_name.trim() !== u.full_name) patch.full_name = edit.full_name.trim()
      if (edit.role !== u.role) patch.role = edit.role
      if (Object.keys(patch).length > 0) await updateProfile(u.id, patch)
      setEditingId(null)
      await load()
    } catch (err) {
      setRowError(err.message)
    }
    setBusyId(null)
  }

  function startReset(u) {
    setResetId(u.id)
    setResetPw(generatePassword())
    setEditingId(null)
    setRowError('')
    setRowNotice('')
  }

  async function saveReset(u) {
    setRowError('')
    if (resetPw.length < MIN_PASSWORD) return setRowError(`Kata sandi minimal ${MIN_PASSWORD} karakter.`)
    setBusyId(u.id)
    try {
      await resetPassword(u.id, resetPw)
      await copyText(resetPw)
      setRowNotice(`Kata sandi ${u.full_name} diganti menjadi "${resetPw}" (sudah disalin). Serahkan ke yang bersangkutan.`)
      setResetId(null)
    } catch (err) {
      setRowError(err.message)
    }
    setBusyId(null)
  }

  async function toggleActive(u) {
    const next = !u.active
    const msg = next
      ? `Aktifkan kembali akun ${u.full_name}?`
      : `Nonaktifkan akun ${u.full_name}? Yang bersangkutan tidak bisa login lagi, tetapi data logbook-nya tetap tersimpan.`
    if (!confirm(msg)) return
    setBusyId(u.id)
    setRowError('')
    setRowNotice('')
    try {
      await setUserActive(u.id, next)
      await load()
    } catch (err) {
      setRowError(err.message)
    }
    setBusyId(null)
  }

  return (
    <section className="admin-section">
      <h2>Akun Apoteker</h2>
      <p className="section-note">
        Buat akun login untuk apoteker baru. Akun langsung aktif — serahkan email dan kata sandinya
        ke apoteker yang bersangkutan. Akun yang dinonaktifkan tidak bisa login, tetapi data logbook-nya tetap ada.
      </p>

      <form className="account-form" onSubmit={handleCreate}>
        <label>
          Nama lengkap
          <input
            value={form.full_name}
            onChange={(e) => setForm({ ...form, full_name: e.target.value })}
            placeholder="mis. Fajar Atma"
          />
        </label>
        <label>
          Nama pengguna / email (untuk login)
          <input
            type="text"
            autoCapitalize="none"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="mis. fahri (otomatis menjadi fahri@logbook.local)"
            autoComplete="off"
          />
        </label>
        <label>
          Kata sandi awal
          <span className="account-pw">
            <input
              type={showPassword ? 'text' : 'password'}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              autoComplete="new-password"
            />
            <button type="button" className="btn-ghost" onClick={() => setShowPassword((v) => !v)}>
              {showPassword ? 'Sembunyikan' : 'Lihat'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setForm({ ...form, password: generatePassword() })
                setShowPassword(true)
              }}
            >
              Acak
            </button>
          </span>
        </label>
        <label>
          Peran
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="apoteker">Apoteker</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button type="submit" disabled={creating}>
          {creating ? 'Membuat…' : '+ Buat akun'}
        </button>
      </form>
      {createError && <p className="form-error">{createError}</p>}

      {created && (
        <div className="account-created" role="status">
          <strong>Akun {created.name} berhasil dibuat.</strong>
          <p>
            Email: <code>{created.email}</code>
            <br />
            Kata sandi: <code>{created.password}</code>
          </p>
          <p className="muted">Kata sandi hanya ditampilkan sekali ini. Salin dan serahkan sekarang.</p>
          <span className="row-actions">
            <button type="button" className="btn-ghost" onClick={handleCopyCredentials}>
              {copied ? 'Tersalin!' : 'Salin email & kata sandi'}
            </button>
            <button type="button" className="btn-ghost" onClick={() => setCreated(null)}>
              Tutup
            </button>
          </span>
        </div>
      )}

      <h3 className="account-list-title">Daftar akun ({users.length})</h3>
      {loading && <p>Memuat…</p>}
      {loadError && (
        <p className="form-error">
          Gagal memuat akun: {loadError}{' '}
          <button type="button" className="link-btn" onClick={load}>
            Coba lagi
          </button>
        </p>
      )}
      {rowError && <p className="form-error">{rowError}</p>}
      {rowNotice && <p className="save-confirm">{rowNotice}</p>}

      {!loading && !loadError && (
        <div className="account-table">
          <div className="account-row account-row--head">
            <span>Nama</span>
            <span>Email</span>
            <span>Peran</span>
            <span>Status</span>
            <span>Login terakhir</span>
            <span></span>
          </div>
          {users.map((u) => {
            const isMe = u.id === myId
            const busy = busyId === u.id
            return (
              <div className={`account-row ${u.active ? '' : 'account-row--off'}`} key={u.id}>
                {editingId === u.id ? (
                  <>
                    <input value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} />
                    <span className="account-email">{u.email}</span>
                    <select
                      value={edit.role}
                      disabled={isMe}
                      title={isMe ? 'Tidak bisa mengubah peran akun sendiri' : undefined}
                      onChange={(e) => setEdit({ ...edit, role: e.target.value })}
                    >
                      <option value="apoteker">Apoteker</option>
                      <option value="admin">Admin</option>
                    </select>
                    <span />
                    <span />
                    <span className="row-actions">
                      <button type="button" className="link-btn" disabled={busy} onClick={() => saveEdit(u)}>
                        {busy ? 'Menyimpan…' : 'Simpan'}
                      </button>
                      <button type="button" className="link-btn" onClick={() => setEditingId(null)}>
                        Batal
                      </button>
                    </span>
                  </>
                ) : (
                  <>
                    <strong>
                      {u.full_name}
                      {isMe && <span className="muted"> (Anda)</span>}
                    </strong>
                    <span className="account-email">{u.email}</span>
                    <span>{ROLE_LABEL[u.role] ?? u.role}</span>
                    <span className={u.active ? 'account-status account-status--on' : 'account-status account-status--off'}>
                      {u.active ? 'Aktif' : 'Nonaktif'}
                    </span>
                    <span className="muted">{fmtDate(u.last_sign_in_at)}</span>
                    <span className="row-actions">
                      <button type="button" className="link-btn" onClick={() => startEdit(u)}>
                        Ubah
                      </button>
                      <button type="button" className="link-btn" onClick={() => startReset(u)}>
                        Reset sandi
                      </button>
                      {!isMe && (
                        <button
                          type="button"
                          className={`link-btn ${u.active ? 'link-btn--danger' : ''}`}
                          disabled={busy}
                          onClick={() => toggleActive(u)}
                        >
                          {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      )}
                    </span>
                  </>
                )}

                {resetId === u.id && (
                  <div className="account-reset">
                    <label>
                      Kata sandi baru untuk {u.full_name}
                      <input value={resetPw} onChange={(e) => setResetPw(e.target.value)} autoComplete="off" />
                    </label>
                    <button type="button" disabled={busy} onClick={() => saveReset(u)}>
                      {busy ? 'Menyimpan…' : 'Ganti kata sandi'}
                    </button>
                    <button type="button" className="btn-ghost" onClick={() => setResetPw(generatePassword())}>
                      Acak
                    </button>
                    <button type="button" className="btn-ghost" onClick={() => setResetId(null)}>
                      Batal
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
