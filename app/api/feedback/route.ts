import { NextRequest } from "next/server";
import { getWeek } from "@/lib/revision";
import { recordAttempt } from "@/lib/mastery";
import { handle, ok, bad, body } from "@/lib/api";
import { hasDb } from "@/lib/db";

export const dynamic = "force-dynamic";

// POST {lectureId, index, answer, selfMark?} — practice question flow (free, no AI calls):
// 1. submit your answer/working → the model answer is shown AFTER you have committed to an answer;
// 2. mark yourself (correct / partly / incorrect) → recorded as an attempt for the topic tracker.
// For detailed feedback on your working, ask Claude through the Study Board connector (record_practice).
export const GET = handle(async () => ok({ ai: false }));

export const POST = handle(async (req: NextRequest) => {
  const b = await body<{ lectureId: string; index: number; answer: string; selfMark?: "correct" | "partially_correct" | "incorrect" }>(req);
  const w = await getWeek(b.lectureId);
  const q = w?.seminarQuestions[b.index];
  if (!w || !q) return bad("question not found", 404);
  if (!b.answer?.trim() && !b.selfMark) return bad("Write your answer or working first.");
  if (b.selfMark && hasDb()) await recordAttempt({ lectureId: w.id, itemType: "question", itemRef: `q:${b.index}`, correct: b.selfMark === "correct" ? true : b.selfMark === "incorrect" ? false : null, answer: b.answer, question: q.question });
  return ok({ mode: "self", modelAnswer: q.modelAnswer });
});
