// Read-only Moodle web service client (Moodle mobile app token, service "moodle_mobile_app").
// The token stays on the server; links sent to the browser are plain Moodle pages or /api/file proxies.
// Which functions UCL enables is NOT assumed: siteInfo().functions lists what this token may call,
// and the sync skips (and reports) anything that is missing.
import { redact } from "./log";

const base = () => (process.env.MOODLE_BASE_URL ?? "https://moodle.ucl.ac.uk").replace(/\/$/, "");

export class MoodleError extends Error {
  constructor(message: string, public code?: string) {
    super(redact(message));
  }
}

type Params = Record<string, string | number | boolean>;

/** Encode arrays/objects as Moodle expects: a[0]=1&a[1]=2, a[0][k]=v */
export function flatten(params: Record<string, unknown>, prefix = ""): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(params)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) v.forEach((x, i) => {
      if (x !== null && typeof x === "object") Object.assign(out, flatten(x as Record<string, unknown>, `${key}[${i}]`));
      else out[`${key}[${i}]`] = x as string | number;
    });
    else if (typeof v === "object") Object.assign(out, flatten(v as Record<string, unknown>, key));
    else out[key] = typeof v === "boolean" ? (v ? 1 : 0) : (v as string | number);
  }
  return out;
}

export async function call<T>(wsfunction: string, params: Record<string, unknown> = {}, token = process.env.MOODLE_TOKEN?.trim()): Promise<T> {
  if (!token) throw new MoodleError("MOODLE_TOKEN is not set", "notoken");
  const body = new URLSearchParams({ wstoken: token, wsfunction, moodlewsrestformat: "json" });
  for (const [k, v] of Object.entries(flatten(params))) body.append(k, String(v));
  let res: Response;
  try {
    res = await fetch(`${base()}/webservice/rest/server.php`, {
      method: "POST", body, cache: "no-store",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(Number(process.env.MOODLE_TIMEOUT_MS ?? 25000)),
    });
  } catch (e) {
    throw new MoodleError(`${wsfunction}: could not reach Moodle (${e instanceof Error ? e.message : e})`, "network");
  }
  if (!res.ok) throw new MoodleError(`Moodle returned HTTP ${res.status} for ${wsfunction}`, `http${res.status}`);
  const json = await res.json();
  if (json && typeof json === "object" && "exception" in json) {
    throw new MoodleError(`${wsfunction}: ${json.message ?? json.errorcode}`, json.errorcode);
  }
  return json as T;
}

export type SiteInfo = { userid: number; fullname: string; sitename: string; functions?: { name: string; version: string }[]; release?: string };
export type Course = { id: number; shortname: string; fullname: string; startdate?: number; enddate?: number; hidden?: boolean; visible?: number };
export type Assignment = {
  id: number; cmid: number; course: number; name: string; duedate: number; allowsubmissionsfromdate?: number;
  cutoffdate?: number; intro?: string; grade?: number; timemodified?: number;
};
export type ActionEvent = {
  id: number; name: string; timesort: number; timestart?: number; modulename?: string; url?: string; eventtype?: string;
  instance?: number; course?: { id: number; shortname: string; fullname?: string };
};
export type CalendarEvent = {
  id: number; name: string; description?: string; timestart: number; timeduration?: number; eventtype: string;
  modulename?: string; courseid?: number; instance?: number; url?: string;
};
export type ModuleContent = {
  type?: string; filename: string; filepath?: string; fileurl?: string; filesize?: number; mimetype?: string; timemodified?: number;
};
export type CourseModule = {
  id: number; name: string; modname: string; url?: string; description?: string; visible?: number; uservisible?: boolean;
  instance?: number; contents?: ModuleContent[]; contentsinfo?: { lastmodified?: number };
  dates?: { label: string; timestamp: number; dataid?: string }[];
};
export type Section = { id: number; name: string; summary: string; section?: number; visible?: number; modules: CourseModule[] };
export type CourseGrade = { courseid: number; grade: string; rawgrade?: string | null };
export type GradeItem = {
  id: number; itemname: string | null; itemtype: string; itemmodule?: string | null; iteminstance?: number;
  gradeformatted?: string; graderaw?: number | null; grademin?: number; grademax?: number; rangeformatted?: string;
  percentageformatted?: string; weightformatted?: string; feedback?: string; gradedategraded?: number | null; gradehiddenbydate?: boolean;
};
export type Forum = { id: number; course: number; name: string; type: string; cmid: number };
export type Discussion = { id: number; discussion: number; name: string; subject: string; message: string; created: number; timemodified: number; userfullname?: string; pinned?: boolean };
export type Quiz = { id: number; course: number; coursemodule: number; name: string; intro?: string; timeopen?: number; timeclose?: number; grade?: number; sumgrades?: number };
export type SubmissionStatus = {
  lastattempt?: { submission?: { status: string; timemodified?: number }; gradingstatus?: string };
  feedback?: { gradefordisplay?: string; gradeddate?: number; plugins?: { type: string; name: string; editorfields?: { text: string }[] }[] };
};

