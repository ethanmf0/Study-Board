// Moodle → database synchronisation with change detection.
// Rules:
//   * Only the four profile modules are stored (others are counted, not imported).
//   * Upserts keyed by moodle_key, so re-running never duplicates rows.
//   * Never deletes Moodle-derived rows: missing ones get removed_at, so notes/progress links survive.
//   * Fields you edited by hand are listed in `overrides` and are not overwritten.
//   * Every run is recorded in sync_runs with stats, a change list and errors.
import { db } from "../db";
import { moodle, MoodleError, WANTED_FUNCTIONS, type Course, type Section } from "../moodle";
import { MODULES, moduleCodeOf } from "../student-profile";
import { classify, parseWeek, groupLectures, stripHtml, LIBRARY_FILE, type LibFile } from "./classify";
import { log, errMsg } from "../log";

export type Change = { type: string; module?: string; title: string; detail?: string };
export type SyncResult = { runId: number; status: "ok" | "partial" | "failed"; stats: Record<string, number>; changes: Change[]; errors: string[]; missingFunctions: string[] };

const DAY = 86400;
const ts = (sec?: number | null) => (sec ? new Date(sec * 1000) : null);

async function pMap<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = { status: "fulfilled", value: await fn(items[k]) }; } catch (e) { out[k] = { status: "rejected", reason: e }; }
    }
  }));
  return out;
}

