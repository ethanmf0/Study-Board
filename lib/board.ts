import { moodle, MoodleError } from "./moodle";
import { fetchTimetable } from "./ics";
import { sampleBoard } from "./sample";
import { hasDb } from "./db";
import { moduleCodeOf } from "./student-profile";

export type Deadline = {
  title: string; course: string; due: string; startBy: string;
  bookOfficeHours: string[]; url?: string; instructions?: string;
  // Database mode only:
  id?: number; kind?: string; source?: "moodle" | "manual"; dueStatus?: "confirmed" | "manual" | "estimated";
  weighting?: number | null; status?: string; previousDue?: string | null; mark?: string | null;
};
export type Seminar = { start: string; end: string; title: string; location: string; detail: string; kind?: string; module?: string | null };
export type Reading = { course: string; section: string; name: string; kind: string; url?: string; instructions: string; updated: string; id?: number; status?: string; hasSummary?: boolean };
export type Grade = { course: string; grade: string; percent: number | null; item?: string; feedback?: string | null; weight?: string | null; source?: string };
export type Announcement = { course: string | null; subject: string; posted: string | null; url: string | null };
export type BoardData = {
  mode?: "database" | "live" | "sample";
  lastSync?: { at: string; status: string } | null;
  announcements?: Announcement[];
  demo: boolean;
  tokenProblem?: boolean;
  realTimetable?: boolean;
  name: string;
  generatedAt: string;
  studyDays: string[];
  modules: { id: number; code: string; name: string }[];
  deadlines: Deadline[];
  seminars: Seminar[];
  readings: Reading[];
  grades: Grade[];
  errors: string[];
};

const DAY = 86400000;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function studyDays(): string[] {
  return (process.env.STUDY_DAYS ?? "Mon,Tue,Wed,Thu,Fri,Sat,Sun").split(",").map((d) => d.trim().slice(0, 3));
}

// Start 10 days before the deadline, moved back to the nearest study day.
export function startBy(due: Date, days = studyDays()): Date {
  const d = new Date(due.getTime() - 10 * DAY);
  for (let i = 0; i < 7; i++) {
    if (days.includes(DAY_NAMES[d.getDay()])) return d;
    d.setTime(d.getTime() - DAY);
  }
  return new Date(due.getTime() - 10 * DAY);
}

function strip(html = ""): string {
  return html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\n{3,}/g, "\n\n").trim();
}

function percent(grade: string): number | null {
  const m = grade.match(/(-?\d+(?:\.\d+)?)\s*%/);
  if (m) return Number(m[1]);
  const f = grade.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (f) return (Number(f[1]) / Number(f[2])) * 100;
  return null;
}

