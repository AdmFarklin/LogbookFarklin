-- =====================================================================
-- MIGRASI: Pembagian pasien baru (antrean input massal + pembagian ke apoteker)
-- Jalankan SETELAH update_pembagian_asesmen_ulang.sql. Aman dijalankan ulang.
-- =====================================================================

create table if not exists public.new_patient_queue (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  ward_id bigint not null references public.wards (id),
  nama_pasien text not null,
  nomor_kamar text,
  created_by uuid not null references public.profiles (id),
  assigned_to uuid references public.profiles (id),
  status text not null default 'menunggu' check (status in ('menunggu', 'selesai')),
  assessment_id uuid references public.assessments (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists new_patient_queue_tanggal_idx on public.new_patient_queue (tanggal, status);
create index if not exists new_patient_queue_assigned_idx on public.new_patient_queue (assigned_to);

alter table public.new_patient_queue enable row level security;

drop policy if exists "npq_select_all" on public.new_patient_queue;
create policy "npq_select_all"
  on public.new_patient_queue for select to authenticated using (true);

-- Semua apoteker boleh menginput pasien baru (atas nama sendiri)
drop policy if exists "npq_insert_own" on public.new_patient_queue;
create policy "npq_insert_own"
  on public.new_patient_queue for insert to authenticated
  with check (created_by = auth.uid());

-- Semua apoteker boleh membagi (mengisi assigned_to) dan menandai selesai
drop policy if exists "npq_update_all" on public.new_patient_queue;
create policy "npq_update_all"
  on public.new_patient_queue for update to authenticated
  using (true) with check (true);

-- Hapus: hanya penginput atau admin
drop policy if exists "npq_delete_own_or_admin" on public.new_patient_queue;
create policy "npq_delete_own_or_admin"
  on public.new_patient_queue for delete to authenticated
  using (
    created_by = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop trigger if exists set_new_patient_queue_updated_at on public.new_patient_queue;
create trigger set_new_patient_queue_updated_at
  before update on public.new_patient_queue
  for each row execute function public.set_updated_at();
