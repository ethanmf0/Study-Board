import { safeLoadBoard, type BoardData } from "./board";
import { STUDENT_PROFILE } from "@/lib/student-profile";
import { revision, getWeek } from "./revision";
import { listSlides, extractPages } from "./slides";

const TZ = "Europe/London";
const day = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const within = (iso: string, days: number) => {
  const t = new Date(iso).getTime();
  return t >= Date.now() - 86400000 && t <= Date.now() + days * 86400000;
};

type Tool = {
  name: string; description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  run: (args: Record<string, unknown>, data: BoardData) => unknown;
};

const deadlines = (d: BoardData, days: number) =>
  d.deadlines.filter((x) => within(x.due, days)).map((x) => ({
    title: x.title, module: x.course, due: when(x.due), start_by: when(x.startBy),
    book_office_hours_by: x.bookOfficeHours.map(when), link: x.url, instructions: x.instructions,
  }));
const classes = (d: BoardData, days: number) =>
  d.seminars.filter((s) => within(s.start, days)).map((s) => ({ what: s.title, start: when(s.start), end: when(s.end), where: s.location, detail: s.detail || undefined }));

export const tools: Tool[] = [
  {
    name: "today_plan",
    description: "Today's plan from the student's Study Board: today's classes, coursework to start, office hours to book, and deadlines in the next 7 days.",
    inputSchema: { type: "object", properties: {} },
    run: (_a, d) => {
      const today = day(new Date().toISOString());
      return {
        date: today, study_days: d.studyDays,
        classes_today: d.seminars.filter((s) => day(s.start) === today).map((s) => ({ what: s.title, start: when(s.start), end: when(s.end), where: s.location })),
        start_now: d.deadlines.filter((x) => new Date(x.startBy).getTime() <= Date.now() + 2 * 86400000 && within(x.due, 60)).map((x) => ({ title: x.title, module: x.course, due: when(x.due) })),
        book_office_hours: d.deadlines.filter((x) => x.bookOfficeHours.some((b) => Math.abs(new Date(b).getTime() - Date.now()) < 3 * 86400000)).map((x) => ({ module: x.course, for: x.title })),
        due_next_7_days: deadlines(d, 7).map(({ title, module, due }) => ({ title, module, due })),
        problems: d.errors,
      };
    },
  },
  {
    name: "deadlines",
    description: "Upcoming coursework deadlines from UCL Moodle with start-by dates, office-hours booking dates and instructions.",
    inputSchema: { type: "object", properties: { days_ahead: { type: "number", description: "How many days ahead to include (default 60)" } } },
    run: (a, d) => deadlines(d, Number(a.days_ahead ?? 60)),
  },
  {
    name: "timetable",
    description: "Lectures, workshops, tutorials and other classes from the student's UCL timetable.",
    inputSchema: { type: "object", properties: { days_ahead: { type: "number", description: "How many days ahead (default 7, max 14)" } } },
    run: (a, d) => classes(d, Math.min(14, Number(a.days_ahead ?? 7))),
  },
  {
    name: "readings",
    description: "Readings and resources added to Moodle in the last two weeks, with their instructions.",
    inputSchema: { type: "object", properties: { module: { type: "string", description: "Optional module code filter, e.g. SOCS0030" } } },
    run: (a, d) => d.readings.filter((r) => !a.module || r.course.toLowerCase().includes(String(a.module).toLowerCase()))
      .map((r) => ({ module: r.course, week: r.section, name: r.name, added: when(r.updated), instructions: r.instructions, link: r.url })),
  },
  {
    name: "marks",
    description: "Marks released in Moodle so far, per module.",
    inputSchema: { type: "object", properties: {} },
    run: (_a, d) => ({ marks: d.grades, note: "Unweighted. A First at UCL is 70%+; official classification is in Portico." }),
  },
  {
    name: "student_profile",
    description: "How to teach this student: their A-level background, what to explain from first principles, and the required style for notes, explanations and flashcards. Read this before teaching or writing notes.",
    inputSchema: { type: "object", properties: {} },
    run: () => ({ profile: STUDENT_PROFILE }),
  },
  {
    name: "revision",
    description: "The student's revision notes, one per lecture: full lecture notes (Markdown, covering everything on the slides), summary, key ideas, flashcards, seminar questions with model answers and a quiz, plus links to the original Moodle files (sourceFiles, related). Call without id to list lectures (filter by module or search); pass id for one lecture in full. To check or extend a note, read the original with read_lecture_file using a sourceFiles link. Use these to teach, quiz and test the student.",
    inputSchema: { type: "object", properties: {
      id: { type: "string", description: "Lecture id from the list" },
      module: { type: "string", description: "Optional module code filter, e.g. MATH0045" },
      search: { type: "string", description: "Optional words to find in titles, e.g. 'mohr' or 'timber'" } } },
    run: (a) => {
      if (a.id) return getWeek(String(a.id)) ?? { error: "No lecture with that id" };
      const words = String(a.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      return revision.filter((w) => !a.module || w.course.toLowerCase().includes(String(a.module).toLowerCase()))
        .filter((w) => words.every((x) => `${w.title} ${w.week} ${w.keyIdeas.join(" ")}`.toLowerCase().includes(x)))
        .map((w) => ({ id: w.id, module: w.course, week: w.week, title: w.title, kind: w.kind ?? "lecture", full_notes: !!w.notes }));
    },
  },
];

tools.push(
  {
    name: "lecture_files",
    description: "Every lecture, seminar and tutorial file (PDF/PPTX/DOCX) posted on the student's UCL Moodle, grouped by module and section, of any age. Use the returned file link with read_lecture_file to read one.",
    inputSchema: { type: "object", properties: {
      module: { type: "string", description: "Module code filter, e.g. MATH0045 (recommended: the full list is long)" },
      search: { type: "string", description: "Optional words to match in file or section names, e.g. 'lecture 3' or 'steel'" } } },
    run: () => null, // handled async in runTool
  },
  {
    name: "read_lecture_file",
    description: "Read the text of one Moodle lecture file (slides, notes, worksheets) by its file link from lecture_files. Returns pages/slides in order; long files come in chunks, so call again with from_page to continue. Diagrams and images are not included, only text.",
    inputSchema: { type: "object", properties: {
      file: { type: "string", description: "The file link from lecture_files" },
      from_page: { type: "number", description: "First page/slide to return, starting at 1 (default 1)" } }, required: ["file"] },
    run: () => null,
  },
);

async function lectureFiles(a: Record<string, unknown>) {
  const mod = String(a.module ?? "").toLowerCase();
  const words = String(a.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return (await listSlides())
    .filter((s) => !mod || s.course.toLowerCase().includes(mod))
    .map((s) => ({ module: s.course, section: s.section, files: s.files
      .filter((f) => words.every((w) => `${f.filename} ${f.module} ${s.section}`.toLowerCase().includes(w)))
      .map((f) => ({ name: f.filename, item: f.module, size_mb: +(f.size / 1048576).toFixed(1), updated: f.modified.slice(0, 10), file: f.fileurl })) }))
    .filter((s) => s.files.length);
}

async function readLecture(a: Record<string, unknown>) {
  const file = String(a.file ?? "");
  const name = decodeURIComponent(file.split("?")[0].split("/").pop() ?? "");
  const pages = await extractPages(file, name);
  const from = Math.max(1, Number(a.from_page ?? 1) | 0);
  const out: string[] = [];
  let chars = 0, i = from - 1;
  for (; i < pages.length && chars < 40000; i++) { const t = `--- page ${i + 1}\n${pages[i]}`; out.push(t); chars += t.length; }
  return { name, total_pages: pages.length, pages_returned: `${from}-${i}`, next_from_page: i < pages.length ? i + 1 : null, text: out.join("\n\n") };
}

export async function runTool(name: string, args: Record<string, unknown>) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`Unknown tool ${name}`);
  if (name === "lecture_files") return lectureFiles(args ?? {});
  if (name === "read_lecture_file") return readLecture(args ?? {});
  const data = name === "revision" ? ({} as BoardData) : await safeLoadBoard();
  return tool.run(args ?? {}, data);
}
