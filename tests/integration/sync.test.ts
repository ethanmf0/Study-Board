// Integration test: Moodle sync, change detection, notes, mastery and planning against a real Postgres
// and a FAKE Moodle web-service server. Everything below is a clearly synthetic TEST FIXTURE:
// no real UCL data, and the fixture server never pretends to be the real Moodle outside this test.
//
// Run: TEST_DATABASE_URL=postgres://postgres@localhost:5433/studyboard_test npm run test:integration
// The test DROPS AND RECREATES the public schema of that database. Use a throwaway database only.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "http";
import { readFileSync, readdirSync } from "fs";
import type { AddressInfo } from "net";
import postgres from "postgres";

const TEST_DB = process.env.TEST_DATABASE_URL;
const day = 86400;
const now = Math.floor(Date.now() / 1000);

// ---- Fixture Moodle state (mutable between sync runs) ----
type Fx = Record<string, unknown> & { dueA: number; files: { cm: number; name: string; file: string; size: number; section: number }[]; functions: string[] };
const fx: Fx = {
  dueA: now + 10 * day,
  functions: ["core_webservice_get_site_info", "core_enrol_get_users_courses", "core_course_get_contents", "mod_assign_get_assignments",
    "mod_assign_get_submission_status", "core_calendar_get_action_events_by_timesort", "core_calendar_get_calendar_events",
    "gradereport_overview_get_course_grades", "mod_forum_get_forums_by_courses", "mod_forum_get_forum_discussions", "mod_quiz_get_quizzes_by_courses"],
  // gradereport_user_get_grade_items deliberately NOT permitted, to test the missing-function path.
  files: [
    { cm: 101, name: "Lecture 1 slides", file: "lecture1.pdf", size: 1000, section: 11 },
    { cm: 102, name: "Lecture 2 slides", file: "lecture2.pdf", size: 2000, section: 12 },
    { cm: 103, name: "Problem sheet 1", file: "sheet1.pdf", size: 500, section: 11 },
    { cm: 104, name: "Problem sheet 1 solutions", file: "sheet1_solutions.pdf", size: 600, section: 11 },
  ],
};
const COURSES = [
  { id: 1, shortname: "MATH0045_26-27", fullname: "FIXTURE Calculus and Linear Algebra", startdate: now - 60 * day },
  { id: 2, shortname: "SOCS0030_26-27", fullname: "FIXTURE Introduction to Economics I", startdate: now - 60 * day },
  { id: 3, shortname: "POLS0007_26-27", fullname: "FIXTURE Principles of Social Science Research", startdate: now - 60 * day },
  { id: 9, shortname: "ZZZZ9999", fullname: "FIXTURE Unrelated course", startdate: now - 60 * day },
  // SOCS0024 deliberately missing, to test the "module not found" warning.
];

function respond(fn: string, p: URLSearchParams): unknown {
  switch (fn) {
    case "core_webservice_get_site_info":
      return { sitename: "FIXTURE Moodle", fullname: "Fixture Student", userid: 42, release: "4.5", functions: fx.functions.map((name) => ({ name, version: "1" })) };
    case "core_enrol_get_users_courses": return COURSES;
    case "core_course_get_contents": {
      if (p.get("courseid") !== "1") return [{ id: 900 + Number(p.get("courseid")), name: "General", summary: "", modules: [] }];
      const mod = (f: Fx["files"][number]) => ({ id: f.cm, name: f.name, modname: "resource", uservisible: true,
        contents: [{ type: "file", filename: f.file, fileurl: `http://fixture.invalid/pluginfile.php/${f.cm}/${f.file}`, filesize: f.size, timemodified: 1000 + f.size }] });
      return [
        { id: 10, name: "General", summary: "", modules: [{ id: 150, name: "Module handbook", modname: "resource", contents: [{ type: "file", filename: "handbook.pdf", fileurl: "http://fixture.invalid/h.pdf", filesize: 10, timemodified: 1 }] }] },
        { id: 11, name: "Week 1: Vectors", summary: "", modules: [...fx.files.filter((f) => f.section === 11).map(mod),
          { id: 160, name: "Essential reading: fixture chapter", modname: "url", contents: [{ type: "url", filename: "link", fileurl: "https://rl.talis.com/fixture" }] }] },
        { id: 12, name: "Week 2: Matrices", summary: "", modules: fx.files.filter((f) => f.section === 12).map(mod) },
      ];
    }
    case "mod_assign_get_assignments":
      return { courses: [{ id: 1, assignments: [{ id: 501, cmid: 601, name: "FIXTURE Problem set 1", duedate: fx.dueA, allowsubmissionsfromdate: now - day, intro: "<p>Fixture instructions</p>" }] }] };
    case "mod_assign_get_submission_status":
      return { lastattempt: { submission: { status: "new" } } };
    case "core_calendar_get_action_events_by_timesort": return { events: [] };
    case "core_calendar_get_calendar_events":
      return { events: [{ id: 701, name: "FIXTURE Midterm test", timestart: now + 20 * day, eventtype: "course", courseid: 2, description: "" },
        { id: 702, name: "Office party", timestart: now + 5 * day, eventtype: "course", courseid: 2 }] };
    case "gradereport_overview_get_course_grades": return { grades: [{ courseid: 1, grade: "-" }] };
    case "mod_forum_get_forums_by_courses": return [{ id: 801, course: 1, name: "Announcements", type: "news", cmid: 1 }];
    case "mod_forum_get_forum_discussions":
      return { discussions: [{ id: 1, discussion: 811, name: "Welcome", subject: "FIXTURE Welcome", message: "<p>Hello</p>", created: now - day, timemodified: now - day }] };
    case "mod_quiz_get_quizzes_by_courses": return { quizzes: [{ id: 901, course: 3, coursemodule: 902, name: "FIXTURE Quiz 1", timeopen: now, timeclose: now + 7 * day }] };
    default: return { exception: "webservice_access_exception", errorcode: "accessexception", message: `Fixture: ${fn} not allowed` };
  }
}

