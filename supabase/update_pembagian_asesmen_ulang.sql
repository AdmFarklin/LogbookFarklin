-- =====================================================================
-- MIGRASI: Pembagian jadwal asesmen ulang antar apoteker
-- Jalankan SETELAH update_jadwal_asesmen_ulang.sql. Aman dijalankan ulang.
-- =====================================================================

-- 1. Penanggung jawab ruangan (satu apoteker bisa memegang beberapa ruangan)
create table if not exists public.ward_assignments (
  ward_id bigint not null references public.wards (id) on delete cascade,
  pharmacist_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (ward_id, pharmacist_id)
);
create index if not exists ward_assignments_pharmacist_idx on public.ward_assignments (pharmacist_id);

alter table public.ward_assignments enable row level security;

drop policy if exists "ward_assignments_select_all" on public.ward_assignments;
create policy "ward_assignments_select_all"
  on public.ward_assignments for select to authenticated using (true);

-- Hanya admin yang boleh mengatur penanggung jawab ruangan (lewat halaman Admin).
drop policy if exists "ward_assignments_insert_all" on public.ward_assignments;
drop policy if exists "ward_assignments_delete_all" on public.ward_assignments;
drop policy if exists "ward_assignments_insert_admin" on public.ward_assignments;
create policy "ward_assignments_insert_admin"
  on public.ward_assignments for insert to authenticated
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "ward_assignments_delete_admin" on public.ward_assignments;
create policy "ward_assignments_delete_admin"
  on public.ward_assignments for delete to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- 2. Hasil pembagian jadwal asesmen ulang per hari
create table if not exists public.reassessment_assignments (
  tanggal date not null,
  schedule_id uuid not null references public.reassessment_schedules (id) on delete cascade,
  pharmacist_id uuid not null references public.profiles (id),
  assigned_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (tanggal, schedule_id)
);
create index if not exists reassessment_assignments_idx on public.reassessment_assignments (tanggal, pharmacist_id);

alter table public.reassessment_assignments enable row level security;

drop policy if exists "reassessment_assignments_select_all" on public.reassessment_assignments;
create policy "reassessment_assignments_select_all"
  on public.reassessment_assignments for select to authenticated using (true);

drop policy if exists "reassessment_assignments_insert_all" on public.reassessment_assignments;
create policy "reassessment_assignments_insert_all"
  on public.reassessment_assignments for insert to authenticated
  with check (assigned_by = auth.uid());

drop policy if exists "reassessment_assignments_delete_all" on public.reassessment_assignments;
create policy "reassessment_assignments_delete_all"
  on public.reassessment_assignments for delete to authenticated using (true);

-- 3. Apoteker yang mendapat bagian pasien boleh memajukan jadwal pasien tersebut
--    (jadwal bisa milik apoteker lain). Menggantikan policy update sebelumnya.
drop policy if exists "reassessment_update_own_or_admin" on public.reassessment_schedules;
create policy "reassessment_update_own_or_admin"
  on public.reassessment_schedules for update to authenticated
  using (
    pharmacist_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
    or exists (
      select 1 from public.reassessment_assignments a
      where a.schedule_id = reassessment_schedules.id and a.pharmacist_id = auth.uid()
    )
  );

-- 4. Daftar apoteker AKTIF (akun yang tidak dinonaktifkan/di-ban admin) untuk semua akun yang login.
--    Status aktif tersimpan di auth.users (banned_until), jadi dibaca lewat fungsi security definer.
--    Dipakai di panel "Bagi jadwal hari ini" dan pengaturan PJ ruangan di halaman Admin.
create or replace function public.active_pharmacists()
returns table (id uuid, full_name text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.full_name
  from public.profiles p
  join auth.users u on u.id = p.id
  where u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
  order by p.full_name;
$$;

revoke all on function public.active_pharmacists() from public;
grant execute on function public.active_pharmacists() to authenticated;
