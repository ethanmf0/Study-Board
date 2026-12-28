// Study pages: one per subtopic, bringing together the guide, questions, matching slides and notes.
import { db, plain } from "./db";
import { weekOf } from "./gdocs";

export type StudyRow = { id: number; module: string; main_topic: string; subtopic: string; description: string; level: number | null; status: string;
  evidence: string; week: string; questions: number; tried: number; right: number; last: string | null };
export type Question = { id: number; module: string; subtopic: string; kind: "mcq" | "written"; question: string; options: string[]; answer: number | null; explanation: string; last: boolean | null };
export type PageRef = { id: number; title: string; url: string; page: number; week: number | null; filename: string | null; snippet: string; body: string };

// The latest answer to each question is the one that counts.
const latest = () => db()`select distinct on (item_ref) item_ref, correct, at from attempts where item_ref like 'bank:%' and correct is not null order by item_ref, at desc`;

export async function studyList() {
  const rows = await db()`with l as (${latest()})
    select s.id, s.module_code as module, s.main_topic, s.subtopic, s.description, s.level, s.status, s.evidence, s.week,
      count(q.id)::int as questions, count(l.item_ref)::int as tried, (count(*) filter (where l.correct))::int as right, max(l.at) as last
    from subtopics s left join practice_questions q on q.module_code = s.module_code and q.subtopic = s.subtopic and q.retired_at is null
      left join l on l.item_ref = 'bank:' || q.id
    group by s.id order by s.module_code, s.sort`;
  return { subtopics: plain<StudyRow[]>(rows) };
}

const STOP = new Set("the and for with from that this what when which where why how its into over under not are was were use used using explain define describe state apply identify give each than then their there they between about lecture reading week covered cover main argument example examples".split(" "));
export const searchWords = (s: string) => [...new Set((s.toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? []).map((w) => w.replace(/[^a-z]/g, "")).filter((w) => w.length > 2 && !STOP.has(w)))];

async function findPages(module: string, source: "moodle" | "notes", name: string, description: string, week: number | null, limit: number): Promise<PageRef[]> {
  const a = searchWords(name), b = searchWords(description);
  if (!a.length && !b.length) return [];
  const main = (a.length ? a : b).join(" | "), all = [...new Set([...a, ...b])].join(" | ");
  // Same-week lecture slides first; long readings are not allowed to drown them out.
  const rows = await db()`with hit as (
      select p.id, p.title, p.url, p.page, p.week, p.body, p.resource_id, r.filename,
        (2 * ts_rank(p.tsv, to_tsquery('english', ${main}), 1) + ts_rank(p.tsv, to_tsquery('english', ${all}), 1))
        * (case when ${week}::int is null or p.week is null then 1 when p.week = ${week} then 3 else 0.6 end)
        * (case when r.id is null then 1 when r.category in ('solution','worksheet','assessment','admin','other') then 0.5
             when r.item_name ~* 'slide|lecture|handout|gloss' or r.filename ~* 'slide|lecture|^week|handout|gloss|^[0-9]+[._]|\\.pptx$' then 1.6 else 1 end) as score
      from study_pages p left join resources r on r.id = p.resource_id
      where p.module_code = ${module} and p.source = ${source} and p.tsv @@ to_tsquery('english', ${all}) and (r.id is null or r.removed_at is null) and length(p.body) > 25
    ), ranked as (select *, row_number() over (partition by coalesce(resource_id, -id) order by score desc) as n from hit)
    select id, title, url, page, week, filename, left(body, 6000) as body,
      ts_headline('english', left(body, 6000), to_tsquery('english', ${all}), 'StartSel="", StopSel="", MaxWords=32, MinWords=14') as snippet
    from ranked where n <= 3 order by score desc limit ${limit}`;
  return plain<PageRef[]>(rows);
}

const questionRows = (where: ReturnType<ReturnType<typeof db>>, order: ReturnType<ReturnType<typeof db>>) => db()`with l as (${latest()})
  select q.id, q.module_code as module, q.subtopic, q.kind, q.question, q.options, q.answer, q.explanation, l.correct as last
  from practice_questions q join subtopics s on s.module_code = q.module_code and s.subtopic = q.subtopic left join l on l.item_ref = 'bank:' || q.id
  where q.retired_at is null and ${where} ${order}`;

export async function studyTopic(id: number) {
  const sql = db();
  const [s] = await sql`select id, module_code as module, main_topic, subtopic, description, level, status, evidence, week from subtopics where id = ${id}`;
  if (!s) return null;
  const week = weekOf(s.main_topic) ?? weekOf(s.week);
  const [guide] = await sql`select body from subtopic_guides where module_code = ${s.module} and subtopic = ${s.subtopic}`;
  const [questions, slides, notes] = await Promise.all([
    questionRows(sql`s.id = ${id}`, sql`order by q.sort, q.id`),
    findPages(s.module, "moodle", s.subtopic, s.description, week, 6),
    findPages(s.module, "notes", s.subtopic, s.description, week, 4),
  ]);
  return { ...plain<StudyRow>(s), guide: (guide?.body as string) ?? "", questions: plain<Question[]>(questions), slides, notes };
}

/** A mixed test: questions you got wrong or never tried first, weakest-rated subtopics first, otherwise random. */
export async function studyTest(module: string, mainTopic: string | null, n: number) {
  const sql = db();
  const rows = await questionRows(sql`q.module_code = ${module} ${mainTopic ? sql`and s.main_topic = ${mainTopic}` : sql``}`,
    sql`order by (case when l.correct is false then 0 when l.correct is null then 1 else 3 end) + coalesce(s.level, 1) * 0.25 + random() * 1.2 limit ${Math.min(40, Math.max(1, n))}`);
  return plain<Question[]>(rows);
}

/** Free-text search across course files and notes. */
export async function studySearch(text: string, module: string | null) {
  const sql = db();
  const rows = await sql`select p.id, p.source, p.module_code as module, p.title, p.url, p.page, p.week, r.filename, left(p.body, 6000) as body,
      ts_headline('english', left(p.body, 6000), websearch_to_tsquery('english', ${text}), 'StartSel="", StopSel="", MaxWords=32, MinWords=14') as snippet
    from study_pages p left join resources r on r.id = p.resource_id
    where p.tsv @@ websearch_to_tsquery('english', ${text}) and (r.id is null or r.removed_at is null) ${module ? sql`and p.module_code = ${module}` : sql``}
    order by (p.source = 'notes') desc, ts_rank(p.tsv, websearch_to_tsquery('english', ${text}), 1) desc limit 25`;
  return plain<(PageRef & { source: string; module: string })[]>(rows);
}
