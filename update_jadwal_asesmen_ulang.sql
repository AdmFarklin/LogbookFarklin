-- =====================================================================
-- MIGRASI: Jadwal Asesmen Ulang
-- Jalankan sekali di Supabase > SQL Editor (aman dijalankan ulang).
-- Satu baris = satu jadwal pasien. next_due maju otomatis (dari aplikasi)
-- setiap asesmen ulang disimpan; is_active=false bila pasien pulang/dinonaktifkan.
-- =====================================================================

create table if not exists public.reassessment_schedules (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid references public.assessments (id) on delete set null, -- asesmen awal
  pharmacist_id uuid not null references public.profiles (id),
  ward_id bigint not null references public.wards (id),
  nama_pasien text not null,
  nomor_kamar text,
  interval_hari smallint not null check (interval_hari between 1 and 30),
  next_due date not null,
  last_done date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reassessment_due_idx on public.reassessment_schedules (is_active, next_due);
create index if not exists reassessment_pharmacist_idx on public.reassessment_schedules (pharmacist_id);
create index if not exists reassessment_ward_idx on public.reassessment_schedules (ward_id);

alter table public.reassessment_schedules enable row level security;

drop policy if exists "reassessment_select_all_authenticated" on public.reassessment_schedules;
create policy "reassessment_select_all_authenticated"
  on public.reassessment_schedules for select to authenticated using (true);

drop policy if exists "reassessment_insert_own" on public.reassessment_schedules;
create policy "reassessment_insert_own"
  on public.reassessment_schedules for insert to authenticated
  with check (pharmacist_id = auth.uid());

drop policy if exists "reassessment_update_own_or_admin" on public.reassessment_schedules;
create policy "reassessment_update_own_or_admin"
  on public.reassessment_schedules for update to authenticated
  using (
    pharmacist_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "reassessment_delete_own_or_admin" on public.reassessment_schedules;
create policy "reassessment_delete_own_or_admin"
  on public.reassessment_schedules for delete to authenticated
  using (
    pharmacist_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop trigger if exists set_reassessment_updated_at on public.reassessment_schedules;
create trigger set_reassessment_updated_at
  before update on public.reassessment_schedules
  for each row execute function public.set_updated_at();
