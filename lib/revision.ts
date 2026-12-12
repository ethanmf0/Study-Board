import raw from "@/data/revision.json";
import { hasDb, db } from "./db";

// One entry per lecture (or reading/document). Two sources, merged:
//   * repo:     notes/<id>.md → data/revision/<id>.json → data/revision.json (bundled at build, like the original)
//   * database: revision_notes (written by the AI pipeline, the MCP save_lecture_note tool or POST /api/revision)
// If both have the same id, the database copy wins (it is newer).
export type FileRef = { name: string; file?: string };
export type RevisionWeek = {
  id: string;
  course: string;
  week: string;
  title: string;
  lecturer?: string;
  summary: string[];
  notes?: string;
  keyIdeas: string[];
  flashcards: { term: string; definition: string }[];
  seminarQuestions: { question: string; modelAnswer: string }[];
  quiz: { question: string; options: string[]; answer: number; why: string }[];
  sources: string[];
  sourceFiles?: FileRef[];
  related?: FileRef[];
  kind?: "lecture" | "reading" | "document";
  created: string;
  generated?: string; // e.g. "AI (claude-opus-5-5) 2026-12-12" — shown on the note
  topics?: { name: string; subtopics: string[] }[];
};
export type RevisionIndexItem = Pick<RevisionWeek, "id" | "course" | "week" | "title" | "kind"> & {
  quizLength: number; extensive: boolean; cards: number; source: "repo" | "database";
};

const order = (w: { id: string }) => w.id.replace(/\d+/g, (n) => n.padStart(4, "0"));
const sortWeeks = <T extends { course: string; id: string }>(xs: T[]) =>
  xs.sort((a, b) => a.course.localeCompare(b.course) || order(a).localeCompare(order(b)));

export const bundled: RevisionWeek[] = sortWeeks((raw as RevisionWeek[]).slice());

const toIndex = (w: RevisionWeek, source: RevisionIndexItem["source"]): RevisionIndexItem => ({
  id: w.id, course: w.course, week: w.week, title: w.title, kind: w.kind ?? "lecture",
  quizLength: w.quiz.length, extensive: !!w.notes, cards: w.flashcards.length, source,
});

export async function revisionIndex(): Promise<RevisionIndexItem[]> {
  const map = new Map(bundled.map((w) => [w.id, toIndex(w, "repo")]));
  if (hasDb()) {
    try {
      const rows = await db()`select id, module_code, data->>'week' as week, data->>'title' as title, data->>'kind' as kind,
        jsonb_array_length(data->'quiz') as q, jsonb_array_length(data->'flashcards') as c, (coalesce(data->>'notes','') <> '') as ext
        from revision_notes`;
      for (const r of rows) map.set(r.id, { id: r.id, course: r.module_code, week: r.week, title: r.title, kind: r.kind ?? "lecture",
        quizLength: Number(r.q ?? 0), cards: Number(r.c ?? 0), extensive: r.ext, source: "database" });
    } catch (e) {
      console.error("[revision] database read failed", e instanceof Error ? e.message : e);
    }
  }
  return sortWeeks([...map.values()]);
}

export async function getWeek(id: string): Promise<RevisionWeek | undefined> {
  if (hasDb()) {
    try {
      const [row] = await db()`select data from revision_notes where id = ${id}`;
      if (row) return row.data as RevisionWeek;
    } catch (e) {
      console.error("[revision] database read failed", e instanceof Error ? e.message : e);
    }
  }
  return bundled.find((w) => w.id === id);
}

export async function allWeeks(): Promise<RevisionWeek[]> {
  const map = new Map(bundled.map((w) => [w.id, w]));
  if (hasDb()) for (const r of await db()`select data from revision_notes`) map.set((r.data as RevisionWeek).id, r.data as RevisionWeek);
  return sortWeeks([...map.values()]);
}
