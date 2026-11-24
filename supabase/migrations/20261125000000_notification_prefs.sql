-- Daily email digest settings (task 76).
--
-- The digest is opt-in: a user has no row until they turn it on on the Profile page.
-- Users can read their own row and change only digest_enabled. last_digest_at and the
-- unsubscribe token are written only by the digest job (secret key, bypasses RLS).
-- The unsubscribe link in each email works without signing in, through
-- unsubscribe_digest(token), which can only turn the digest off.

create table public.notification_prefs (
  user_id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  digest_enabled    boolean not null default false,
  -- Jobs scored or tailored after this time go in the next digest; null = never sent.
  last_digest_at    timestamptz,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  updated_at        timestamptz not null default now()
);
create index notification_prefs_enabled_idx on public.notification_prefs (user_id) where digest_enabled;

alter table public.notification_prefs enable row level security;
revoke all on public.notification_prefs from anon, authenticated;

-- Column grants: the token stays unreadable, so it can't be copied out of the app.
grant select (user_id, digest_enabled, last_digest_at, updated_at) on public.notification_prefs to authenticated;
grant insert (digest_enabled) on public.notification_prefs to authenticated;
grant update (digest_enabled) on public.notification_prefs to authenticated;

create policy "notification_prefs: read own" on public.notification_prefs
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy "notification_prefs: insert own" on public.notification_prefs
  for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "notification_prefs: update own" on public.notification_prefs
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create function public.notification_prefs_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end
$$;
create trigger notification_prefs_touch before update on public.notification_prefs
  for each row execute function public.notification_prefs_touch();

-- One-click unsubscribe from the email link. Returns true if a digest was turned off.
-- Only turns the digest off, so a leaked or guessed token can't do anything else.
create function public.unsubscribe_digest(p_token uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  changed integer;
begin
  update public.notification_prefs
     set digest_enabled = false
   where unsubscribe_token = p_token and digest_enabled;
  get diagnostics changed = row_count;
  return changed > 0;
end
$$;
revoke all on function public.unsubscribe_digest(uuid) from public;
grant execute on function public.unsubscribe_digest(uuid) to anon, authenticated;
