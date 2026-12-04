# Logbook Apoteker Farmasi Klinis

Aplikasi web untuk mencatat asesmen pasien harian oleh apoteker klinis dan memonitor
lama penggunaan antibiotik pasien. Backend memakai **Supabase** (Postgres + Auth + Row
Level Security), frontend memakai **React + Vite**, dan hosting statis memakai
**GitHub Pages** (deploy otomatis lewat GitHub Actions).

## Ringkasan fitur (tahap 1)

- Login apoteker/admin (Supabase Auth)
- Semua apoteker bisa **melihat** logbook satu sama lain
- Setiap apoteker hanya bisa **mengubah/menghapus** catatan miliknya sendiri (admin bisa mengubah/menghapus semua, untuk koreksi)
- Form asesmen pasien harian: ruangan (otomatis menunjukkan level asesmen 1/2/3), nama pasien, diagnosa/DPJP/terapi, riwayat alergi, riwayat obat, DRP terkonfirmasi, feedback/usul, status (asesmen baru/ulang/pulang/konfirmasi)
- Monitoring antibiotik: nama pasien, nama antibiotik (input bebas), tanggal mulai → sistem otomatis menghitung **hari ke berapa** dan menandai **butuh review** pada hari ke-5, 7, 10, dan 14, serta menandai **evaluasi lanjutan** jika sudah lewat hari ke-14
- Halaman **Admin** (hanya untuk admin):
  - **Akun Apoteker** — buat akun login apoteker/admin baru, reset kata sandi, ubah nama/peran, nonaktifkan/aktifkan akun
  - **Unduh Logbook (Excel)** — tarik data asesmen per rentang tanggal ke file `.xlsx` berformat logbook (satu sheet per apoteker + JUKNIS + REKAPITULASI)
  - Pengaturan ruangan/level asesmen dan interval pemantauan antibiotik

## 1. Setup Supabase

