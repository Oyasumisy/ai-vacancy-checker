-- 1. Профили пользователей (привязаны к auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  avatar_url text,
  candidate_profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Вакансии и результаты анализа (трекер)
create table if not exists public.vacancies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text,
  title text,
  company text,
  url text,
  status text not null default 'draft',
  score integer check (score is null or (score >= 0 and score <= 100)),
  raw_text text,
  analysis jsonb not null default '{}'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, client_id)
);

-- 3. Сессии мок-собеседований
create table if not exists public.interview_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  vacancy_id uuid,
  client_id text,
  messages jsonb not null default '[]'::jsonb,
  feedback jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_id),
  foreign key (user_id, vacancy_id)
    references public.vacancies (user_id, id) on delete cascade
);

-- Индексы под RLS и сортировку истории
create index if not exists vacancies_user_created_idx
  on public.vacancies (user_id, created_at desc);

create index if not exists interview_sessions_user_created_idx
  on public.interview_sessions (user_id, created_at desc);

create index if not exists interview_sessions_vacancy_idx
  on public.interview_sessions (user_id, vacancy_id);

-- Автообновление updated_at
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

drop trigger if exists set_vacancies_updated_at on public.vacancies;
create trigger set_vacancies_updated_at
  before update on public.vacancies
  for each row execute function public.handle_updated_at();

drop trigger if exists set_interview_sessions_updated_at on public.interview_sessions;
create trigger set_interview_sessions_updated_at
  before update on public.interview_sessions
  for each row execute function public.handle_updated_at();

-- Автосоздание профиля при регистрации нового пользователя
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Закрываем прямой вызов триггерных функций
revoke execute on function public.handle_updated_at() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Однократный бэкфилл для уже зарегистрированных пользователей
insert into public.profiles (id, full_name, avatar_url)
select
  id,
  coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name'),
  raw_user_meta_data ->> 'avatar_url'
from auth.users
on conflict (id) do nothing;

-- Включаем RLS
alter table public.profiles enable row level security;
alter table public.vacancies enable row level security;
alter table public.interview_sessions enable row level security;
alter table public.vacancies alter column status set default 'draft';

-- Права на таблицы (гостям закрыто)
revoke all on table public.profiles from anon, authenticated;
revoke all on table public.vacancies from anon, authenticated;
revoke all on table public.interview_sessions from anon, authenticated;

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.vacancies to authenticated;
grant select, insert, update, delete on table public.interview_sessions to authenticated;

grant select, insert, update, delete on table public.profiles to service_role;
grant select, insert, update, delete on table public.vacancies to service_role;
grant select, insert, update, delete on table public.interview_sessions to service_role;

-- Политики: public.profiles
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Политики: public.vacancies
drop policy if exists "vacancies_select_own" on public.vacancies;
create policy "vacancies_select_own"
  on public.vacancies for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "vacancies_insert_own" on public.vacancies;
create policy "vacancies_insert_own"
  on public.vacancies for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "vacancies_update_own" on public.vacancies;
create policy "vacancies_update_own"
  on public.vacancies for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "vacancies_delete_own" on public.vacancies;
create policy "vacancies_delete_own"
  on public.vacancies for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Политики: public.interview_sessions
drop policy if exists "interview_sessions_select_own" on public.interview_sessions;
create policy "interview_sessions_select_own"
  on public.interview_sessions for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "interview_sessions_insert_own" on public.interview_sessions;
create policy "interview_sessions_insert_own"
  on public.interview_sessions for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "interview_sessions_update_own" on public.interview_sessions;
create policy "interview_sessions_update_own"
  on public.interview_sessions for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "interview_sessions_delete_own" on public.interview_sessions;
create policy "interview_sessions_delete_own"
  on public.interview_sessions for delete
  to authenticated
  using ((select auth.uid()) = user_id);