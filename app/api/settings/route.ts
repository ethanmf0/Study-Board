import { NextRequest } from "next/server";
import { getSetting, setSetting } from "@/lib/db";
import { DEFAULT_BACKGROUND, studentProfile } from "@/lib/student-profile";
import { handle, ok, bad, body } from "@/lib/api";

export const dynamic = "force-dynamic";
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const GET = handle(async () => ok({
  student_profile: await getSetting("student_profile", { background: DEFAULT_BACKGROUND }),
  study_days: await getSetting<string[] | null>("study_days", null),
  study_hours: await getSetting("study_hours", { start: "09:00", end: "21:00" }),
}));

// PATCH {background?, study_days?: ["Mon",...], study_hours?: {start, end, maxMinutes?}}
export const PATCH = handle(async (req: NextRequest) => {
  const b = await body<{ background?: string; study_days?: string[]; study_hours?: { start: string; end: string; maxMinutes?: number } }>(req);
  if (typeof b.background === "string") {
    if (b.background.length > 4000) return bad("Background is too long (max 4000 characters).");
    await setSetting("student_profile", { background: b.background.trim() || DEFAULT_BACKGROUND });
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
