// Parse an authored lecture note (notes/README.md format) into a RevisionWeek.
// Same rules as scripts/notes2json.py, plus an optional "## Topics" section for the mastery tracker:
//   ## Topics
//   - Topic name :: subtopic one; subtopic two; subtopic three
import type { RevisionWeek, FileRef } from "../revision";

const SECTIONS = ["Summary", "Key ideas", "Notes", "Topics", "Flashcards", "Questions", "Quiz"] as const;

export type ParsedNote = RevisionWeek & { topics: { name: string; subtopics: string[] }[] };
export class NoteFormatError extends Error {}

/** Deterministic shuffle so a quiz's option order is stable across rebuilds (same as the Python script's intent). */
function seededShuffle<T>(arr: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function parseNote(text: string, links: Record<string, string> = {}): ParsedNote {
  const t = text.replace(/\r\n/g, "\n").trim() + "\n";
  const m = t.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new NoteFormatError("Note must start with front matter between --- lines.");
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  for (const k of ["id", "course", "week", "title"]) if (!meta[k]) throw new NoteFormatError(`Front matter is missing "${k}".`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,80}$/.test(meta.id)) throw new NoteFormatError("id may only contain letters, digits, '.', '_' and '-'.");

  const parts: Record<string, string> = {};
  const re = new RegExp(`^## (${SECTIONS.join("|")})\\s*$`, "gm");
  const heads = [...m[2].matchAll(re)];
  heads.forEach((h, i) => {
    const start = h.index! + h[0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index! : m[2].length;
    parts[h[1].toLowerCase()] = m[2].slice(start, end);
  });
  const bullets = (k: string) => (parts[k] ?? "").split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim());
  const pairs = (k: string) => bullets(k).map((b) => {
    const i = b.indexOf(" :: ");
    return i < 0 ? [b, ""] : [b.slice(0, i).trim(), b.slice(i + 4).trim()];
  });
  const refs = (k: string): FileRef[] => (meta[k] ?? "").split(";").map((x) => x.trim()).filter(Boolean)
    .map((name) => (links[name] ? { name, file: links[name] } : { name }));

  const quiz = bullets("quiz").map((b, i) => {
    const sep = b.lastIndexOf(" :: ");
    if (sep < 0) throw new NoteFormatError(`Quiz item ${i + 1} has no " :: why" explanation.`);
    const [q, ...opts] = b.slice(0, sep).split(" | ").map((x) => x.trim());
    const correct = opts.find((o) => o.startsWith("*"));
    if (!correct || opts.length < 2) throw new NoteFormatError(`Quiz item ${i + 1} needs at least 2 options with exactly one marked *.`);
    const clean = seededShuffle(opts.map((o) => o.replace(/^\*/, "")), meta.id + i);
    return { question: q, options: clean, answer: clean.indexOf(correct.slice(1)), why: b.slice(sep + 4).trim() };
  });

  const topics = bullets("topics").map((b) => {
    const [name, subs = ""] = b.split(" :: ");
    return { name: name.trim(), subtopics: subs.split(";").map((s) => s.trim()).filter(Boolean) };
  }).filter((x) => x.name);

  const kind = (["lecture", "reading", "document"].includes(meta.kind) ? meta.kind : "lecture") as RevisionWeek["kind"];
  return {
    id: meta.id, course: meta.course.toUpperCase(), week: meta.week, title: meta.title,
    ...(meta.lecturer ? { lecturer: meta.lecturer } : {}),
    summary: bullets("summary"), notes: (parts["notes"] ?? "").trim(), keyIdeas: bullets("key ideas"),
    flashcards: pairs("flashcards").map(([term, definition]) => ({ term, definition })),
    seminarQuestions: pairs("questions").map(([question, modelAnswer]) => ({ question, modelAnswer })),
    quiz, sources: refs("sources").map((r) => r.name), sourceFiles: refs("sources"), related: refs("related"),
    kind, created: meta.created ?? new Date().toISOString().slice(0, 10),
    ...(meta.generated ? { generated: meta.generated } : {}),
    topics,
  } as ParsedNote;
}

export type Validation = { ok: boolean; problems: string[]; warnings: string[] };

/** Quality gate for generated notes. Problems block saving; warnings are recorded. */
export function validateNote(n: ParsedNote, opts: { minNotesChars?: number } = {}): Validation {
  const problems: string[] = [], warnings: string[] = [];
  const min = opts.minNotesChars ?? 4000;
  if ((n.notes ?? "").length < min) problems.push(`Notes are too short (${(n.notes ?? "").length} chars, need ${min}+).`);
  if (n.summary.length < 1) problems.push("Summary is empty.");
  if (n.flashcards.length < 10) problems.push(`Only ${n.flashcards.length} flashcards (need 15–25).`);
  else if (n.flashcards.length < 15 || n.flashcards.length > 30) warnings.push(`${n.flashcards.length} flashcards (target 15–25).`);
  if (n.seminarQuestions.length < 3) problems.push(`Only ${n.seminarQuestions.length} practice questions (need 5–8).`);
  else if (n.seminarQuestions.length < 5) warnings.push(`${n.seminarQuestions.length} practice questions (target 5–8).`);
  if (n.quiz.length < 5) problems.push(`Only ${n.quiz.length} quiz questions (need 8–10).`);
  else if (n.quiz.length < 8) warnings.push(`${n.quiz.length} quiz questions (target 8–10).`);
  n.quiz.forEach((q, i) => { if (q.answer < 0 || q.answer >= q.options.length) problems.push(`Quiz ${i + 1}: bad answer index.`); });
  if (n.flashcards.some((f) => !f.definition)) problems.push("A flashcard is missing its ' :: ' answer.");
  if (n.seminarQuestions.some((q) => !q.modelAnswer)) problems.push("A question is missing its ' :: ' model answer.");
  if (!n.topics.length) warnings.push("No ## Topics section: the topic tracker was not updated.");
  return { ok: problems.length === 0, problems, warnings };
}
