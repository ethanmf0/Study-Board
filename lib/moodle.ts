// Read-only Moodle web service client (mobile web service token).
// The token stays on the server; links sent to the browser are plain Moodle pages.
const base = () => (process.env.MOODLE_BASE_URL ?? "https://moodle.ucl.ac.uk").replace(/\/$/, "");

export class MoodleError extends Error {}

export async function call<T>(wsfunction: string, params: Record<string, string | number> = {}): Promise<T> {
  const token = process.env.MOODLE_TOKEN?.trim();
  if (!token) throw new MoodleError("MOODLE_TOKEN is not set");
  const body = new URLSearchParams({ wstoken: token, wsfunction, moodlewsrestformat: "json" });
  for (const [k, v] of Object.entries(params)) body.append(k, String(v));
  const res = await fetch(`${base()}/webservice/rest/server.php`, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    cache: "no-store",
  });
  if (!res.ok) throw new MoodleError(`Moodle returned HTTP ${res.status} for ${wsfunction}`);
  const json = await res.json();
  if (json && typeof json === "object" && "exception" in json) {
    throw new MoodleError(`${wsfunction}: ${json.message ?? json.errorcode}`);
  }
  return json as T;
}

export type SiteInfo = { userid: number; fullname: string; sitename: string };
export type Course = { id: number; shortname: string; fullname: string; enddate?: number; hidden?: boolean };
export type Assignment = { id: number; cmid: number; course: number; name: string; duedate: number; intro?: string };
export type ActionEvent = {
  id: number; name: string; timesort: number; modulename?: string; url?: string;
  course?: { id: number; shortname: string };
};
export type Section = {
  id: number; name: string; summary: string;
  modules: { id: number; name: string; modname: string; url?: string; description?: string;
    contents?: { type?: string; filename: string; fileurl?: string; filesize?: number; mimetype?: string; timemodified?: number }[];
    contentsinfo?: { lastmodified?: number } }[];
};
export const moodleBase = base;

export type CourseGrade = { courseid: number; grade: string; rawgrade?: string | null };

export const moodle = {
  siteInfo: () => call<SiteInfo>("core_webservice_get_site_info"),
  courses: (userid: number) => call<Course[]>("core_enrol_get_users_courses", { userid }),
  assignments: (courseIds: number[]) => {
    const p: Record<string, number> = {};
    courseIds.forEach((id, i) => (p[`courseids[${i}]`] = id));
    return call<{ courses: { id: number; assignments: Assignment[] }[] }>("mod_assign_get_assignments", p);
  },
  upcoming: (from: number, to: number) =>
    call<{ events: ActionEvent[] }>("core_calendar_get_action_events_by_timesort", {
      timesortfrom: from, timesortto: to, limitnum: 50,
    }),
  contents: (courseid: number) => call<Section[]>("core_course_get_contents", { courseid }),
  grades: () => call<{ grades: CourseGrade[] }>("gradereport_overview_get_course_grades"),
  url: (path: string) => `${base()}${path}`,
};
