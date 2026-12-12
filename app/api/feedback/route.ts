import { NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { getWeek } from "@/lib/revision";
import { recordAttempt } from "@/lib/mastery";
import { PROFILE_SHORT } from "@/lib/student-profile";
import { handle, ok, bad, body } from "@/lib/api";
import { hasDb } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const feedbackEnabled = () => process.env.AI_FEEDBACK_ENABLED === "true" && !!process.env.ANTHROPIC_API_KEY?.trim();

const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["verdict", "feedback", "next_step", "misconception"],
  properties: {
    verdict: { type: "string", enum: ["correct", "partially_correct", "incorrect"] },
    feedback: { type: "string", description: "Why the answer/working is right or wrong, step by step, without giving the full solution if it is wrong" },
    next_step: { type: "string", description: "A hint or the next thing to try" },
    misconception: { type: "string", description: "The underlying misconception, or empty string" },
  },
};

// POST {lectureId, index, answer, reveal?} — marks a practice question answer.
// With AI_FEEDBACK_ENABLED=true: Claude marks the working against the model answer and explains, without just revealing it.
// Otherwise: returns {mode:"self"} and the board shows the model answer for self-marking AFTER you submitted.
export const GET = handle(async () => ok({ ai: feedbackEnabled() }));

export const POST = handle(async (req: NextRequest) => {
  const b = await body<{ lectureId: string; index: number; answer: string; selfMark?: "correct" | "partially_correct" | "incorrect" }>(req);
  const w = await getWeek(b.lectureId);
  const q = w?.seminarQuestions[b.index];
  if (!w || !q) return bad("question not found", 404);
  if (!b.answer?.trim() && !b.selfMark) return bad("Write your answer or working first.");

  if (b.selfMark || !feedbackEnabled()) {
    if (b.selfMark && hasDb()) await recordAttempt({ lectureId: w.id, itemType: "question", itemRef: `q:${b.index}`, correct: b.selfMark === "correct" ? true : b.selfMark === "incorrect" ? false : null, answer: b.answer, question: q.question });
    return ok({ mode: "self", modelAnswer: q.modelAnswer });
  }
  const official = /official solution/i.test(q.modelAnswer);
  const client = new Anthropic();
  const res = await client.messages.create({
    model: process.env.AI_FEEDBACK_MODEL?.trim() || "claude-opus-5-5", max_tokens: 6000,
    thinking: { type: "adaptive" }, output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    system: `You are a university tutor marking one practice answer. ${PROFILE_SHORT}
Compare the student's answer and working with the reference answer${official ? " (an OFFICIAL solution)" : " (written for revision; may be AI-generated)"}.
Explain precisely what is right and what is wrong and WHY. If the answer is wrong or incomplete, do NOT give the full solution: point to the first error and give a hint. Use LaTeX $...$ for maths.`,
    messages: [{ role: "user", content: `Lecture: ${w.course} ${w.title}\n\nQuestion:\n${q.question}\n\nReference answer:\n${q.modelAnswer}\n\nStudent answer and working:\n${b.answer}` }],
  });
  if (res.stop_reason === "refusal") return bad("The marker declined this request.", 502);
  const text = res.content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join("");
  const out = JSON.parse(text) as { verdict: string; feedback: string; next_step: string; misconception: string };
  if (hasDb()) await recordAttempt({ lectureId: w.id, itemType: "question", itemRef: `q:${b.index}`, correct: out.verdict === "correct" ? true : out.verdict === "incorrect" ? false : null,
    answer: b.answer, feedback: out.feedback, question: q.question, chosen: out.misconception || undefined });
  return ok({ mode: "ai", ...out, official });
});
