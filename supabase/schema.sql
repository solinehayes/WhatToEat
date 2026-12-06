-- Recipees — Supabase schema.
-- Run once in the Supabase dashboard: SQL Editor → New query → paste → Run.
--
-- Accounts live in Supabase Auth (auth.users). The app logs in with a username,
-- mapped to the pseudo-email "<username>@recipees.local" (see client/src/supabase.js).
-- Recipes themselves stay in the git archive (data/), so recipe_id is not a
-- foreign key: it is the 24-hex HelloFresh recipe id.

create table if not exists public.ratings (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  recipe_id  text not null check (recipe_id ~ '^[a-f0-9]{24}$'),
  rating     text not null check (rating in ('star', 'down')),
  updated_at timestamptz not null default now(),
  primary key (user_id, recipe_id)
);

-- Logged-in users may use the table (RLS below narrows it to their own rows);
-- anonymous visitors get nothing. Explicit because new projects may not grant
-- table privileges automatically.
revoke all on public.ratings from anon;
grant select, insert, update, delete on public.ratings to authenticated;

-- Row Level Security: each user only sees and changes their own ratings.
alter table public.ratings enable row level security;

drop policy if exists "own ratings" on public.ratings;
create policy "own ratings" on public.ratings
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Recipe archive (mirror of data/ in git, which stays the backup).
-- Written only by the sync script (server/supabase-sync.js) with the secret
-- key; logged-in users can read it.
-- ---------------------------------------------------------------------------

create table if not exists public.weeks (
  week        text primary key check (week ~ '^\d{4}-W\d{2}$'),
  week_start  date not null,
  month       int  not null,
  season      text not null check (season in ('hiver', 'printemps', 'ete', 'automne')),
  recipe_count int not null,
  fetched_at  timestamptz
);

create table if not exists public.recipes (
  id             text primary key check (id ~ '^[a-f0-9]{24}$'),
  name           text not null,
  headline       text not null default '',
  slug           text,
  url            text,
  image          text,              -- object name in the recipe-images bucket, or null
  tags           text[] not null default '{}',
  prep_time_min  int,
  total_time_min int,
  is_manual      boolean not null default false, -- saved by hand from a URL
  season         text check (season in ('hiver', 'printemps', 'ete', 'automne')), -- hand-saved only
  added_at       timestamptz,                   -- hand-saved only
  data           jsonb not null,    -- the full archived recipe (ingredients, steps…)
  updated_at     timestamptz not null default now()
);

create table if not exists public.week_recipes (
  week      text not null references public.weeks (week) on delete cascade,
  recipe_id text not null references public.recipes (id) on delete cascade,
  position  int  not null,
  is_veggie boolean not null default false,
  is_fish   boolean not null default false,
  sold_out  boolean not null default false,
  tags      text[] not null default '{}',
  primary key (week, recipe_id)
);

alter table public.weeks        enable row level security;
alter table public.recipes      enable row level security;
alter table public.week_recipes enable row level security;

revoke all on public.weeks, public.recipes, public.week_recipes from anon;
grant select on public.weeks, public.recipes, public.week_recipes to authenticated;
grant all    on public.weeks, public.recipes, public.week_recipes, public.ratings to service_role;

drop policy if exists "read weeks" on public.weeks;
create policy "read weeks" on public.weeks for select to authenticated using (true);
drop policy if exists "read recipes" on public.recipes;
create policy "read recipes" on public.recipes for select to authenticated using (true);
drop policy if exists "read week_recipes" on public.week_recipes;
create policy "read week_recipes" on public.week_recipes for select to authenticated using (true);
-- No insert/update/delete policies: only the secret key (which bypasses RLS) writes.

-- Recipe images: public bucket (readable by URL), written only by the sync script.
insert into storage.buckets (id, name, public)
values ('recipe-images', 'recipe-images', true)
on conflict (id) do nothing;
