-- Scheduled job search (story 23).
--
-- job_search_boards: the company boards (Greenhouse, Lever, Ashby) a user wants searched.
-- search_runs: one row per finished search, written only by the worker; the last row is the
--   "last run" shown on the Jobs page and the next scheduled run is last run + 12 hours.
-- tasks gets a 'search_jobs' kind (job_id null). Users start one through request_job_search();
--   the worker's scheduler starts due ones through enqueue_due_searches().

-- ---------------------------------------------------------------------------
-- Boards to search
-- ---------------------------------------------------------------------------
create table public.job_search_boards (
  id              bigint generated always as identity primary key,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  board           text not null check (board in ('greenhouse', 'lever', 'ashby')),
  slug            text not null check (slug ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  region          text not null default 'us' check (region in ('us', 'eu')),
  last_checked_at timestamptz,
  last_error      text,
  created_at      timestamptz not null default now(),
  unique (user_id, board, region, slug)
);
create index job_search_boards_user_idx on public.job_search_boards (user_id);

alter table public.job_search_boards enable row level security;
revoke all on public.job_search_boards from anon, authenticated;
grant select, delete on public.job_search_boards to authenticated;
grant insert (board, slug, region) on public.job_search_boards to authenticated;

create policy "job_search_boards: read own" on public.job_search_boards
  for select to authenticated using (user_id = (select auth.uid()));
create policy "job_search_boards: add own" on public.job_search_boards
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "job_search_boards: delete own" on public.job_search_boards
  for delete to authenticated using (user_id = (select auth.uid()));

-- At most 25 boards per user, so one account can't make every search a flood of requests.
create function public.job_search_boards_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.job_search_boards where user_id = new.user_id) >= 25 then
    raise exception 'You can watch at most 25 company boards.' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger job_search_boards_limit before insert on public.job_search_boards
  for each row execute function public.job_search_boards_limit();

-- ---------------------------------------------------------------------------
-- Search history
-- ---------------------------------------------------------------------------
create table public.search_runs (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  finished_at      timestamptz not null default now(),
  trigger          text not null check (trigger in ('manual', 'schedule')),
  boards_checked   integer not null default 0,
  boards_failed    integer not null default 0,
  postings_seen    integer not null default 0,
  jobs_added       integer not null default 0,
  skipped_filtered integer not null default 0,
  skipped_duplicate integer not null default 0,
  error            text
);
create index search_runs_user_idx on public.search_runs (user_id, finished_at desc);

alter table public.search_runs enable row level security;
revoke all on public.search_runs from anon, authenticated;
grant select on public.search_runs to authenticated;
create policy "search_runs: read own" on public.search_runs
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Task queue: new kind, and at most one active search per user
-- ---------------------------------------------------------------------------
alter table public.tasks drop constraint tasks_kind_check;
alter table public.tasks add constraint tasks_kind_check check (kind in ('score_job', 'tailor_job', 'search_jobs'));
alter table public.tasks add column trigger text not null default 'manual' check (trigger in ('manual', 'schedule'));
create unique index tasks_one_active_search on public.tasks (user_id) where kind = 'search_jobs' and status in ('queued', 'running');

-- "Run job search now". Returns 'queued', 'already_queued', 'no_boards', 'no_titles' or 'too_soon'.
create function public.request_job_search()
returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.job_search_boards where user_id = me) then return 'no_boards'; end if;
  if not exists (select 1 from public.job_preferences where user_id = me and cardinality(target_titles) > 0) then return 'no_titles'; end if;
  if exists (select 1 from public.tasks where user_id = me and kind = 'search_jobs' and status in ('queued', 'running')) then
    return 'already_queued';
  end if;
  if exists (select 1 from public.search_runs where user_id = me and finished_at > now() - interval '5 minutes') then
    return 'too_soon';
  end if;
  insert into public.tasks (user_id, kind, trigger) values (me, 'search_jobs', 'manual');
  return 'queued';
end
$$;
revoke all on function public.request_job_search() from public, anon;
grant execute on function public.request_job_search() to authenticated;

-- The worker calls this at the start of each run: queues a search for everyone who has boards
-- and target titles and whose last search finished more than p_every ago (or never ran).
create function public.enqueue_due_searches(p_every interval default '12 hours')
returns integer
language plpgsql set search_path = '' as $$
declare
  queued integer;
begin
  with due as (
    select p.user_id
      from public.job_preferences p
     where cardinality(p.target_titles) > 0
       and exists (select 1 from public.job_search_boards b where b.user_id = p.user_id)
       and not exists (select 1 from public.tasks t where t.user_id = p.user_id and t.kind = 'search_jobs' and t.status in ('queued', 'running'))
       and not exists (select 1 from public.search_runs r where r.user_id = p.user_id and r.finished_at > now() - p_every)
  )
  insert into public.tasks (user_id, kind, trigger)
  select user_id, 'search_jobs', 'schedule' from due
  on conflict do nothing;
  get diagnostics queued = row_count;
  return queued;
end
$$;
revoke all on function public.enqueue_due_searches(interval) from public, anon, authenticated;
grant execute on function public.enqueue_due_searches(interval) to service_role;
