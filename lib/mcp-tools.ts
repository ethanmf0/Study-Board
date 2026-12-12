// MCP tools for Claude (desktop, mobile, web). The nine original tools are kept with the same names and
// arguments; new read tools and authenticated write tools are added. Write tools are marked
// readOnlyHint:false so Claude asks before using them (depending on your connector settings).
import { safeLoadBoard, type BoardData } from "./board";
import { studentProfile, PROFILE_SHORT, DEFAULT_BACKGROUND } from "./student-profile";
import { revisionIndex, getWeek } from "./revision";
import { listSlides, extractPages } from "./slides";
import { hasDb, db, getSetting, plain } from "./db";
import { generatePlan } from "./plan-db";
import { londonDate, MASTERY, type Mastery } from "./planner";
import { topicTree, setMastery, recommendTopics, masterySuggestions, recordAttempt, type MasteryField } from "./mastery";
import { saveNote } from "./notes/save";
import { notesSystemPrompt, readingSystemPrompt } from "./ai/prompts";
import { syncMoodle } from "./sync/moodle-sync";

const TZ = "Europe/London";
const day = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const within = (iso: string, days: number) => {
  const t = new Date(iso).getTime();
  return t >= Date.now() - 86400000 && t <= Date.now() + days * 86400000;
};
const needDb = () => { if (!hasDb()) throw new Error("This needs the board's database (DATABASE_URL), which is not configured."); };
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));

type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[] };
type Tool = { name: string; description: string; inputSchema: Schema; write?: boolean; board?: boolean; run: (args: Record<string, unknown>, data: BoardData) => unknown | Promise<unknown> };

const deadlines = (d: BoardData, days: number) =>
  d.deadlines.filter((x) => within(x.due, days)).map((x) => ({
    id: x.id, title: x.title, module: x.course, due: when(x.due), days_left: Math.ceil((new Date(x.due).getTime() - Date.now()) / 86400000),
    start_by: when(x.startBy), book_office_hours_by: x.bookOfficeHours.map(when), link: x.url, instructions: x.instructions,
    kind: x.kind, date_source: x.dueStatus ?? "confirmed", previous_due: x.previousDue ? when(x.previousDue) : undefined,
    weighting_percent: x.weighting ?? "unknown (not published on Moodle; never guess)", status: x.status, mark: x.mark ?? undefined,
  }));
const classes = (d: BoardData, days: number) =>
  d.seminars.filter((s) => within(s.start, days)).map((s) => ({ what: s.title, start: when(s.start), end: when(s.end), where: s.location, module: s.module ?? undefined, detail: s.detail || undefined }));
const modFilter = (a: Record<string, unknown>) => str(a.module).toUpperCase();