1. Buat project baru di [supabase.com](https://supabase.com).
2. Buka **SQL Editor**, jalankan seluruh isi file [`supabase/schema.sql`](./supabase/schema.sql).
   File ini membuat semua tabel, kebijakan keamanan (RLS), dan mengisi daftar ruangan awal.
3. Jalankan juga [`supabase/admin_accounts.sql`](./supabase/admin_accounts.sql) di SQL Editor
   (menutup celah agar apoteker tidak bisa mengubah perannya sendiri menjadi admin).
4. Buat **akun admin pertama** lewat **Authentication > Users > Add user** (centang *Auto Confirm User*).
   Baris di tabel `profiles` akan otomatis terbuat. Akun apoteker berikutnya dibuat dari menu **Admin**
   di aplikasi (lihat bagian *Manajemen akun apoteker* di bawah).
5. Jadikan akun tersebut admin lewat SQL Editor:
   ```sql
   update public.profiles set role = 'admin' where id = 'UUID-USER-INI';
   ```
   UUID bisa dilihat di **Authentication > Users**.
6. Catat dua nilai ini dari **Project Settings > API**:
   - `Project URL` → jadi `VITE_SUPABASE_URL`
   - `anon public` key → jadi `VITE_SUPABASE_ANON_KEY`

   Kunci `anon` ini memang akan ikut terekspos di kode frontend — ini normal dan aman
   untuk Supabase **selama Row Level Security aktif dengan benar** (sudah diatur di
   `schema.sql`). Jangan pernah memakai `service_role` key di frontend.

## Manajemen akun apoteker (Edge Function)

Membuat akun login butuh `service_role` key, yang **tidak boleh** ada di frontend. Karena itu halaman
Admin memanggil Edge Function [`admin-users`](./supabase/functions/admin-users/index.ts) yang berjalan di
server Supabase dan selalu memeriksa dulu bahwa pemanggilnya adalah admin. Deploy sekali saja:

**Lewat dashboard (tanpa install apa pun)**
1. Supabase Dashboard > **Edge Functions** > **Deploy a new function** > **Via Editor**.
2. Beri nama function persis `admin-users`, lalu tempel seluruh isi `supabase/functions/admin-users/index.ts`.
3. Klik **Deploy**. Biarkan opsi *Verify JWT* tetap aktif.

**Lewat Supabase CLI**
```bash
npx supabase login
npx supabase link --project-ref <PROJECT-REF>
npx supabase functions deploy admin-users
```

`SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` sudah disediakan otomatis oleh Supabase untuk Edge Function —
tidak perlu diatur manual dan tidak perlu ditambahkan ke GitHub Secrets.

Cara pakai: login sebagai admin > menu **Admin > Akun Apoteker** > isi nama, email, kata sandi awal
(bisa diacak), pilih peran > **Buat akun**. Serahkan email dan kata sandi ke apoteker tersebut.
Akun yang dinonaktifkan tidak bisa login, tetapi seluruh data logbook-nya tetap tersimpan.

## Unduh logbook ke Excel

Menu **Admin > Unduh Logbook (Excel)**: pilih rentang tanggal (atau tombol *Bulan ini* / *Bulan lalu*) dan
apoteker yang disertakan, lalu **Unduh Excel**. Bila rentang tepat satu bulan penuh, nama file otomatis
`LOGBOOK_APOTEKER_FARMASI_KLINIS_<BULAN>_<TAHUN>.xlsx`.

Pemetaan kolom (sheet tiap apoteker): `TANGGAL`, `NO` (mulai dari 1 tiap ganti tanggal), `RUANGAN`,
`NAMA PASIEN, DIAGNOSA, DPJP` (nama pasien + nomor kamar), `TERAPI` (catatan klinis + riwayat alergi + riwayat obat),
`DRP TERKONFIRMASI`, `FEEDBACK USUL`, `ZONA ASESMEN` (Level 1/2/3 dari data ruangan), dan status
(`ASSES AWAL` / `ASSES LANJUTAN` / `ASSES PULANG` / `KONFIRMASI RESEP`). Blok PIO (kolom K–R) diisi dari menu PIO
(kolom checklist = dihitung di rekap). Sheet REKAPITULASI memakai rumus `COUNTIF`
yang membaca sheet apoteker sampai baris 5000.

## 2. Jalankan di komputer lokal (opsional, untuk development)

```bash
npm install
cp .env.example .env
# isi .env dengan VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY Anda
npm run dev
```

## 3. Deploy ke GitHub Pages

1. Buat repository baru di GitHub, push seluruh folder ini ke branch `main`.
2. Ubah `base` di [`vite.config.js`](./vite.config.js) sesuai nama repository Anda,
   misalnya jika nama repo adalah `logbook-farmasi-klinis`:
   ```js
   base: '/logbook-farmasi-klinis/',
   ```
3. Di GitHub, buka **Settings > Secrets and variables > Actions > New repository secret**,
   tambahkan dua secret:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Buka **Settings > Pages**, pada bagian **Source** pilih **GitHub Actions**.
5. Push ke branch `main` — workflow di `.github/workflows/deploy.yml` akan otomatis
   build dan deploy. Setelah selesai, aplikasi bisa diakses di
   `https://<username-anda>.github.io/<nama-repo>/`.

## Struktur folder

```
supabase/schema.sql       -> skema database & RLS (jalankan di Supabase SQL Editor)
.github/workflows/deploy.yml -> pipeline build + deploy ke GitHub Pages
src/supabaseClient.js     -> koneksi ke Supabase
src/context/AuthContext.jsx -> status login & profil pengguna
src/pages/                -> halaman: Login, Dashboard, Assessments, Antibiotics, Admin
src/components/AccountManager.jsx -> kelola akun apoteker (menu Admin)
src/components/ExportPanel.jsx    -> unduh logbook Excel (menu Admin)
src/lib/exportLogbook.js  -> pemetaan data & pembuatan file Excel (ExcelJS)
src/lib/juknisSheet.js    -> isi sheet JUKNIS pada file Excel
supabase/admin_accounts.sql          -> migrasi: lindungi kolom role
supabase/functions/admin-users/      -> Edge Function pengelola akun
src/lib/antibiotic.js     -> logika hitung hari ke- & status review antibiotik
```

## Pembaruan Desember 2026

Jalankan [`supabase/update_desember_2026.sql`](./supabase/update_desember_2026.sql) di SQL Editor (sekali, aman diulang).

- **Login nama pendek** — apoteker cukup mengetik `fahri`; aplikasi menambahkan `@logbook.local`. Email lengkap tetap bisa dipakai.
- **Nonaktifkan ruangan** — di Admin, ruangan yang pernah dipakai tidak bisa dihapus, tetapi bisa dinonaktifkan agar tidak muncul di form.
- **Dashboard** — asesmen hari ini/bulan ini, PIO bulan ini, dan jumlah asesmen per apoteker.
- **Filter asesmen** — periode (satu tanggal / rentang / semua tanggal), ruangan, status, apoteker, cari nama pasien; dimuat bertahap 50 data.
- **Modul PIO** — menu PIO (catat pertanyaan, jawaban, pustaka, waktu jawab, checklist). Terisi otomatis di kolom K–R file Excel dan rekap.

## Rencana lanjutan (belum dibangun)

- Modul MESO (Monitoring Efek Samping Obat) sebagai form tersendiri, sesuai JUKNIS
- Halaman untuk admin mengelola daftar ruangan tanpa harus lewat SQL