export async function syncMoodle(trigger: "cron" | "manual" | "api" = "manual"): Promise<SyncResult> {
  const sql = db();
  const [run] = await sql`insert into sync_runs (kind, trigger) values ('moodle', ${trigger}) returning id`;
  const runId = Number(run.id);
  const changes: Change[] = [];
  const errors: string[] = [];
  const stats: Record<string, number> = {};
  const bump = (k: string, n = 1) => (stats[k] = (stats[k] ?? 0) + n);
  let missingFunctions: string[] = [];

  const finish = async (status: SyncResult["status"]) => {
    await sql`update sync_runs set finished_at = now(), status = ${status}, stats = ${sql.json(stats)},
      changes = ${sql.json(changes.slice(0, 500) as never)}, errors = ${sql.json(errors)} where id = ${runId}`;
    if (status === "ok" || status === "partial") await sql`insert into settings (key, value) values ('last_moodle_sync', ${sql.json({ at: new Date().toISOString(), status, runId })})
      on conflict (key) do update set value = excluded.value, updated_at = now()`;
    if (errors.length) await log(status === "failed" ? "error" : "warn", "sync", `Moodle sync ${status}: ${errors.length} problem(s)`, { runId, errors });
    return { runId, status, stats, changes, errors, missingFunctions };
  };

  try {
    // 1. Identity + permitted functions
    const site = await moodle.siteInfo();
    const allowed = new Set((site.functions ?? []).map((f) => f.name));
    const can = (fn: string) => !site.functions || allowed.has(fn);
    missingFunctions = Object.keys(WANTED_FUNCTIONS).filter((f) => !can(f));
    for (const f of missingFunctions) errors.push(`UCL Moodle does not allow ${f} for this token, so ${WANTED_FUNCTIONS[f]} cannot be synced.`);
    await sql`insert into settings (key, value) values ('moodle_site', ${sql.json({ name: site.fullname, site: site.sitename, release: site.release ?? null, functions: [...allowed].sort(), missing: missingFunctions })})
      on conflict (key) do update set value = excluded.value, updated_at = now()`;

    // 2. Modules
    const courses = await moodle.courses(site.userid);
    const byCode = new Map<string, Course>();
    for (const c of courses) {
      const code = moduleCodeOf(c.shortname, c.fullname);
      if (!code) { bump("courses_ignored"); continue; }
      const prev = byCode.get(code);
      if (!prev || (c.startdate ?? 0) > (prev.startdate ?? 0)) byCode.set(code, c);
    }
    for (const m of MODULES) {
      const c = byCode.get(m.code);
      if (!c) { errors.push(`${m.code} (${m.name}) was not found among your Moodle courses.`); continue; }
      const [row] = await sql`insert into modules (code, name, moodle_id, moodle_shortname, moodle_fullname, url, updated_at)
        values (${m.code}, ${m.name}, ${c.id}, ${c.shortname}, ${c.fullname}, ${moodle.url(`/course/view.php?id=${c.id}`)}, now())
        on conflict (code) do update set moodle_id = excluded.moodle_id, moodle_shortname = excluded.moodle_shortname,
          moodle_fullname = excluded.moodle_fullname, url = excluded.url, active = true, updated_at = now()
        returning (xmax = 0) as inserted`;
      if (row.inserted) changes.push({ type: "module_added", module: m.code, title: c.fullname });
      bump("modules");
    }
    const mods = [...byCode.entries()].map(([code, c]) => ({ code, c }));
    const courseIds = mods.map((m) => m.c.id);
    const codeOfCourse = new Map(mods.map((m) => [m.c.id, m.code]));

    // 3. Contents → sections, resources, readings, lecture inventory
    if (can("core_course_get_contents")) {
      const res = await pMap(mods, 3, async ({ code, c }) => ({ code, sections: await moodle.contents(c.id) }));
      for (const [i, r] of res.entries()) {
        if (r.status === "rejected") { errors.push(`Contents of ${mods[i].code}: ${errMsg(r.reason)}`); continue; }
        await syncContents(r.value.code, r.value.sections, changes, bump);
      }
      await rebuildLectureInventory(changes, bump);
    }

    // 4. Assignments (+ submission status, marks and feedback)
    if (can("mod_assign_get_assignments") && courseIds.length) {
      try {
        const a = await moodle.assignments(courseIds);
        const list = a.courses.flatMap((c) => c.assignments.map((x) => ({ ...x, code: codeOfCourse.get(c.id) ?? null })));
        for (const x of list) {
          await upsertAssessment({
            key: `assign:${x.id}`, module: x.code, title: x.name, kind: /exam/i.test(x.name) ? "exam" : "coursework",
            due: ts(x.duedate), opens: ts(x.allowsubmissionsfromdate), url: moodle.url(`/mod/assign/view.php?id=${x.cmid}`),
            instructions: stripHtml(x.intro).slice(0, 4000),
          }, changes, bump);
        }
        if (can("mod_assign_get_submission_status")) {
          const recent = list.filter((x) => !x.duedate || x.duedate > Date.now() / 1000 - 200 * DAY);
          const st = await pMap(recent, 4, async (x) => ({ x, s: await moodle.submissionStatus(x.id) }));
          for (const r of st) {
            if (r.status === "rejected") { bump("submission_status_errors"); continue; }
            const { x, s } = r.value;
            const fb = s.feedback?.plugins?.flatMap((p) => p.editorfields?.map((f) => stripHtml(f.text)) ?? []).filter(Boolean).join("\n\n") || null;
            const mark = s.feedback?.gradefordisplay ? stripHtml(s.feedback.gradefordisplay) : null;
            const sub = s.lastattempt?.submission?.status ?? null;
            const [prev] = await sql`select mark, status from assessments where moodle_key = ${`assign:${x.id}`}`;
            await sql`update assessments set submission_status = ${sub},
                mark = coalesce(${mark}, mark), mark_percent = coalesce(${percent(mark)}, mark_percent),
                mark_source = case when ${mark}::text is not null then 'moodle' else mark_source end,
                feedback = coalesce(${fb}, feedback),
                status = case when ${mark}::text is not null then 'graded'
                              when ${sub} = 'submitted' and status in ('not_started','in_progress') then 'submitted' else status end,
                updated_at = now()
              where moodle_key = ${`assign:${x.id}`}`;
            if (mark && prev && prev.mark !== mark) changes.push({ type: "mark_released", module: x.code ?? undefined, title: x.name, detail: mark });
          }
        }
      } catch (e) { errors.push(`Assignments: ${errMsg(e)}`); }
    }

    // 5. Quizzes and other dated items
    const now = Math.floor(Date.now() / 1000);
    if (can("mod_quiz_get_quizzes_by_courses") && courseIds.length) {
      try {
        const q = await moodle.quizzes(courseIds);
        for (const x of q.quizzes) {
          if (!x.timeclose && !x.timeopen) continue;
          await upsertAssessment({ key: `quiz:${x.id}`, module: codeOfCourse.get(x.course) ?? null, title: x.name, kind: "quiz",
            due: ts(x.timeclose), opens: ts(x.timeopen), url: moodle.url(`/mod/quiz/view.php?id=${x.coursemodule}`),
            instructions: stripHtml(x.intro).slice(0, 2000) }, changes, bump);
        }
      } catch (e) { errors.push(`Quizzes: ${errMsg(e)}`); }
    }
    if (can("core_calendar_get_action_events_by_timesort")) {
      try {
        const ev = await moodle.upcoming(now - DAY, now + 240 * DAY);
        for (const e of ev.events) {
          if (e.modulename === "assign") continue;
          const code = e.course ? moduleCodeOf(e.course.shortname, e.course.fullname) : null;
          if (!code) continue;
          const key = e.modulename && e.instance ? `${e.modulename}:${e.instance}` : `event:${e.id}`;
          await upsertAssessment({ key, module: code, title: e.name.replace(/ (is due|closes|opens|should be completed)$/i, ""),
            kind: e.modulename === "quiz" ? "quiz" : "other", due: ts(e.timesort), url: e.url ?? null }, changes, bump);
        }
      } catch (e) { errors.push(`Upcoming events: ${errMsg(e)}`); }
    }
    if (can("core_calendar_get_calendar_events") && courseIds.length) {
      try {
        const ev = await moodle.calendarEvents(courseIds, now - 30 * DAY, now + 300 * DAY);
        for (const e of ev.events) {
          // Only course-level events that look like assessments (exams, tests, deadlines). Never guessed.
          if (e.modulename || !/exam|test|assessment|deadline|due|midterm|mid-term|presentation|submission/i.test(e.name)) continue;
          const code = e.courseid ? codeOfCourse.get(e.courseid) ?? null : null;
          await upsertAssessment({ key: `event:${e.id}`, module: code, title: e.name,
            kind: /exam/i.test(e.name) ? "exam" : /test|midterm|mid-term/i.test(e.name) ? "test" : "other",
            due: ts(e.timestart), url: e.url ?? null, instructions: stripHtml(e.description).slice(0, 2000) }, changes, bump);
        }
      } catch (e) { errors.push(`Calendar events: ${errMsg(e)}`); }
    }

    // 6. Marks
    if (can("gradereport_overview_get_course_grades")) {
      try {
        const g = await moodle.grades();
        for (const x of g.grades) {
          const code = codeOfCourse.get(x.courseid);
          if (!code) continue;
          await upsertGrade({ key: `total:${x.courseid}`, module: code, item: "Module total", type: "course", grade: x.grade, total: true }, changes, bump);
        }
      } catch (e) { errors.push(`Module totals: ${errMsg(e)}`); }
    }
    if (can("gradereport_user_get_grade_items")) {
      const res = await pMap(mods, 3, async ({ code, c }) => ({ code, r: await moodle.gradeItems(c.id, site.userid) }));
      for (const [i, r] of res.entries()) {
        if (r.status === "rejected") { errors.push(`Marks for ${mods[i].code}: ${errMsg(r.reason)}`); continue; }
        for (const it of r.value.r.usergrades.flatMap((u) => u.gradeitems)) {
          if (it.itemtype === "course" || it.itemtype === "category") continue;
          const grade = it.gradeformatted && it.gradeformatted !== "-" ? stripHtml(it.gradeformatted) : null;
          if (!grade || it.gradehiddenbydate) continue; // no mark released: nothing stored (never invented)
          await upsertGrade({ key: `item:${it.id}`, module: r.value.code, item: it.itemname ?? "Item", type: it.itemmodule ?? it.itemtype,
            grade, pct: it.percentageformatted, range: it.rangeformatted, weight: it.weightformatted,
            feedback: it.feedback ? stripHtml(it.feedback) : null, graded: ts(it.gradedategraded) }, changes, bump);
        }
      }
    }

    // 7. Announcements
    if (can("mod_forum_get_forums_by_courses") && can("mod_forum_get_forum_discussions") && courseIds.length) {
      try {
        const forums = (await moodle.forums(courseIds)).filter((f) => f.type === "news");
        const res = await pMap(forums, 3, async (f) => ({ f, d: await moodle.discussions(f.id) }));
        for (const r of res) {
          if (r.status === "rejected") { bump("forum_errors"); continue; }
          for (const d of r.value.d.discussions) {
            const [row] = await sql`insert into announcements (moodle_key, module_code, subject, message, author, posted_at, url)
              values (${`post:${d.discussion}`}, ${codeOfCourse.get(r.value.f.course) ?? null}, ${d.subject || d.name},
                ${stripHtml(d.message).slice(0, 8000)}, ${d.userfullname ?? null}, ${ts(d.created)},
                ${moodle.url(`/mod/forum/discuss.php?d=${d.discussion}`)})
              on conflict (moodle_key) do update set subject = excluded.subject, message = excluded.message
              returning (xmax = 0) as inserted`;
            if (row.inserted) { changes.push({ type: "announcement", module: codeOfCourse.get(r.value.f.course), title: d.subject || d.name }); bump("announcements_new"); }
          }
        }
      } catch (e) { errors.push(`Announcements: ${errMsg(e)}`); }
    }

    const fatal = errors.some((e) => e.startsWith("UCL Moodle does not allow core_enrol") || e.startsWith("UCL Moodle does not allow core_course_get_contents"));
    return await finish(fatal ? "failed" : errors.length ? "partial" : "ok");
  } catch (e) {
    errors.push(e instanceof MoodleError ? `Moodle: ${e.message}` : errMsg(e));
    return await finish("failed");
  }
}

