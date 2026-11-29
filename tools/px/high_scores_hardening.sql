-- Hardens level_high_scores against junk posted with the public anon key.
-- Run once in the Supabase SQL editor, after schema.sql. Safe to run again.
--
-- What this does: rejects malformed rows, impossible scores and floods from
-- one device. What it cannot do: stop someone from posting a plausible fake
-- score, because the app has no secret. Real protection needs the score
-- checked on the server (an Edge Function that replays the run).

-- Server-side insert time; achieved_at is supplied by the phone.
alter table level_high_scores
  add column if not exists created_at timestamptz not null default now();

create index if not exists level_high_scores_device_level_created_idx
  on level_high_scores (player_name, level_id, created_at desc);

-- NOT VALID: checks new rows only, so existing rows are left untouched.
alter table level_high_scores drop constraint if exists level_high_scores_level_id_format;
alter table level_high_scores add constraint level_high_scores_level_id_format
  check (level_id ~ '^([1-9][0-9]{0,3}|S[1-9][0-9]{0,6})$') not valid;

-- player_name holds the app's device id: d-<time>-<random>, or local-device.
alter table level_high_scores drop constraint if exists level_high_scores_player_name_format;
alter table level_high_scores add constraint level_high_scores_player_name_format
  check (player_name ~ '^(d-[a-z0-9]{1,16}-[a-z0-9]{0,12}|local-device)$') not valid;

-- Generous ceiling: 30,000 time bonus, 1,720 hearts, and combos on the
-- largest boards stay far below this.
alter table level_high_scores drop constraint if exists level_high_scores_score_range;
alter table level_high_scores add constraint level_high_scores_score_range
  check (score between 0 and 500000) not valid;

alter table level_high_scores drop constraint if exists level_high_scores_not_future;
alter table level_high_scores add constraint level_high_scores_not_future
  check (achieved_at <= created_at + interval '10 minutes') not valid;

-- At most 30 scores per device per board per hour.
create or replace function level_high_scores_rate_limit()
returns trigger
language plpgsql
as $$
begin
  if (
    select count(*)
    from level_high_scores
    where player_name = new.player_name
      and level_id = new.level_id
      and created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception 'too many scores for this level, try again later'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists level_high_scores_rate_limit on level_high_scores;
create trigger level_high_scores_rate_limit
  before insert on level_high_scores
  for each row execute function level_high_scores_rate_limit();

-- Clients may insert but never update or delete (no policies exist for those).
