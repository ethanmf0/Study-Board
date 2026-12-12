import raw from "@/data/revision.json";

// One entry per lecture, written by Claude from the Moodle slides (data/revision/*.json,
// merged at build). `notes` is the full lecture write-up in Markdown; `sourceFiles`
// link back to the original Moodle files so anyone (or Claude) can cross-check.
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
};
export type RevisionIndexItem = Pick<RevisionWeek, "id" | "course" | "week" | "title" | "kind"> & { quizLength: number; extensive: boolean };

const order = (w: RevisionWeek) => w.id.replace(/\d+/g, (n) => n.padStart(4, "0"));
export const revision: RevisionWeek[] = (raw as RevisionWeek[]).slice().sort(
  (a, b) => a.course.localeCompare(b.course) || order(a).localeCompare(order(b)),
);
export const revisionIndex: RevisionIndexItem[] = revision.map((w) => ({
  id: w.id, course: w.course, week: w.week, title: w.title, kind: w.kind ?? "lecture",
  quizLength: w.quiz.length, extensive: !!w.notes,
}));
export const getWeek = (id: string) => revision.find((w) => w.id === id);