function percent(g: string | null | undefined): number | null {
  if (!g) return null;
  const m = g.match(/(-?\d+(?:\.\d+)?)\s*%/);
  if (m) return Number(m[1]);
  const f = g.match(/^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/);
  if (f && Number(f[2]) > 0) return (Number(f[1]) / Number(f[2])) * 100;
  return null;
}
export { percent as parsePercent };

async function syncContents(code: string, sections: Section[], changes: Change[], bump: (k: string, n?: number) => void) {
  const sql = db();
  const seen: string[] = [];
  for (const [idx, s] of sections.entries()) {
    const secName = stripHtml(s.name) || (idx === 0 ? "General" : `Section ${idx}`);
    const week = parseWeek(secName);
    await sql`insert into sections (moodle_id, module_code, idx, name, summary, week, removed_at, updated_at)
      values (${s.id}, ${code}, ${idx}, ${secName}, ${stripHtml(s.summary).slice(0, 4000)}, ${week}, null, now())
      on conflict (moodle_id) do update set idx = excluded.idx, name = excluded.name, summary = excluded.summary,
        week = excluded.week, removed_at = null, updated_at = now()`;
    for (const m of s.modules) {
      if (m.uservisible === false) continue;
      const files = (m.contents ?? []).filter((f) => (f.type ?? "file") === "file" && f.fileurl && LIBRARY_FILE.test(f.filename));
      const urlTarget = m.modname === "url" ? m.contents?.find((c) => c.type === "url")?.fileurl ?? null : null;
      const entries = files.length ? files.map((f) => ({ f })) : [{ f: null }];
      for (const { f } of entries) {
        const key = `cm:${m.id}:${f?.filename ?? ""}`;
        seen.push(key);
        const itemWeek = week ?? parseWeek(m.name, f?.filename);
        const category = classify({ filename: f?.filename, itemName: m.name, sectionName: secName, modname: m.modname, url: urlTarget ?? undefined });
        const modified = ts(f?.timemodified ?? m.contentsinfo?.lastmodified ?? null);
        const [prev] = await sql`select id, filesize, timemodified, removed_at from resources where moodle_key = ${key}`;
        const changed = prev && ((f?.filesize ?? null) !== (prev.filesize === null ? null : Number(prev.filesize)) ||
          (modified?.getTime() ?? 0) !== (prev.timemodified ? new Date(prev.timemodified).getTime() : 0));
        const [row] = await sql`insert into resources (moodle_key, module_code, section_id, section_name, week, cm_id, modname, item_name,
            filename, fileurl, external_url, mimetype, filesize, timemodified, description, category)
          values (${key}, ${code}, ${s.id}, ${secName}, ${itemWeek}, ${m.id}, ${m.modname}, ${m.name}, ${f?.filename ?? ""},
            ${f?.fileurl ?? null}, ${urlTarget}, ${f?.mimetype ?? null}, ${f?.filesize ?? null}, ${modified},
            ${stripHtml(m.description).slice(0, 4000)}, ${category})
          on conflict (moodle_key) do update set section_id = excluded.section_id, section_name = excluded.section_name,
            week = excluded.week, item_name = excluded.item_name, fileurl = excluded.fileurl, external_url = excluded.external_url,
            mimetype = excluded.mimetype, filesize = excluded.filesize, timemodified = excluded.timemodified,
            description = excluded.description, category = excluded.category, last_seen = now(), removed_at = null,
            changed_at = case when ${!!changed} then now() else resources.changed_at end
          returning id`;
        if (!prev) {
          bump("resources_new");
          if (category !== "other" || f) changes.push({ type: `new_${category}`, module: code, title: f?.filename || m.name, detail: secName });
        } else if (changed) {
          bump("resources_changed");
          changes.push({ type: "file_updated", module: code, title: f?.filename || m.name, detail: secName });
        }
        // Readings: anything classified as reading, plus reading-list links.
        if (category === "reading") {
          await sql`insert into readings (moodle_key, source, module_code, week, section_name, title, url, resource_id, kind, instructions)
            values (${key}, 'moodle', ${code}, ${itemWeek}, ${secName}, ${f ? `${m.name}${files.length > 1 ? ` — ${f.filename}` : ""}` : m.name},
              ${urlTarget ?? m.url ?? null}, ${row.id}, ${/further/i.test(m.name + secName) ? "further" : /essential|required|core/i.test(m.name + secName) ? "essential" : "reading"},
              ${stripHtml(m.description || s.summary).slice(0, 3000)})
            on conflict (moodle_key) do update set
              module_code = excluded.module_code, week = excluded.week, section_name = excluded.section_name,
              title = case when readings.overrides ? 'title' then readings.title else excluded.title end,
              url = excluded.url, resource_id = excluded.resource_id, instructions = excluded.instructions,
              removed_at = null, updated_at = now()`;
        }
      }
    }
  }
  // Mark resources no longer on Moodle (never deleted: notes may cite them).
  const gone = await sql`update resources set removed_at = now()
    where module_code = ${code} and removed_at is null and not (moodle_key = any(${seen})) returning item_name, filename`;
  for (const g of gone) changes.push({ type: "removed", module: code, title: g.filename || g.item_name });
  await sql`update readings set removed_at = now() where module_code = ${code} and source = 'moodle' and removed_at is null and not (moodle_key = any(${seen}))`;
  bump("resources_removed", gone.length);
}