export const moodleBase = base;

const indexed = (name: string, ids: number[]) => Object.fromEntries(ids.map((id, i) => [`${name}[${i}]`, id]));

export const moodle = {
  siteInfo: () => call<SiteInfo>("core_webservice_get_site_info"),
  courses: (userid: number) => call<Course[]>("core_enrol_get_users_courses", { userid }),
  assignments: (courseIds: number[]) =>
    call<{ courses: { id: number; assignments: Assignment[] }[] }>("mod_assign_get_assignments", indexed("courseids", courseIds)),
  submissionStatus: (assignid: number) => call<SubmissionStatus>("mod_assign_get_submission_status", { assignid }),
  upcoming: (from: number, to: number) =>
    call<{ events: ActionEvent[] }>("core_calendar_get_action_events_by_timesort", { timesortfrom: from, timesortto: to, limitnum: 50 }),
  calendarEvents: (courseIds: number[], from: number, to: number) =>
    call<{ events: CalendarEvent[] }>("core_calendar_get_calendar_events", {
      events: { courseids: courseIds }, options: { userevents: 1, siteevents: 1, timestart: from, timeend: to },
    }),
  contents: (courseid: number) => call<Section[]>("core_course_get_contents", { courseid }),
  grades: () => call<{ grades: CourseGrade[] }>("gradereport_overview_get_course_grades"),
  gradeItems: (courseid: number, userid: number) =>
    call<{ usergrades: { courseid: number; gradeitems: GradeItem[] }[] }>("gradereport_user_get_grade_items", { courseid, userid }),
  forums: (courseIds: number[]) => call<Forum[]>("mod_forum_get_forums_by_courses", indexed("courseids", courseIds)),
  discussions: (forumid: number) =>
    call<{ discussions: Discussion[] }>("mod_forum_get_forum_discussions", { forumid, sortorder: 1, page: 0, perpage: 15 }),
  quizzes: (courseIds: number[]) => call<{ quizzes: Quiz[] }>("mod_quiz_get_quizzes_by_courses", indexed("courseids", courseIds)),
  url: (path: string) => `${base()}${path}`,
};

/** Functions the sync wants, with what each one provides. Checked against siteInfo().functions. */
export const WANTED_FUNCTIONS: Record<string, string> = {
  core_webservice_get_site_info: "identity and the list of permitted functions",
  core_enrol_get_users_courses: "your registered modules",
  core_course_get_contents: "module pages, weeks, lecture files, readings",
  mod_assign_get_assignments: "assignments and coursework deadlines",
  mod_assign_get_submission_status: "submission status, assignment marks and feedback",
  core_calendar_get_action_events_by_timesort: "upcoming quizzes and other due items",
  core_calendar_get_calendar_events: "course events (exam and assessment dates posted as events)",
  gradereport_overview_get_course_grades: "module totals",
  gradereport_user_get_grade_items: "individual marks, weightings and feedback",
  mod_forum_get_forums_by_courses: "announcement forums",
  mod_forum_get_forum_discussions: "announcements",
  mod_quiz_get_quizzes_by_courses: "Moodle quizzes and tests",
};
