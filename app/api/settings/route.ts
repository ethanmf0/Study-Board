import { NextRequest } from "next/server";
import { db, getSetting, setSetting } from "@/lib/db";
import { DEFAULT_BACKGROUND, studentProfile } from "@/lib/student-profile";
import { docId } from "@/lib/gdocs";
import { MODULE_CODES } from "@/lib/student-profile";
import { handle, ok, bad, body } from "@/lib/api";

export const dynamic = "force-dynamic";
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const GET = handle(async () => ok({
  student_profile: await getSetting("student_profile", { background: DEFAULT_BACKGROUND }),
  study_days: await getSetting<string[] | null>("study_days", null),
  note_docs: await getSetting<Record<string, string>>("note_docs", {}),
  study_hours: await getSetting("study_hours", { start: "09:00", end: "21:00" }),
}));

// PATCH {background?, study_days?: ["Mon",...], study_hours?: {start, end, maxMinutes?}}
export const PATCH = handle(async (req: NextRequest) => {
  const b = await body<{ note_docs?: Record<string, string>; background?: string; study_days?: string[]; study_hours?: { start: string; end: string; maxMinutes?: number } }>(req);
  if (typeof b.background === "string") {
    if (b.background.length > 4000) return bad("Background is too long (max 4000 characters).");
    await setSetting("student_profile", { background: b.background.trim() || DEFAULT_BACKGROUND });
  }
  if (b.note_docs) {
    const docs: Record<string, string> = {};
    for (const [m, link] of Object.entries(b.note_docs)) {
      if (!MODULE_CODES.includes(m)) return bad(`Unknown module ${m}`);
      if (!link.trim()) continue;
      if (!docId(link)) return bad(`The ${m} link is not a Google Doc link. It should start with https://docs.google.com/document/d/`);
      docs[m] = link.trim();
    }
    // Un-linking a doc removes the board's copy of it (the doc itself is never touched).
    const gone = MODULE_CODES.filter((m) => !docs[m]);
    await setSetting("note_docs", docs);
    await db()`delete from study_pages where source = 'notes' and module_code = any(${gone})`;
  }
  if (b.study_days) {
    if (!b.study_days.every((d) => DAYS.includes(d))) return bad("study_days must use Mon, Tue, …");
    await setSetting("study_days", b.study_days);
  }
  if (b.study_hours) {
    if (!/^\d\d:\d\d$/.test(b.study_hours.start) || !/^\d\d:\d\d$/.test(b.study_hours.end)) return bad("study_hours must be HH:MM");
    await setSetting("study_hours", b.study_hours);
  }
  const bg = (await getSetting<{ background: string }>("student_profile", { background: DEFAULT_BACKGROUND })).background;
  return ok({ saved: true, profilePreview: studentProfile(bg).slice(0, 400) });
});
