-- =====================================================================
-- MIGRASI: Manajemen akun apoteker oleh admin
-- Jalankan sekali di Supabase Dashboard > SQL Editor (aman dijalankan ulang).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Cegah apoteker menaikkan perannya sendiri menjadi admin.
--
-- Policy "profiles_update_own" di schema.sql mengizinkan pengguna mengubah
-- SELURUH kolom di baris profilnya, termasuk kolom `role`. Tanpa trigger ini,
-- siapa pun yang login bisa menjalankan
--   supabase.from('profiles').update({ role: 'admin' }).eq('id', <id-sendiri>)
-- dari konsol browser dan menjadi admin.
--
-- Perubahan `role` hanya diizinkan bila:
--   - dilakukan oleh admin, atau
--   - dilakukan tanpa sesi pengguna (SQL Editor / Edge Function service role,
--     di mana auth.uid() bernilai null).
-- ---------------------------------------------------------------------
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    if auth.uid() is not null
       and not exists (
         select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
       )
    then
      raise exception 'Hanya admin yang boleh mengubah peran akun.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- ---------------------------------------------------------------------
-- 2. Kolom yang sudah dipakai aplikasi tetapi belum ada di schema.sql.
--    (Tidak berpengaruh bila kolom/tabel sudah ada.)
-- ---------------------------------------------------------------------
alter table public.assessments add column if not exists nomor_kamar text;
alter table public.assessments add column if not exists ada_eso boolean not null default false;
alter table public.assessments add column if not exists meso_dilaporkan boolean not null default false;

-- =====================================================================
-- Langkah berikutnya: deploy Edge Function `admin-users`
-- (lihat README, bagian "Manajemen akun apoteker").
-- =====================================================================