let server: http.Server;
let calls: string[] = [];

describe.skipIf(!TEST_DB)("Moodle sync + planning (fixture Moodle, real Postgres)", () => {
  beforeAll(async () => {
    // Fresh schema
    const admin = postgres(TEST_DB!, { max: 1, onnotice: () => {} });
    await admin.unsafe("drop schema if exists public cascade; create schema public;");
    for (const f of readdirSync("db/migrations").filter((x) => x.endsWith(".sql")).sort()) await admin.unsafe(readFileSync(`db/migrations/${f}`, "utf8"));
    await admin.end();
    // Fixture Moodle
    server = http.createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        const p = new URLSearchParams(b);
        if (p.get("wstoken") !== "fixture-token") { res.end(JSON.stringify({ exception: "x", errorcode: "invalidtoken", message: "Invalid token" })); return; }
        const fn = p.get("wsfunction") ?? "";
        calls.push(fn);
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(respond(fn, p)));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env.MOODLE_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.MOODLE_TOKEN = "fixture-token";
    process.env.DATABASE_URL = TEST_DB;
  });
  afterAll(async () => {
    server?.close();
    const { db } = await import("@/lib/db");
    await db().end();
  });

  it("first sync imports only the four modules and classifies files", async () => {
    const { syncMoodle } = await import("@/lib/sync/moodle-sync");
    const r = await syncMoodle("manual");
    expect(r.status).toBe("partial"); // SOCS0024 missing + grade items not permitted
    expect(r.missingFunctions).toEqual(["gradereport_user_get_grade_items"]);
    expect(r.errors.some((e) => e.includes("SOCS0024"))).toBe(true);
    expect(calls).not.toContain("gradereport_user_get_grade_items"); // never called when not permitted

    const { db } = await import("@/lib/db");
    const sql = db();
    const mods = await sql`select code from modules order by code`;
    expect(mods.map((m) => m.code)).toEqual(["MATH0045", "POLS0007", "SOCS0030"]);
    const res = await sql`select filename, category, week from resources where module_code = 'MATH0045' and removed_at is null order by filename`;
    const cat = Object.fromEntries(res.map((x) => [x.filename || "url", x.category]));
    expect(cat).toMatchObject({ "lecture1.pdf": "lecture", "sheet1.pdf": "worksheet", "sheet1_solutions.pdf": "solution", "handbook.pdf": "admin", url: "reading" });
    const lec = await sql`select id, week, related_ids from lectures order by id`;
    expect(lec.map((l) => l.id)).toEqual(["MATH0045-lecture-1", "MATH0045-lecture-2"]);
    expect(lec[0].related_ids.length).toBe(2); // week-1 sheet and its solutions
    const readings = await sql`select title, kind from readings`;
    expect(readings[0]).toMatchObject({ kind: "essential" });

    const a = await sql`select moodle_key, title, due_status, module_code, kind from assessments order by moodle_key`;
    expect(a.map((x) => x.moodle_key)).toEqual(["assign:501", "event:701", "quiz:901"]); // "Office party" ignored
    expect(a.find((x) => x.moodle_key === "event:701")).toMatchObject({ kind: "test", module_code: "SOCS0030", due_status: "confirmed" });
    const grades = await sql`select * from grades where not is_course_total`;
    expect(grades.length).toBe(0); // no marks invented
    expect((await sql`select count(*)::int as n from announcements`)[0].n).toBe(1);
  });

  it("second sync detects deadline changes, new and removed files, and keeps manual overrides", async () => {
    const { db } = await import("@/lib/db");
    const sql = db();
    await sql`update assessments set title = 'My own title', overrides = '{"title": true}' where moodle_key = 'assign:501'`;
    const oldDue = fx.dueA;
    fx.dueA = now + 12 * day;
    fx.files = fx.files.filter((f) => f.cm !== 102);                                   // lecture 2 removed
    fx.files.push({ cm: 105, name: "Lecture 3 slides", file: "lecture3.pdf", size: 3000, section: 12 }); // lecture 3 added
    fx.files[0].size = 1111;                                                             // lecture 1 updated

    const { syncMoodle } = await import("@/lib/sync/moodle-sync");
    const r = await syncMoodle("manual");
    const types = r.changes.map((c) => c.type);
    expect(types).toContain("deadline_changed");
    expect(types).toContain("removed");
    expect(types).toContain("file_updated");
    expect(types).toContain("lecture_added");
    const [a] = await sql`select title, due_at, previous_due_at from assessments where moodle_key = 'assign:501'`;
    expect(a.title).toBe("My own title");
    expect(new Date(a.previous_due_at).getTime()).toBe(oldDue * 1000);
    expect(new Date(a.due_at).getTime()).toBe(fx.dueA * 1000);
    const [gone] = await sql`select removed_at from resources where filename = 'lecture2.pdf'`;
    expect(gone.removed_at).not.toBeNull(); // soft-removed, never deleted

    const runs = await sql`select status from sync_runs order by id`;
    expect(runs.length).toBe(2);
  });

  it("saving a note creates topics; mastery changes only when set; plan is generated", async () => {
    const { saveNote } = await import("@/lib/notes/save");
    const md = ["---", "id: MATH0045-lecture-1", "course: MATH0045", "week: 1", "title: FIXTURE note", "---", "## Summary", "- s", "## Notes", "n".repeat(4100),
      "## Topics", "- Vectors :: addition; dot product", "## Flashcards", ...Array.from({ length: 15 }, (_, i) => `- t${i} :: d${i}`),
      "## Questions", ...Array.from({ length: 5 }, (_, i) => `- q${i}? :: a${i}`), "## Quiz", ...Array.from({ length: 8 }, (_, i) => `- q${i}? | *a | b :: w`)].join("\n");
    const saved = await saveNote(md, "manual", { lectureId: "MATH0045-lecture-1" });
    expect(saved).toMatchObject({ ok: true });
    const { db } = await import("@/lib/db");
    const sql = db();
    const topics = await sql`select name, kind, status, quantitative from topics order by id`;
    expect(topics.map((t) => t.name)).toEqual(["Vectors", "addition", "dot product"]);
    expect(topics.every((t) => t.status === "unassessed" && t.quantitative)).toBe(true);
    const [l] = await sql`select status from lectures where id = 'MATH0045-lecture-1'`;
    expect(l.status).toBe("done");

    const { recordAttempt, setMastery } = await import("@/lib/mastery");
    await recordAttempt({ itemType: "quiz", lectureId: "MATH0045-lecture-1", itemRef: "quiz:0", question: "q0?", chosen: "b", correctAnswer: "a", correct: false });
    expect((await sql`select status from topics where name = 'Vectors'`)[0].status).toBe("unassessed"); // never auto-changed
    expect((await sql`select count(*)::int as n from weaknesses`)[0].n).toBe(1);
    const [v] = await sql`select id from topics where name = 'Vectors'`;
    await setMastery(Number(v.id), "problem_mastery", "developing");
    expect((await sql`select problem_mastery from topics where id = ${v.id}`)[0].problem_mastery).toBe("developing");
    expect((await sql`select count(*)::int as n from mastery_events`)[0].n).toBe(1);

    const { generatePlan } = await import("@/lib/plan-db");
    const { londonDate } = await import("@/lib/planner");
    const p = await generatePlan(londonDate(new Date()));
    expect(Array.isArray(p.tasks)).toBe(true);
    const again = await generatePlan(londonDate(new Date()));
    expect(again.tasks.length).toBe(p.tasks.length); // idempotent
  });

  it("MCP read tools work against the database", async () => {
    const { runTool } = await import("@/lib/mcp-tools");
    const inv = await runTool("lecture_inventory", {});
    expect(JSON.stringify(inv)).toContain("MATH0045-lecture-1");
    const st = await runTool("sync_status", {});
    expect(JSON.stringify(st)).not.toContain("fixture-token"); // no secrets leak
  });
});