export async function rebuildLectureInventory(changes: Change[], bump: (k: string, n?: number) => void) {
  const sql = db();
  const rows = await sql`select id, module_code, week, category, item_name, filename, section_name from resources
    where removed_at is null and category in ('lecture','worksheet','solution') and filename <> ''`;
  const files: LibFile[] = rows.map((r) => ({ id: Number(r.id), module: r.module_code, week: r.week, category: r.category,
    itemName: r.item_name, filename: r.filename, sectionName: r.section_name }));
  for (const g of groupLectures(files)) {
    const [row] = await sql`insert into lectures (id, module_code, week, title, resource_ids, related_ids)
      values (${g.id}, ${g.module}, ${g.week}, ${g.title}, ${g.resourceIds}, ${g.relatedIds})
      on conflict (id) do update set week = excluded.week, resource_ids = excluded.resource_ids, related_ids = excluded.related_ids,
        title = case when lectures.status = 'done' then lectures.title else excluded.title end, updated_at = now()
      returning (xmax = 0) as inserted, status, generated_at`;
    if (row.inserted) { bump("lectures_new"); changes.push({ type: "lecture_added", module: g.module, title: g.title }); }
    else if (row.status === "done" && row.generated_at) {
      const [ch] = await sql`select max(coalesce(changed_at, first_seen)) as t from resources where id = any(${g.resourceIds})`;
      if (ch.t && new Date(ch.t) > new Date(row.generated_at)) {
        await sql`update lectures set source_changed_at = ${ch.t} where id = ${g.id}`;
        changes.push({ type: "lecture_slides_changed", module: g.module, title: g.title, detail: "notes were written from an older version" });
      }
    }
  }
}

