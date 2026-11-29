-- WHAT LIVED ONLY ON THE PHONE. The guided coach's setup and the weights it
-- has learned, voice and notification choices, dismissed prompts: all of it
-- was localStorage, and signing out clears localStorage. One row per athlete
-- holds a copy; a sign-in on a cleared or new device restores from it.
create table if not exists public.athlete_device_state (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.athlete_device_state enable row level security;
drop policy if exists athlete_device_state_select_own on public.athlete_device_state;
create policy athlete_device_state_select_own on public.athlete_device_state for select using ((select auth.uid()) = owner_id);
drop policy if exists athlete_device_state_insert_own on public.athlete_device_state;
create policy athlete_device_state_insert_own on public.athlete_device_state for insert with check ((select auth.uid()) = owner_id);
drop policy if exists athlete_device_state_update_own on public.athlete_device_state;
create policy athlete_device_state_update_own on public.athlete_device_state for update using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
