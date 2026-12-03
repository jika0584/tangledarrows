-- Newest installable app builds. The app reads this on launch and, when a
-- newer version than the installed one is listed, offers to download it.
-- Run once in the Supabase SQL editor. Safe to run again.

create table if not exists app_releases (
  platform text not null check (platform in ('android', 'ios')),
  version text not null check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  download_url text not null check (download_url ~ '^https://'),
  notes text,
  published_at timestamptz not null default now(),
  primary key (platform, version)
);

alter table app_releases enable row level security;

drop policy if exists "app releases are readable" on app_releases;
create policy "app releases are readable" on app_releases
  for select using (true);

-- Add one row per build players should install, for example:
-- insert into app_releases (platform, version, download_url, notes)
-- values ('android', '1.1.0', 'https://…/tangled-arrows-1.1.0.apk', 'Sound effects')
-- on conflict (platform, version) do update
--   set download_url = excluded.download_url, notes = excluded.notes;