type AssessmentIn = { key: string; module: string | null; title: string; kind: string; due: Date | null; opens?: Date | null; url: string | null; instructions?: string };

async function upsertAssessment(a: AssessmentIn, changes: Change[], bump: (k: string, n?: number) => void) {
  const sql = db();
  const [prev] = await sql`select id, due_at, overrides from assessments where moodle_key = ${a.key}`;
  if (!prev) {
    await sql`insert into assessments (moodle_key, source, module_code, title, kind, due_at, due_status, opens_at, url, instructions)
      values (${a.key}, 'moodle', ${a.module}, ${a.title}, ${a.kind}, ${a.due}, 'confirmed', ${a.opens ?? null}, ${a.url}, ${a.instructions ?? null})`;
    bump("assessments_new");
    if (!a.due || a.due.getTime() > Date.now() - 86400000) changes.push({ type: "new_assessment", module: a.module ?? undefined, title: a.title, detail: a.due?.toISOString() });
    return;
  }
  const ov = (prev.overrides ?? {}) as Record<string, unknown>;
  const oldDue = prev.due_at ? new Date(prev.due_at).getTime() : null;
  const newDue = a.due?.getTime() ?? null;
  const dueChanged = oldDue !== newDue && !ov.due_at;
  await sql`update assessments set
      module_code = ${a.module}, url = ${a.url}, opens_at = ${a.opens ?? null},
      title = case when overrides ? 'title' then title else ${a.title} end,
      kind = case when overrides ? 'kind' then kind else ${a.kind} end,
      instructions = coalesce(${a.instructions ?? null}, instructions),
      previous_due_at = case when ${dueChanged} then due_at else previous_due_at end,
      due_changed_at = case when ${dueChanged} then now() else due_changed_at end,
      due_at = case when overrides ? 'due_at' then due_at else ${a.due} end,
      due_status = case when overrides ? 'due_at' then due_status else 'confirmed' end,
      removed_at = null, updated_at = now()
    where id = ${prev.id}`;
  if (dueChanged) {
    bump("deadlines_changed");
    changes.push({ type: "deadline_changed", module: a.module ?? undefined, title: a.title,
      detail: `${oldDue ? new Date(oldDue).toISOString() : "none"} → ${a.due?.toISOString() ?? "none"}` });
  }
}

type GradeIn = { key: string; module: string; item: string; type: string; grade: string; pct?: string; range?: string; weight?: string; feedback?: string | null; graded?: Date | null; total?: boolean };

async function upsertGrade(g: GradeIn, changes: Change[], bump: (k: string, n?: number) => void) {
  const sql = db();
  const pct = percent(g.pct ?? null) ?? percent(g.grade);
  const [row] = await sql`insert into grades (moodle_key, source, module_code, item_name, item_type, grade, percent, range, weight, feedback, graded_at, is_course_total)
    values (${g.key}, 'moodle', ${g.module}, ${g.item}, ${g.type}, ${g.grade}, ${pct}, ${g.range ?? null}, ${g.weight ?? null},
      ${g.feedback ?? null}, ${g.graded ?? null}, ${!!g.total})
    on conflict (moodle_key) do update set grade = excluded.grade, percent = excluded.percent, range = excluded.range,
      weight = excluded.weight, feedback = excluded.feedback, graded_at = excluded.graded_at, item_name = excluded.item_name, updated_at = now()
    returning (xmax = 0) as inserted`;
  if (row.inserted && !g.total) { bump("marks_new"); changes.push({ type: "mark_released", module: g.module, title: g.item, detail: g.grade }); }
}
