-- Job preferences (story 14): what the user is looking for, saved per user.
--
-- One row per user, created the first time they save the form. The checks here repeat the
-- limits in src/lib/preferences.ts so a client that skips the app can't store junk.
-- min_salary is a yearly amount in whole currency units (null = no minimum).
-- daily_application_cap is read by the submission service (Epic 5); default 10, max 50.

create table public.job_preferences (
  user_id               uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  target_titles         text[] not null default '{}',
  locations             text[] not null default '{}',
  remote                text not null default 'any',
  min_salary            integer,
  seniority             text[] not null default '{}',
  excluded_companies    text[] not null default '{}',
  daily_application_cap integer not null default 10,
  updated_at            timestamptz not null default now(),
  constraint job_preferences_remote_chk check (remote in ('any', 'remote', 'hybrid', 'onsite')),
  constraint job_preferences_salary_chk check (min_salary is null or (min_salary >= 0 and min_salary <= 10000000)),
  constraint job_preferences_cap_chk check (daily_application_cap between 0 and 50),
  constraint job_preferences_seniority_chk check (seniority <@ array['intern', 'junior', 'mid', 'senior', 'staff', 'lead', 'executive']::text[]),
  constraint job_preferences_titles_chk check (cardinality(target_titles) <= 20),
  constraint job_preferences_locations_chk check (cardinality(locations) <= 20),
  constraint job_preferences_excluded_chk check (cardinality(excluded_companies) <= 100)
);

alter table public.job_preferences enable row level security;
revoke all on public.job_preferences from anon, authenticated;
grant select, insert, update on public.job_preferences to authenticated;

create policy "job_preferences: read own" on public.job_preferences
  for select to authenticated using (user_id = (select auth.uid()));
create policy "job_preferences: insert own" on public.job_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "job_preferences: update own" on public.job_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create function public.job_preferences_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end
$$;
create trigger job_preferences_touch before update on public.job_preferences
  for each row execute function public.job_preferences_touch();
