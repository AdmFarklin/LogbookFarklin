-- =====================================================================
-- MIGRASI UPDATE (Desember 2026): nonaktifkan ruangan + modul PIO
-- Jalankan sekali di Supabase > SQL Editor (aman dijalankan ulang).
-- =====================================================================

-- 1. Ruangan: kolom is_active (ruangan nonaktif tidak muncul di form, data lama tetap utuh)
alter table public.wards add column if not exists is_active boolean not null default true;

-- 2. PIO (Pelayanan Informasi Obat)
create table if not exists public.pio_records (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null default current_date,
  pharmacist_id uuid not null references public.profiles (id),
  nama_penanya text not null,
  status_penanya text not null default 'Dokter',
  pertanyaan text not null,
  jawaban text,
  pustaka text,
  waktu_jawab text not null default 'Kurang dari 24 jam'
    check (waktu_jawab in ('Kurang dari 24 jam', 'Lebih dari 24 jam')),
  checklist boolean not null default true,   -- true = pertanyaan sudah dijawab/selesai
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pio_tanggal_idx on public.pio_records (tanggal desc);
create index if not exists pio_pharmacist_idx on public.pio_records (pharmacist_id);

alter table public.pio_records enable row level security;

drop policy if exists "pio_select_all_authenticated" on public.pio_records;
create policy "pio_select_all_authenticated"
  on public.pio_records for select to authenticated using (true);

drop policy if exists "pio_insert_own" on public.pio_records;
create policy "pio_insert_own"
  on public.pio_records for insert to authenticated
  with check (pharmacist_id = auth.uid());

drop policy if exists "pio_update_own_or_admin" on public.pio_records;
create policy "pio_update_own_or_admin"
  on public.pio_records for update to authenticated
  using (
    pharmacist_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "pio_delete_own_or_admin" on public.pio_records;
create policy "pio_delete_own_or_admin"
  on public.pio_records for delete to authenticated
  using (
    pharmacist_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop trigger if exists set_pio_updated_at on public.pio_records;
create trigger set_pio_updated_at
  before update on public.pio_records
  for each row execute function public.set_updated_at();
