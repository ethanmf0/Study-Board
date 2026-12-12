-- Study Board schema v1. Applied by scripts/migrate.mjs (tracked in schema_migrations).
-- Conventions:
--   source        'moodle' | 'manual' | 'ai' | 'repo'   (where a row came from)
--   moodle_key    stable id of the Moodle object, e.g. 'assign:1234', 'file:5678:slides.pdf'
--   Rows that came from Moodle are never deleted by sync: they get removed_at set instead,
--   so manual edits and links (notes, mastery, attempts) survive Moodle changes.

create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists app_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  level text not null check (level in ('info','warn','error')),
  scope text not null,
  message text not null,
  detail jsonb
);
create index if not exists app_log_at on app_log (at desc);

create table if not exists sync_runs (
  id bigserial primary key,
  kind text not null,                -- 'moodle' | 'timetable' | 'ai' | 'email'
  trigger text not null default 'manual', -- 'cron' | 'manual' | 'api'
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','ok','partial','failed')),
  stats jsonb not null default '{}',
  changes jsonb not null default '[]',
  errors jsonb not null default '[]'
);
create index if not exists sync_runs_kind on sync_runs (kind, started_at desc);

create table if not exists modules (
  code text primary key,             -- SOCS0030
  name text not null,
  moodle_id integer unique,
  moodle_shortname text,
  moodle_fullname text,
  url text,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists sections (
  moodle_id integer primary key,
  module_code text not null references modules(code) on delete cascade,
  idx integer not null,
  name text not null,
  summary text not null default '',
  week integer,                      -- parsed teaching week, if any
  removed_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Every Moodle activity/resource item and every file inside it (one row per file; non-file items have filename '').
create table if not exists resources (
  id bigserial primary key,
  moodle_key text not null unique,   -- 'cm:<cmid>:<filename>'
  module_code text not null references modules(code) on delete cascade,
  section_id integer,
  section_name text not null default '',
  week integer,
  cm_id integer not null,
  modname text not null,             -- resource, url, page, folder, book, assign, quiz, forum, lti ...
  item_name text not null,
  filename text not null default '',
  fileurl text,                      -- Moodle pluginfile URL (no token)
  external_url text,                 -- for url modules
  mimetype text,
  filesize bigint,
  timemodified timestamptz,
  description text not null default '',
  category text not null default 'other', -- lecture | worksheet | solution | reading | assessment | admin | other
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  changed_at timestamptz,            -- last time size/timemodified changed
  removed_at timestamptz
);
create index if not exists resources_module on resources (module_code, week);

create table if not exists assessments (
  id bigserial primary key,
  moodle_key text unique,            -- 'assign:<id>' | 'event:<id>' | null for manual
  source text not null check (source in ('moodle','manual')),
  module_code text,
  title text not null,
  kind text not null default 'coursework', -- coursework | exam | quiz | test | presentation | other
  due_at timestamptz,
  due_status text not null default 'confirmed' check (due_status in ('confirmed','manual','estimated')),
  previous_due_at timestamptz,       -- set when Moodle changes the date
  due_changed_at timestamptz,
  opens_at timestamptz,
  weighting numeric,                 -- percent of module, null = unknown (never guessed)
  weighting_source text,             -- 'manual' | 'moodle' | null
  format text,
  topics text,
  url text,
  instructions text,
  status text not null default 'not_started' check (status in ('not_started','in_progress','submitted','graded')),
  submission_status text,            -- from Moodle when available
  mark text,
  mark_percent numeric,
  mark_source text,                  -- 'moodle' | 'estimate'
  feedback text,
  overrides jsonb not null default '{}', -- manual edits that sync must not overwrite
  notes text,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists readings (
  id bigserial primary key,
  moodle_key text unique,
  source text not null check (source in ('moodle','manual','talis')),
  module_code text,
  week integer,
  section_name text not null default '',
  title text not null,
  author text,
  publication text,
  url text,
  resource_id bigint references resources(id) on delete set null,
  topic text,
  kind text not null default 'reading',  -- reading | essential | further | resource
  status text not null default 'to_read' check (status in ('to_read','reading','done','skipped')),
  due_at timestamptz,
  instructions text not null default '',
  summary_md text,
  summary_at timestamptz,
  summary_source text,               -- 'ai-batch' | 'mcp' | 'manual'
  overrides jsonb not null default '{}',
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists announcements (
  moodle_key text primary key,
  module_code text,
  subject text not null,
  message text not null default '',
  author text,
  posted_at timestamptz,
  url text,
  first_seen timestamptz not null default now()
);

create table if not exists grades (
  id bigserial primary key,
  moodle_key text unique,
  source text not null check (source in ('moodle','manual','estimate')),
  module_code text,
  item_name text not null,
  item_type text,
  grade text,
  percent numeric,
  range text,
  weight text,                       -- as reported by Moodle (may be blank)
  feedback text,
  graded_at timestamptz,
  is_course_total boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per lecture we intend to write notes for (the "lecture inventory").
create table if not exists lectures (
  id text primary key,               -- SOCS0030-week-3
  module_code text not null references modules(code) on delete cascade,
  week integer,
  title text not null,
  resource_ids bigint[] not null default '{}',   -- slide files
  related_ids bigint[] not null default '{}',    -- worksheets, solutions
  status text not null default 'pending' check (status in ('pending','queued','done','failed','skipped')),
  priority integer not null default 0,
  attempts integer not null default 0,
  last_error text,
  batch_id text,
  queued_at timestamptz,
  generated_at timestamptz,
  source_changed_at timestamptz,     -- slides changed after notes were written
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Generated notes + revision material (same shape as data/revision/*.json).
create table if not exists revision_notes (
  id text primary key,
  module_code text not null,
  data jsonb not null,
  markdown text,                     -- authored note (notes/README.md format)
  source text not null check (source in ('ai-batch','mcp','repo','manual')),
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists topics (
  id bigserial primary key,
  module_code text not null,
  parent_id bigint references topics(id) on delete cascade,
  lecture_id text,
  week integer,
  kind text not null default 'subtopic' check (kind in ('topic','subtopic','objective')),
  name text not null,
  sort integer not null default 0,
  quantitative boolean not null default false,
  status text not null default 'unassessed',  -- overall mastery
  theory_mastery text not null default 'unassessed',
  problem_mastery text not null default 'unassessed',
  last_reviewed timestamptz,
  notes text,
  source text not null default 'ai',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists topics_unique on topics (module_code, coalesce(parent_id, 0), lower(name));

create table if not exists mastery_events (
  id bigserial primary key,
  topic_id bigint not null references topics(id) on delete cascade,
  at timestamptz not null default now(),
  field text not null,               -- status | theory_mastery | problem_mastery
  from_level text,
  to_level text not null,
  source text not null default 'manual', -- manual | suggestion-accepted | mcp
  note text
);

create table if not exists weaknesses (
  id bigserial primary key,
  module_code text,
  topic_id bigint references topics(id) on delete set null,
  lecture_id text,
  kind text not null default 'weakness' check (kind in ('weakness','misconception','question')),
  description text not null,
  occurrences integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  resolved_at timestamptz,
  source text not null default 'manual'   -- manual | quiz | feedback | mcp
);

create table if not exists attempts (
  id bigserial primary key,
  at timestamptz not null default now(),
  lecture_id text,
  topic_id bigint references topics(id) on delete set null,
  item_type text not null check (item_type in ('quiz','question','flashcard','worksheet')),
  item_ref text not null,            -- e.g. 'quiz:3'
  correct boolean,
  confidence integer,                -- 1..3 for flashcards / self-marking
  answer text,
  feedback text,
  session_id text
);
create index if not exists attempts_lecture on attempts (lecture_id, at desc);

create table if not exists plan_tasks (
  id bigserial primary key,
  day date not null,
  title text not null,
  why text,
  module_code text,
  topic text,
  activity text,
  minutes integer not null default 30,
  link text,
  start_at timestamptz,
  status text not null default 'todo' check (status in ('todo','done','postponed','dropped')),
  source text not null default 'auto' check (source in ('auto','manual')),
  auto_key text,                     -- dedupe key for generated tasks
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists plan_tasks_auto on plan_tasks (day, auto_key) where auto_key is not null;

create table if not exists commitments (
  id bigserial primary key,
  title text not null,
  weekday integer,                   -- 0=Sun..6=Sat for weekly; null for one-off
  on_date date,
  start_time text not null,          -- 'HH:MM' Europe/London
  end_time text not null,
  location text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists office_hours (
  id bigserial primary key,
  module_code text,
  staff_name text not null,
  role text,
  email text,
  location text,
  times text,
  booking_url text,
  notes text,
  source text not null default 'manual',
  created_at timestamptz not null default now()
);

create table if not exists timetable_events (
  uid text primary key,
  start_at timestamptz not null,
  end_at timestamptz not null,
  title text not null,
  location text not null default '',
  detail text not null default '',
  module_code text,
  kind text not null default 'Class',
  updated_at timestamptz not null default now()
);
create index if not exists timetable_start on timetable_events (start_at);

create table if not exists voice_notes (
  id bigserial primary key,
  at timestamptz not null default now(),
  module_code text,
  lecture_id text,
  topic text,
  title text,
  transcript text not null default '',
  audio bytea,
  audio_mime text,
  duration_s integer
);

create table if not exists ai_jobs (
  id bigserial primary key,
  provider_batch_id text unique,
  kind text not null,                -- lecture-notes | reading-summary
  item_ids text[] not null,
  status text not null default 'submitted', -- submitted | ended | collected | failed
  model text not null,
  submitted_at timestamptz not null default now(),
  collected_at timestamptz,
  input_tokens bigint,
  output_tokens bigint,
  est_cost_usd numeric,
  error text
);

create table if not exists email_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null default 'daily',
  status text not null,
  error text
);
