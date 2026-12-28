// Mastery tracking, attempts, weakness bank and recommendations.
// Mastery levels change ONLY when you set them (or accept a suggestion). Quiz results produce
// suggestions; opening notes or attending lectures never changes mastery.
import { db, plain } from "./db";
import { MASTERY, type Mastery } from "./planner";

export const MASTERY_FIELDS = ["status", "theory_mastery", "problem_mastery"] as const;
export type MasteryField = (typeof MASTERY_FIELDS)[number];

export async function setMastery(topicId: number, field: MasteryField, level: Mastery, source = "manual", note?: string) {
  if (!MASTERY.includes(level)) throw new Error(`Unknown mastery level ${level}`);
  if (!MASTERY_FIELDS.includes(field)) throw new Error(`Unknown field ${field}`);
  const sql = db();
  const [t] = await sql`select * from topics where id = ${topicId}`;
  if (!t) throw new Error("No such topic");
  await sql.begin(async (tx) => {
    await tx`insert into mastery_events (topic_id, field, from_level, to_level, source, note) values (${topicId}, ${field}, ${t[field]}, ${level}, ${source}, ${note ?? null})`;
    await tx`update topics set ${tx({ [field]: level })}, last_reviewed = now(), updated_at = now() where id = ${topicId}`;
    // For non-quantitative topics the single overall level drives both sub-levels.
    if (field === "status" && !t.quantitative) await tx`update topics set theory_mastery = ${level} where id = ${topicId}`;
  });
}

export type AttemptIn = {
  lectureId?: string | null; topicId?: number | null; itemType: "quiz" | "question" | "flashcard" | "worksheet";
  itemRef: string; correct?: boolean | null; confidence?: number | null; answer?: string | null; feedback?: string | null; sessionId?: string | null;
  module?: string | null; question?: string; chosen?: string; correctAnswer?: string;
};

export async function recordAttempt(a: AttemptIn) {
  const sql = db();
  const [row] = await sql`insert into attempts (lecture_id, topic_id, item_type, item_ref, correct, confidence, answer, feedback, session_id)
    values (${a.lectureId ?? null}, ${a.topicId ?? null}, ${a.itemType}, ${a.itemRef}, ${a.correct ?? null}, ${a.confidence ?? null},
      ${a.answer ?? null}, ${a.feedback ?? null}, ${a.sessionId ?? null}) returning id`;
  // Topics touched by this lecture count as reviewed (review date only, NOT mastery).
  if (a.lectureId) await sql`update topics set last_reviewed = now() where lecture_id = ${a.lectureId}`;
  if (a.topicId) await sql`update topics set last_reviewed = now() where id = ${a.topicId}`;
  // Wrong quiz answers feed the weakness bank (deduplicated per question).
  if (a.correct === false && a.question) {
    const module = a.module ? a.module : a.lectureId ? (await sql`select module_code from lectures where id = ${a.lectureId} union select module_code from revision_notes where id = ${a.lectureId} limit 1`)[0]?.module_code ?? null : null;
    const desc = `${a.question}${a.chosen ? ` — you chose "${a.chosen}"` : ""}${a.correctAnswer ? `; correct: "${a.correctAnswer}"` : ""}`;
    const [ex] = await sql`select id from weaknesses where lecture_id is not distinct from ${a.lectureId ?? null} and description like ${a.question.slice(0, 120) + "%"} and resolved_at is null`;
    if (ex) await sql`update weaknesses set occurrences = occurrences + 1, last_seen = now(), description = ${desc} where id = ${ex.id}`;
    else await sql`insert into weaknesses (module_code, lecture_id, topic_id, kind, description, source) values (${module}, ${a.lectureId ?? null}, ${a.topicId ?? null}, 'misconception', ${desc}, 'quiz')`;
  }
  return Number(row.id);
}

export type Suggestion = { topicId: number; name: string; module: string; field: MasteryField; current: string; suggested: Mastery; evidence: string };

/** Suggestions from recent quiz/question/flashcard attempts. Pure scoring in suggestLevel(). */
export function suggestLevel(correct: number, total: number, distinctDays: number): Mastery | null {
  if (total < 5) return null;
  const acc = correct / total;
  if (acc >= 0.9 && total >= 10 && distinctDays >= 2) return "strong";
  if (acc >= 0.8) return "competent";
  if (acc >= 0.55) return "developing";
  return "not_understood";
}

