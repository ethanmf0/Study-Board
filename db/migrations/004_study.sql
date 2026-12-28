-- Study pages: searchable text of course files and the student's own notes, plus a written guide
-- and practice questions for every subtopic. All of it stays in this private database.

-- One row per Moodle file whose text has been read (or tried).
create table if not exists resource_texts (
  resource_id  bigint primary key references resources(id) on delete cascade,
  timemodified timestamptz,
  pages        int not null default 0,
  chars        int not null default 0,
  attempts     int not null default 0,
  error        text,
  updated_at   timestamptz not null default now()
);

-- One row per page/slide of a Moodle file, or per headed section of a Google Doc of notes.
create table if not exists study_pages (
  id          bigserial primary key,
  module_code text not null,
  source      text not null check (source in ('moodle','notes')),
  resource_id bigint references resources(id) on delete cascade,
  title       text not null default '',
  url         text not null default '',
  page        int not null,
  week        int,
  body        text not null,
  tsv         tsvector generated always as (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', left(body, 100000)), 'B')) stored
);
create index if not exists study_pages_tsv on study_pages using gin (tsv);
create index if not exists study_pages_module on study_pages (module_code, source, week);
create index if not exists study_pages_resource on study_pages (resource_id);

-- Keyed by name, not id: the topic sheet owns the subtopics and may re-create rows.
create table if not exists subtopic_guides (
  module_code text not null,
  subtopic    text not null,
  body        text not null,
  updated_at  timestamptz not null default now(),
  primary key (module_code, subtopic)
);
create table if not exists practice_questions (
  id          bigserial primary key,
  module_code text not null,
  subtopic    text not null,
  kind        text not null check (kind in ('mcq','written')),
  question    text not null,
  options     jsonb not null default '[]',
  answer      int,
  explanation text not null default '',
  sort        int not null default 0,
  retired_at  timestamptz,
  created_at  timestamptz not null default now(),
  unique (module_code, subtopic, question)
);
create index if not exists attempts_item_ref on attempts (item_ref, at desc);

-- Loads guides and questions from a plain text format, checking every item:
--   @@ MODULE | Subtopic name
--   G: guide markdown, any number of lines
--   Q: multiple-choice question
--   + the right option      (exactly one)
--   - a wrong option        (two or more)
--   > why
--   W: written question
--   > model answer, any number of lines
-- Options are stored in a fixed shuffled order so the right one has no favourite position.
create or replace function import_practice(src text) returns table (subtopics int, questions int)
language plpgsql set search_path = public as $fn$
declare
  ln text; m text; s text; mode text := ''; guide text := ''; q text; k text; why text := '';
  opts text[] := '{}'; good text; n int := 0; ns int := 0; nq int := 0; shuffled text[];
begin
  foreach ln in array string_to_array(replace(src, E'\r', '') || E'\n@@', E'\n') loop
    -- close the open question
    if q is not null and (ln like 'Q: %' or ln like 'W: %' or ln like '@@%') then
      if btrim(why) = '' then raise exception 'No explanation for "%"', q; end if;
      if k = 'mcq' then
        if good is null or cardinality(opts) < 3 then raise exception 'Need one right and two or more wrong options for "%"', q; end if;
        if (select count(distinct o) from unnest(opts) o) <> cardinality(opts) then raise exception 'Repeated option in "%"', q; end if;
        select array_agg(o order by md5(q || o)) into shuffled from unnest(opts) o;
      else shuffled := '{}'; end if;
      n := n + 1; nq := nq + 1;
      insert into practice_questions (module_code, subtopic, kind, question, options, answer, explanation, sort)
        values (m, s, k, q, to_jsonb(shuffled), case when k = 'mcq' then array_position(shuffled, good) - 1 end, btrim(why, E' \n'), n)
        on conflict (module_code, subtopic, question) do update set kind = excluded.kind, options = excluded.options,
          answer = excluded.answer, explanation = excluded.explanation, sort = excluded.sort, retired_at = null;
      q := null; good := null; opts := '{}'; why := '';
    end if;
    if ln like '@@%' then
      if m is not null and btrim(guide, E' \n') <> '' then
        insert into subtopic_guides (module_code, subtopic, body) values (m, s, btrim(guide, E' \n'))
          on conflict (module_code, subtopic) do update set body = excluded.body, updated_at = now();
      end if;
      guide := ''; mode := ''; n := 0;
      if btrim(ln) <> '@@' then
        m := btrim(split_part(substr(ln, 3), '|', 1)); s := btrim(split_part(substr(ln, 3), '|', 2));
        if not exists (select 1 from subtopics t where t.module_code = m and t.subtopic = s) then raise exception 'No subtopic "%" in %', s, m; end if;
        ns := ns + 1;
      end if;
    elsif ln like 'G: %' then mode := 'g'; guide := substr(ln, 4);
    elsif ln like 'Q: %' then mode := 'q'; k := 'mcq'; q := btrim(substr(ln, 4));
    elsif ln like 'W: %' then mode := 'q'; k := 'written'; q := btrim(substr(ln, 4));
    elsif mode = 'g' then guide := guide || E'\n' || ln;
    elsif mode = 'q' and ln like '> %' then mode := 'w'; why := substr(ln, 3);
    elsif mode = 'q' and k = 'mcq' and ln like '+ %' then
      if good is not null then raise exception 'Two right options for "%"', q; end if;
      good := btrim(substr(ln, 3)); opts := opts || good;
    elsif mode = 'q' and k = 'mcq' and ln like '- %' then opts := opts || btrim(substr(ln, 3));
    elsif mode = 'w' then why := why || E'\n' || regexp_replace(ln, '^> ?', '');
    elsif btrim(ln) <> '' then raise exception 'Unexpected line "%"', ln;
    end if;
  end loop;
  return query select ns, nq;
end $fn$;

-- Same lock-down as 002: no access through Supabase's public API roles.
alter table resource_texts enable row level security;
alter table study_pages enable row level security;
alter table subtopic_guides enable row level security;
alter table practice_questions enable row level security;
revoke all on function import_practice(text) from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on resource_texts, study_pages, subtopic_guides, practice_questions from %I', r);
      execute format('revoke all on function import_practice(text) from %I', r);
    end if;
  end loop;
end $$;