export async function loadBoard(): Promise<BoardData> {
  if (hasDb()) {
    const { loadBoardFromDb } = await import("./board-db");
    return loadBoardFromDb();
  }
  if (!process.env.MOODLE_TOKEN?.trim()) return sampleBoard();

  const errors: string[] = [];
  const now = Date.now();
  const days = studyDays();

  const site = await moodle.siteInfo();
  const all = await moodle.courses(site.userid);
  const current = all.filter((c) => !c.hidden && (!c.enddate || c.enddate * 1000 > now - 30 * DAY) && moduleCodeOf(c.shortname, c.fullname));
  const codeOf = new Map(current.map((c) => [c.id, moduleCodeOf(c.shortname, c.fullname) ?? c.shortname]));

  const [assignRes, upcomingRes, gradeRes, contentsRes, timetableRes] = await Promise.allSettled([
    moodle.assignments(current.map((c) => c.id)),
    moodle.upcoming(Math.floor(now / 1000) - 86400, Math.floor(now / 1000) + 180 * 86400),
    moodle.grades(),
    Promise.all(current.map(async (c) => ({ course: c, sections: await moodle.contents(c.id) }))),
    fetchTimetable(),
  ]);
  const fail = (what: string, r: PromiseSettledResult<unknown>) => {
    if (r.status === "rejected") errors.push(`${what}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
  };
  fail("Assignments", assignRes); fail("Calendar", upcomingRes); fail("Marks", gradeRes);
  fail("Readings", contentsRes); fail("Timetable", timetableRes);

  // Deadlines: assignments plus other Moodle action events (quizzes, etc.).
  const deadlines: Deadline[] = [];
  const seen = new Set<string>();
  const addDeadline = (title: string, course: string, dueSec: number, url?: string, intro?: string) => {
    const due = new Date(dueSec * 1000);
    if (!dueSec || due.getTime() < now - DAY) return;
    const key = `${course}|${title.toLowerCase()}|${dueSec}`;
    if (seen.has(key)) return;
    seen.add(key);
    deadlines.push({
      title, course, due: due.toISOString(), startBy: startBy(due, days).toISOString(),
      bookOfficeHours: [new Date(due.getTime() - 14 * DAY).toISOString(), new Date(due.getTime() - 7 * DAY).toISOString()],
      url, instructions: intro ? strip(intro).slice(0, 1200) : undefined,
    });
  };
  if (assignRes.status === "fulfilled") {
    for (const c of assignRes.value.courses) for (const a of c.assignments) {
      addDeadline(a.name, codeOf.get(c.id) ?? "", a.duedate, moodle.url(`/mod/assign/view.php?id=${a.cmid}`), a.intro);
    }
  }
  if (upcomingRes.status === "fulfilled") {
    for (const e of upcomingRes.value.events) {
      if (e.modulename === "assign") continue;
      const title = e.name.replace(/ (is due|closes|opens)$/i, "");
      const code = e.course ? moduleCodeOf(e.course.shortname, e.course.fullname) : null;
      if (e.course && !code) continue;
      addDeadline(title, code ?? "", e.timesort, e.url);
    }
  }
  deadlines.sort((a, b) => a.due.localeCompare(b.due));

  // Readings: resources added or changed in the last 14 days.
  const readings: Reading[] = [];
  if (contentsRes.status === "fulfilled") {
    for (const { course, sections } of contentsRes.value) for (const s of sections) for (const m of s.modules) {
      if (!["resource", "url", "page", "book", "folder", "lti", "lesson"].includes(m.modname)) continue;
      const modified = Math.max(
        m.contentsinfo?.lastmodified ?? 0,
        ...(m.contents ?? []).map((f) => f.timemodified ?? 0),
      ) * 1000;
      if (modified < now - 14 * DAY) continue;
      readings.push({
        course: codeOf.get(course.id) ?? course.shortname, section: strip(s.name), name: m.name, kind: m.modname,
        url: m.url, instructions: strip(m.description || s.summary).slice(0, 1500),
        updated: new Date(modified).toISOString(),
      });
    }
    readings.sort((a, b) => b.updated.localeCompare(a.updated));
  }

  const grades: Grade[] = gradeRes.status === "fulfilled"
    ? gradeRes.value.grades.filter((g) => codeOf.has(g.courseid)).map((g) => ({
        course: codeOf.get(g.courseid)!, grade: g.grade, percent: percent(g.grade),
      }))
    : [];

  const seminars: Seminar[] = timetableRes.status === "fulfilled" ? upcomingSeminars(timetableRes.value) : [];
  if (!process.env.TIMETABLE_ICS_URL) errors.push("Timetable: add TIMETABLE_ICS_URL in Vercel to see seminar times.");

  return {
    mode: "live", demo: false, name: site.fullname, generatedAt: new Date().toISOString(), studyDays: days,
    modules: current.map((c) => ({ id: c.id, code: codeOf.get(c.id) ?? c.shortname, name: c.fullname })),
    deadlines, seminars, readings, grades, errors,
  };
}

function upcomingSeminars(events: Awaited<ReturnType<typeof fetchTimetable>>): Seminar[] {
  const now = Date.now();
  return (events ?? [])
    .filter((e) => e.end.getTime() > now && e.start.getTime() < now + 14 * DAY)
    .map((e) => ({ start: e.start.toISOString(), end: e.end.toISOString(), title: e.summary, location: e.location, detail: e.description }));
}

// Moodle and the timetable load independently: one failing never hides the other.
const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${what} took longer than ${ms / 1000}s`)), ms))]);

export async function safeLoadBoard(): Promise<BoardData> {
  try {
    // Never hang the page: a stuck database or Moodle call becomes a visible error instead.
    return await withTimeout(loadBoard(), 25000, hasDb() ? "Reading the database" : "Reading Moodle");
  } catch (e) {
    if (hasDb()) {
      const b = sampleBoard();
      return { ...b, mode: "database", demo: false, name: "Study Board", modules: [], deadlines: [], readings: [], grades: [], seminars: [],
        errors: [`Could not read the database: ${e instanceof Error ? e.message : String(e)}`] };
    }
    const b = sampleBoard();
    // Never mix sample coursework with real data: once anything real is set up, drop the samples.
    if (process.env.MOODLE_TOKEN?.trim() || process.env.TIMETABLE_ICS_URL?.trim()) {
      b.demo = false;
      b.name = "Moodle not connected";
      b.modules = []; b.deadlines = []; b.readings = []; b.grades = []; b.seminars = [];
    }
    if (process.env.MOODLE_TOKEN?.trim()) {
      b.tokenProblem = true;
      const t = process.env.MOODLE_TOKEN.trim();
      b.errors = [
        `Key in use: ${t.length} characters, ending …${t.slice(-4)}.`,
        `Could not reach Moodle: ${e instanceof MoodleError || e instanceof Error ? e.message : String(e)}. Check MOODLE_TOKEN in Vercel is your current "Moodle mobile web service" key, then redeploy. Deadlines, readings and marks will appear once it works.`,
      ];
    }
    if (process.env.TIMETABLE_ICS_URL?.trim()) {
      try {
        b.seminars = upcomingSeminars(await fetchTimetable());
        b.realTimetable = true;
      } catch (te) {
        b.errors.push(`Timetable: ${te instanceof Error ? te.message : String(te)}`);
      }
    }
    return b;
  }
}