export async function masterySuggestions(): Promise<Suggestion[]> {
  const rows = await db()`select t.id, t.name, t.module_code, t.status, t.quantitative,
      count(a.*) filter (where a.correct is not null)::int as total, count(a.*) filter (where a.correct)::int as right,
      count(distinct date_trunc('day', a.at))::int as days
    from topics t join attempts a on a.lecture_id = t.lecture_id and a.at > now() - interval '45 days' and a.item_type in ('quiz','question')
    where t.parent_id is null group by t.id`;
  const out: Suggestion[] = [];
  for (const r of rows) {
    const s = suggestLevel(r.right, r.total, r.days);
    if (!s || s === r.status) continue;
    // Only ever suggest one step at a time upwards; downward suggestions can jump.
    const cur = MASTERY.indexOf(r.status), sug = MASTERY.indexOf(s);
    const step = sug > cur && cur > 0 ? MASTERY[Math.min(sug, cur + 1)] : s;
    if (step === r.status) continue;
    out.push({ topicId: Number(r.id), name: r.name, module: r.module_code, field: "status", current: r.status, suggested: step,
      evidence: `${r.right}/${r.total} correct on this lecture's quiz/questions over ${r.days} day(s) (last 45 days).` });
  }
  return out;
}

export type Recommendation = { topicId: number; name: string; module: string; lectureId: string | null; status: string; reason: string; score: number };

export async function recommendTopics(limit = 8): Promise<Recommendation[]> {
  const sql = db();
  const rows = await sql`select t.*, (select min(due_at) from assessments a where a.module_code = t.module_code and a.due_at > now() and a.removed_at is null) as next_due,
      (select count(*)::int from weaknesses w where w.resolved_at is null and (w.topic_id = t.id or w.lecture_id = t.lecture_id)) as weak,
      (select count(*)::int from topics c where c.parent_id = t.id) as children
    from topics t where t.parent_id is null`;
  const w: Record<string, number> = { not_understood: 50, developing: 34, unassessed: 14, competent: 6, strong: 0 };
  const recs = rows.map((t) => {
    const since = t.last_reviewed ? (Date.now() - new Date(t.last_reviewed).getTime()) / 86400000 : 30;
    const due = t.next_due ? (new Date(t.next_due).getTime() - Date.now()) / 86400000 : null;
    let score = (w[t.status] ?? 10) + Math.min(since, 40) / 2 + t.weak * 6;
    const reasons = [`${String(t.status).replace("_", " ")}`];
    if (t.quantitative && MASTERY.indexOf(t.problem_mastery) < MASTERY.indexOf(t.theory_mastery)) { score += 8; reasons.push("problem-solving behind theory"); }
    if (t.weak) reasons.push(`${t.weak} logged weakness(es)`);
    if (due !== null && due < 28) { score += 28 - due; reasons.push(`assessment in ${Math.round(due)} days`); }
    if (t.week && t.week <= 3) { score += 3; reasons.push("foundation for later weeks"); }
    reasons.push(t.last_reviewed ? `last reviewed ${Math.round(since)} days ago` : "never reviewed");
    return { topicId: Number(t.id), name: t.name, module: t.module_code, lectureId: t.lecture_id, status: t.status, reason: reasons.join("; "), score };
  }).filter((r) => r.status !== "strong" || r.score > 25);
  return recs.sort((a, b) => b.score - a.score).slice(0, limit);
}

export async function topicTree(module?: string) {
  const sql = db();
  const rows = await sql`select t.*,
      (select count(*)::int from attempts a where a.lecture_id = t.lecture_id) as attempts,
      (select count(*)::int from weaknesses w where w.resolved_at is null and (w.topic_id = t.id)) as weak
    from topics t where ${module ? sql`t.module_code = ${module}` : sql`true`}
    order by t.module_code, t.week nulls last, t.parent_id nulls first, t.sort, t.id`;
  return plain<Record<string, unknown>[]>(rows);
}
