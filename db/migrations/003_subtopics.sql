-- Subtopic self-ratings mirrored from the student's Google Sheet ("SubTopic Attainment").
-- The sheet is the source of truth: each sync replaces a module's rows with what the sheet says.
-- Levels are the student's own ratings (1-5); nothing in the app changes them.

create table if not exists subtopics (
  id            bigserial primary key,
  module_code   text not null,
  main_topic    text not null default '',
  subtopic      text not null,
  description   text not null default '',
  level         int check (level between 1 and 5),
  status        text not null default '',
  last_reviewed text not null default '',
  evidence      text not null default '',
  week          text not null default '',
  sort          int not null default 0,
  updated_at    timestamptz not null default now(),
  unique (module_code, main_topic, subtopic)
);
create index if not exists subtopics_module_idx on subtopics (module_code, sort);

-- One row each time a subtopic's level changes, so progress over time can be charted.
create table if not exists subtopic_history (
  id          bigserial primary key,
  module_code text not null,
  main_topic  text not null,
  subtopic    text not null,
  level       int,
  seen_at     timestamptz not null default now()
);
create index if not exists subtopic_history_idx on subtopic_history (module_code, seen_at);

-- Same lock-down as 002: no access through Supabase's public API roles.
alter table subtopics enable row level security;
alter table subtopic_history enable row level security;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on subtopics, subtopic_history from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on subtopics, subtopic_history from authenticated;
  end if;
end $$;