export const tools: Tool[] = [
  // ---- original tools (same names and arguments) ----
  {
    name: "today_plan", board: true,
    description: "What to study today: today's classes, a timed study plan (what, why, how long, which material), coursework to start, office hours to book, deadlines in the next 7 days, and any sync problems.",
    inputSchema: { type: "object", properties: {} },
    run: async (_a, d) => {
      const today = day(new Date().toISOString());
      const plan = hasDb() ? await generatePlan(londonDate(new Date())).catch(() => null) : null;
      return {
        date: today, study_days: d.studyDays,
        classes_today: d.seminars.filter((s) => day(s.start) === today).map((s) => ({ what: s.title, start: when(s.start), end: when(s.end), where: s.location })),
        study_plan: plan?.tasks.map((t) => ({ id: t.id, task: t.title, why: t.why, minutes: t.minutes, module: t.module_code, topic: t.topic, activity: t.activity, at: t.start_at ? when(t.start_at) : undefined, status: t.status, link: t.link })),
        start_now: d.deadlines.filter((x) => new Date(x.startBy).getTime() <= Date.now() + 2 * 86400000 && within(x.due, 60) && x.status !== "submitted").map((x) => ({ title: x.title, module: x.course, due: when(x.due) })),
        book_office_hours: d.deadlines.filter((x) => x.bookOfficeHours.some((b) => Math.abs(new Date(b).getTime() - Date.now()) < 3 * 86400000)).map((x) => ({ module: x.course, for: x.title })),
        due_next_7_days: deadlines(d, 7).map(({ title, module, due, days_left }) => ({ title, module, due, days_left })),
        problems: d.errors,
      };
    },
  },
  {
    name: "deadlines", board: true,
    description: "Upcoming coursework, quizzes, tests and exams from UCL Moodle (plus ones the student added) with start-by dates, office-hours booking dates, instructions, date source (confirmed from Moodle / manual / estimated), weighting if known, and whether the date changed.",
    inputSchema: { type: "object", properties: { days_ahead: { type: "number", description: "How many days ahead to include (default 60)" } } },
    run: (a, d) => deadlines(d, Number(a.days_ahead ?? 60)),
  },
  {
    name: "timetable", board: true,
    description: "Lectures, seminars, tutorials and other classes from the student's UCL timetable.",
    inputSchema: { type: "object", properties: { days_ahead: { type: "number", description: "How many days ahead (default 7, max 14)" } } },
    run: (a, d) => classes(d, Math.min(14, Number(a.days_ahead ?? 7))),
  },
  {
    name: "readings", board: true,
    description: "Assigned readings and resources from Moodle (and added by hand): module, week, status (to_read/reading/done), instructions, link, and whether an AI summary exists (read it with reading_summary).",
    inputSchema: { type: "object", properties: { module: { type: "string", description: "Optional module code filter, e.g. SOCS0024" } } },
    run: (a, d) => d.readings.filter((r) => !a.module || r.course.toLowerCase().includes(str(a.module).toLowerCase()))
      .map((r) => ({ id: r.id, module: r.course, week: r.section, name: r.name, status: r.status, added: when(r.updated), instructions: r.instructions || undefined, link: r.url, has_summary: r.hasSummary })),
  },
  {
    name: "marks", board: true,
    description: "Marks and feedback released in Moodle so far (module totals and individual items, with weightings when Moodle shows them). Official marks only; missing marks are never estimated.",
    inputSchema: { type: "object", properties: {} },
    run: (_a, d) => ({ marks: d.grades, note: "Unweighted unless a weight is shown. A First at UCL is 70%+; the official record is in Portico." }),
  },
  {
    name: "student_profile",
    description: "How to teach this student: background, modules, and the required style for notes, explanations, flashcards and practice. Read this before teaching or writing notes.",
    inputSchema: { type: "object", properties: {} },
    run: async () => ({ profile: studentProfile((await getSetting<{ background?: string } | null>("student_profile", null))?.background ?? DEFAULT_BACKGROUND) }),
  },
  {
    name: "revision",
    description: "The student's revision notes, one per lecture: full notes (Markdown with LaTeX), summary, key ideas, topics, flashcards, practice questions with model answers and a quiz, plus links to the original Moodle files (sourceFiles, related). Call without id to list lectures (filter by module or search); pass id for one lecture in full. To check or extend a note, read the original with read_lecture_file. Use these to teach, quiz and test the student — one question at a time.",
    inputSchema: { type: "object", properties: {
      id: { type: "string", description: "Lecture id from the list" },
      module: { type: "string", description: "Optional module code filter, e.g. MATH0045" },
      search: { type: "string", description: "Optional words to find in titles, e.g. 'elasticity' or 'eigen'" } } },
    run: async (a) => {
      if (a.id) return (await getWeek(str(a.id))) ?? { error: "No lecture with that id" };
      const words = str(a.search).toLowerCase().split(/\s+/).filter(Boolean);
      return (await revisionIndex()).filter((w) => !a.module || w.course.toLowerCase().includes(str(a.module).toLowerCase()))
        .filter((w) => words.every((x) => `${w.title} ${w.week}`.toLowerCase().includes(x)))
        .map((w) => ({ id: w.id, module: w.course, week: w.week, title: w.title, kind: w.kind ?? "lecture", full_notes: w.extensive, quiz: w.quizLength, flashcards: w.cards }));
    },
  },
  {
    name: "lecture_files",
    description: "Every lecture, seminar and tutorial file (PDF/PPTX/DOCX…) posted on the student's UCL Moodle for their four modules, grouped by module and section. Use the returned file link with read_lecture_file to read one.",
    inputSchema: { type: "object", properties: {
      module: { type: "string", description: "Module code filter, e.g. MATH0045 (recommended: the full list is long)" },
      search: { type: "string", description: "Optional words to match in file or section names, e.g. 'week 3' or 'worksheet'" } } },
    run: async (a) => {
      const mod = str(a.module).toLowerCase();
      const words = str(a.search).toLowerCase().split(/\s+/).filter(Boolean);
      if (hasDb()) {
        const rows = await db()`select module_code, section_name, week, item_name, filename, filesize, timemodified, fileurl, category from resources
          where removed_at is null and fileurl is not null order by module_code, week nulls last, section_name, filename`;
        const groups = new Map<string, { module: string; section: string; week: number | null; files: unknown[] }>();
        for (const r of rows) {
          if (mod && !r.module_code.toLowerCase().includes(mod)) continue;
          if (!words.every((w) => `${r.filename} ${r.item_name} ${r.section_name} ${r.category}`.toLowerCase().includes(w))) continue;
          const k = `${r.module_code}|${r.section_name}`;
          const g = groups.get(k) ?? { module: r.module_code, section: r.section_name, week: r.week, files: [] as unknown[] };
          g.files.push({ name: r.filename, item: r.item_name, type: r.category, size_mb: +(Number(r.filesize ?? 0) / 1048576).toFixed(1), updated: r.timemodified ? new Date(r.timemodified).toISOString().slice(0, 10) : undefined, file: r.fileurl });
          groups.set(k, g);
        }
        return [...groups.values()];
      }
      return (await listSlides()).filter((s) => !mod || s.course.toLowerCase().includes(mod))
        .map((s) => ({ module: s.course, section: s.section, files: s.files
          .filter((f) => words.every((w) => `${f.filename} ${f.module} ${s.section}`.toLowerCase().includes(w)))
          .map((f) => ({ name: f.filename, item: f.module, size_mb: +(f.size / 1048576).toFixed(1), updated: f.modified.slice(0, 10), file: f.fileurl })) }))
        .filter((s) => s.files.length);
    },
  },
  {
    name: "read_lecture_file",
    description: "Read the text of one Moodle lecture file (slides, notes, worksheets, solutions) by its file link from lecture_files. Returns pages/slides in order; long files come in chunks, so call again with from_page to continue. Diagrams and images are NOT included — say so if a figure matters, and suggest the student opens the file on the board's Lectures tab.",
    inputSchema: { type: "object", properties: {
      file: { type: "string", description: "The file link from lecture_files" },
      from_page: { type: "number", description: "First page/slide to return, starting at 1 (default 1)" } }, required: ["file"] },
    run: async (a) => {
      const file = str(a.file);
      const name = decodeURIComponent(file.split("?")[0].split("/").pop() ?? "");
      const pages = await extractPages(file, name);
      const from = Math.max(1, Number(a.from_page ?? 1) | 0);
      const out: string[] = [];
      let chars = 0, i = from - 1;
      for (; i < pages.length && chars < 40000; i++) { const t = `--- page ${i + 1}\n${pages[i]}`; out.push(t); chars += t.length; }
      return { name, total_pages: pages.length, pages_returned: `${from}-${i}`, next_from_page: i < pages.length ? i + 1 : null, text: out.join("\n\n") };
    },
  },

  // ---- new read tools ----
  {
    name: "topics",
    description: "Topic and subtopic tracker with mastery levels (overall, theory, problem-solving), last reviewed date, linked lecture and logged weaknesses. Levels: unassessed, not_understood, developing, competent, strong. Use to answer 'which topics have I not mastered?'.",
    inputSchema: { type: "object", properties: { module: { type: "string", description: "Module code, e.g. MATH0045" }, not_mastered: { type: "boolean", description: "Only topics below 'competent'" } } },
    run: async (a) => {
      needDb();
      const rows = (await topicTree(modFilter(a) || undefined)) as Record<string, unknown>[];
      return rows.filter((t) => !a.not_mastered || ["unassessed", "not_understood", "developing"].includes(str(t.status)))
        .map((t) => ({ id: t.id, module: t.module_code, kind: t.kind, parent_id: t.parent_id, name: t.name, week: t.week, lecture_id: t.lecture_id,
          mastery: t.status, theory: t.theory_mastery, problem_solving: t.quantitative ? t.problem_mastery : undefined, last_reviewed: t.last_reviewed, weaknesses: t.weak, notes: t.notes }));
    },
  },
  {
    name: "revision_priorities",
    description: "Which topics to revise next and why (mastery, weaknesses, time since review, upcoming assessments, prerequisites), plus quiz-based mastery suggestions awaiting the student's approval. Use for 'quiz me on my weakest topics'.",
    inputSchema: { type: "object", properties: { limit: { type: "number", description: "How many (default 8)" } } },
    run: async (a) => { needDb(); return { recommendations: await recommendTopics(Number(a.limit ?? 8)), suggested_mastery_changes: await masterySuggestions() }; },
  },
  {
    name: "weakness_bank",
    description: "Recurring problems, misconceptions and open questions the student has logged or that came from wrong quiz answers.",
    inputSchema: { type: "object", properties: { module: { type: "string" }, include_resolved: { type: "boolean" } } },
    run: async (a) => {
      needDb();
      const sql = db();
      return plain(await sql`select id, module_code, lecture_id, topic_id, kind, description, occurrences, first_seen, last_seen, resolved_at, source from weaknesses
        where ${a.include_resolved ? sql`true` : sql`resolved_at is null`} ${modFilter(a) ? sql`and module_code = ${modFilter(a)}` : sql``}
        order by occurrences desc, last_seen desc limit 100`);
    },
  },
  {
    name: "note_instructions",
    description: "The exact standard and format for writing a lecture note (for save_lecture_note) or a reading summary (for save_reading_summary), personalised to this student. Read it before writing either. Workflow for a lecture: lecture_inventory (pick a pending one) → read_lecture_file for its slides, worksheets and solutions → write the note → save_lecture_note.",
    inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["lecture", "reading"] } } },
    run: async (a) => {
      const bg = (await withDbSetting())?.background ?? DEFAULT_BACKGROUND;
      return { instructions: str(a.kind) === "reading" ? readingSystemPrompt(bg) : notesSystemPrompt(bg) };
    },
  },
  {
    name: "lecture_inventory",
    description: "Every lecture identified on Moodle with note status (pending, queued, done, failed, skipped), week and attached files. Shows what notes exist and the remaining backlog.",
    inputSchema: { type: "object", properties: { module: { type: "string" } } },
    run: async (a) => {
      needDb();
      const sql = db();
      return plain(await sql`select id, module_code, week, title, status, attempts, last_error, generated_at, source_changed_at from lectures
        ${modFilter(a) ? sql`where module_code = ${modFilter(a)}` : sql``} order by module_code, week nulls last, id`);
    },
  },
  {
    name: "reading_summary",
    description: "The saved AI summary of a reading (main argument, concepts, terminology, evidence, methodology, conclusions, limitations, criticisms, connections, exam relevance), with the reading's details and file link.",
    inputSchema: { type: "object", properties: { id: { type: "number", description: "Reading id from readings" } }, required: ["id"] },
    run: async (a) => {
      needDb();
      const [r] = await db()`select r.id, r.title, r.author, r.module_code, r.week, r.url, r.status, r.summary_md, r.summary_source, r.summary_at, res.fileurl as file
        from readings r left join resources res on res.id = r.resource_id where r.id = ${Number(a.id)}`;
      return r ? plain(r) : { error: "No reading with that id" };
    },
  },
  {
    name: "announcements",
    description: "Recent Moodle announcements for the student's modules.",
    inputSchema: { type: "object", properties: { module: { type: "string" }, days: { type: "number", description: "How far back (default 21)" } } },
    run: async (a) => {
      needDb();
      const sql = db();
      return plain(await sql`select module_code, subject, message, author, posted_at, url from announcements
        where posted_at > now() - make_interval(days => ${Number(a.days ?? 21)}) ${modFilter(a) ? sql`and module_code = ${modFilter(a)}` : sql``}
        order by posted_at desc limit 30`);
    },
  },
  {
    name: "subtopic_ratings",
    description: "The student's own 1-5 understanding rating for every subtopic, mirrored from their Google Sheet (main topic, subtopic, learning objective, level, status, last reviewed, evidence). Use it to pick what to revise; the sheet is the source of truth, so suggest changes rather than claiming them.",
    inputSchema: { type: "object", properties: { module: { type: "string" }, max_level: { type: "number", description: "Only subtopics at or below this level" } } },
    run: async (a) => {
      needDb();
      const sql = db();
      const m = modFilter(a);
      const max = typeof a.max_level === "number" ? a.max_level : 5;
      return plain(await sql`select module_code, main_topic, subtopic, description, level, status, last_reviewed, evidence, week from subtopics
        where (level is null or level <= ${max}) ${m ? sql`and module_code = ${m}` : sql``} order by module_code, sort`);
    },
  },
  {
    name: "office_hours_and_notes",
    description: "Office hours and staff contacts the student recorded.",
    inputSchema: { type: "object", properties: { module: { type: "string" } } },
    run: async (a) => {
      needDb();
      const sql = db();
      const m = modFilter(a);
      return {
        office_hours: plain(await sql`select * from office_hours ${m ? sql`where module_code = ${m}` : sql``}`),
      };
    },
  },
  {
    name: "sync_status",
    description: "When Moodle and the timetable last synced, recent errors, which Moodle functions UCL does not allow, and the note-generation backlog.",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      needDb();
      const sql = db();
      return plain({
        last_moodle_sync: await getSetting("last_moodle_sync", null), moodle: await getSetting("moodle_site", null),
        recent_runs: await sql`select kind, status, started_at, finished_at, stats, errors from sync_runs order by id desc limit 6`,
        lectures: await sql`select status, count(*)::int as n from lectures group by status`,
      });
    },
  },

  // ---- write tools (need the student's go-ahead in chat) ----
  {
    name: "update_mastery", write: true,
    description: "Set a topic's mastery level after the student agrees (never because they merely opened notes or attended). field: status (overall), theory_mastery or problem_mastery. level: unassessed | not_understood | developing | competent | strong.",
    inputSchema: { type: "object", properties: { topic_id: { type: "number" }, field: { type: "string", enum: ["status", "theory_mastery", "problem_mastery"] },
      level: { type: "string", enum: [...MASTERY] }, note: { type: "string", description: "Evidence, e.g. '4/5 on practice questions'" } }, required: ["topic_id", "level"] },
    run: async (a) => { needDb(); await setMastery(Number(a.topic_id), (str(a.field) || "status") as MasteryField, str(a.level) as Mastery, "mcp", str(a.note) || undefined); return { saved: true }; },
  },
  {
    name: "log_weakness", write: true,
    description: "Add a weakness, misconception or open question to the student's weakness bank (e.g. after a wrong answer in practice).",
    inputSchema: { type: "object", properties: { module: { type: "string" }, description: { type: "string" }, kind: { type: "string", enum: ["weakness", "misconception", "question"] },
      topic_id: { type: "number" }, lecture_id: { type: "string" } }, required: ["description"] },
    run: async (a) => {
      needDb();
      const [r] = await db()`insert into weaknesses (module_code, topic_id, lecture_id, kind, description, source)
        values (${modFilter(a) || null}, ${a.topic_id ? Number(a.topic_id) : null}, ${str(a.lecture_id) || null}, ${str(a.kind) || "weakness"}, ${str(a.description)}, 'mcp') returning id`;
      return { saved: true, id: Number(r.id) };
    },
  },
  {
    name: "record_practice", write: true,
    description: "Record the result of a practice question or quiz item the student just answered in chat, so revision history and mastery suggestions stay accurate.",
    inputSchema: { type: "object", properties: { lecture_id: { type: "string" }, topic_id: { type: "number" }, item: { type: "string", description: "e.g. 'q:2' or a short label" },
      correct: { type: "boolean" }, answer_summary: { type: "string" }, feedback: { type: "string" } }, required: ["item"] },
    run: async (a) => {
      needDb();
      return { saved: true, id: await recordAttempt({ lectureId: str(a.lecture_id) || null, topicId: a.topic_id ? Number(a.topic_id) : null, itemType: "question",
        itemRef: str(a.item), correct: typeof a.correct === "boolean" ? a.correct : null, answer: str(a.answer_summary) || null, feedback: str(a.feedback) || null, question: str(a.item) }) };
    },
  },
  {
    name: "save_lecture_note", write: true,
    description: "Save a full lecture note written in the board's note format (front matter + ## Summary / Key ideas / Notes / Topics / Flashcards / Questions / Quiz). The board validates it (length, 15–25 flashcards, 5–8 questions, 8–10 quiz items) and updates the topic tracker and lecture inventory. Read student_profile and the original files first.",
    inputSchema: { type: "object", properties: { markdown: { type: "string" } }, required: ["markdown"] },
    run: async (a) => { needDb(); return saveNote(str(a.markdown), "mcp"); },
  },
  {
    name: "save_reading_summary", write: true,
    description: "Save a summary for a reading (Markdown with the 10 sections: main argument … exam relevance; separate the author's claims from interpretation).",
    inputSchema: { type: "object", properties: { id: { type: "number" }, markdown: { type: "string" } }, required: ["id", "markdown"] },
    run: async (a) => {
      needDb();
      const [r] = await db()`update readings set summary_md = ${str(a.markdown)}, summary_at = now(), summary_source = 'mcp', updated_at = now() where id = ${Number(a.id)} returning id`;
      return r ? { saved: true } : { error: "No reading with that id" };
    },
  },
  {
    name: "update_reading_status", write: true,
    description: "Mark a reading to_read, reading, done or skipped.",
    inputSchema: { type: "object", properties: { id: { type: "number" }, status: { type: "string", enum: ["to_read", "reading", "done", "skipped"] } }, required: ["id", "status"] },
    run: async (a) => { needDb(); await db()`update readings set status = ${str(a.status)}, updated_at = now() where id = ${Number(a.id)}`; return { saved: true }; },
  },
  {
    name: "update_plan_task", write: true,
    description: "Mark a study-plan task (id from today_plan) done, postponed (moves to tomorrow) or dropped.",
    inputSchema: { type: "object", properties: { id: { type: "number" }, status: { type: "string", enum: ["done", "postponed", "dropped", "todo"] } }, required: ["id", "status"] },
    run: async (a) => { needDb(); const { updateTask } = await import("./plan-db"); return (await updateTask(Number(a.id), { status: str(a.status) })) ?? { error: "No such task" }; },
  },
  {
    name: "add_assessment", write: true,
    description: "Add an assessment or exam the student tells you about that is not on Moodle. Only record dates/weightings the student gives you; mark guesses as 'estimated'.",
    inputSchema: { type: "object", properties: { module: { type: "string" }, title: { type: "string" }, kind: { type: "string", enum: ["coursework", "exam", "quiz", "test", "presentation", "other"] },
      due_at: { type: "string", description: "ISO date-time, UK time if no zone" }, date_status: { type: "string", enum: ["manual", "estimated"] }, weighting_percent: { type: "number" } }, required: ["title"] },
    run: async (a) => {
      needDb();
      const [r] = await db()`insert into assessments (source, module_code, title, kind, due_at, due_status, weighting, weighting_source)
        values ('manual', ${modFilter(a) || null}, ${str(a.title)}, ${str(a.kind) || "other"}, ${a.due_at ? new Date(str(a.due_at)) : null},
          ${str(a.date_status) || "manual"}, ${a.weighting_percent === undefined ? null : Number(a.weighting_percent)}, ${a.weighting_percent !== undefined ? "manual" : null}) returning id`;
      return { saved: true, id: Number(r.id) };
    },
  },
  {
    name: "sync_now", write: true,
    description: "Run a Moodle sync now (normally automatic every few hours). Returns what changed.",
    inputSchema: { type: "object", properties: {} },
    run: async () => { needDb(); const r = await syncMoodle("api"); return { status: r.status, stats: r.stats, changes: r.changes.slice(0, 40), errors: r.errors }; },
  },
];

async function withDbSetting() {
  return hasDb() ? getSetting<{ background?: string } | null>("student_profile", null) : null;
}

export async function runTool(name: string, args: Record<string, unknown>) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`Unknown tool ${name}`);
  const data = tool.board ? await safeLoadBoard() : ({} as BoardData);
  return tool.run(args ?? {}, data);
}

export const SERVER_INSTRUCTIONS = "The student's UCL Study Board. Use today_plan for 'what should I study today', deadlines for 'what's due', readings / reading_summary for reading work, topics and revision_priorities for mastery and 'quiz me on my weakest topics', revision for notes, flashcards, questions and quizzes, and lecture_files + read_lecture_file to read the actual Moodle files. To write missing lecture notes or reading summaries: note_instructions, lecture_inventory, read_lecture_file, then save_lecture_note / save_reading_summary. When teaching from revision notes, cross-check facts against the original files and say if anything differs. Practise ONE question at a time; ask for working; explain why answers are right or wrong instead of just revealing them; then offer record_practice / log_weakness. Change mastery only with the student's agreement (update_mastery). Never invent exam dates, weightings, marks or lecturer statements. Times are UK time. " + PROFILE_SHORT;
