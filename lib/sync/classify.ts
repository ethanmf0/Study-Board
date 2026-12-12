// Pure helpers for turning Moodle course contents into a lecture library. No I/O, unit-tested.

export type Category = "lecture" | "worksheet" | "solution" | "reading" | "assessment" | "admin" | "recording" | "other";

const has = (s: string, re: RegExp) => re.test(s);

/** Best-effort category from file name, item name, section name and Moodle module type. */
export function classify(input: { filename?: string; itemName: string; sectionName?: string; modname: string; url?: string }): Category {
  const f = (input.filename ?? "").toLowerCase();
  const n = input.itemName.toLowerCase();
  const s = (input.sectionName ?? "").toLowerCase();
  const all = `${f} ${n}`;
  if (input.modname === "assign") return "assessment";
  if (input.modname === "quiz") return "assessment";
  if (has(all, /\b(solution|solutions|answers?|model answer|mark ?scheme|worked solutions?|sol\b|soln)/)) return "solution";
  if (has(all, /\b(worksheet|problem ?sets?|problem ?sheets?|exercises?|tutorial|seminar (questions|tasks|sheet)|ps ?\d+|pset|homework|practice questions|exam questions|past papers?)\b/)) return "worksheet";
  if (has(all, /\b(recording|lecturecast|panopto|echo ?360|video)\b/) || input.modname === "lti" && has(all, /record|cast|panopto/)) return "recording";
  if (has(all, /\b(handbook|syllabus|module (outline|guide|information)|assessment (brief|guidance|criteria)|marking criteria|reading list overview|timetable|welcome)\b/)) return "admin";
  if (input.modname === "url" && has(`${input.url ?? ""} ${n}`, /readinglists|rl\.talis|talis|doi\.org|jstor|journal|article|chapter|book/)) return "reading";
  if (has(all, /\b(reading|readings|chapter|ch\. ?\d|article|paper|essential|further reading|required reading)\b/)) return "reading";
  if (has(all, /\b(lecture|lec\b|slides?|lecture notes|handout|week ?\d+|wk ?\d+|l\d{1,2}\b|topic ?\d+)/)) return "lecture";
  if (/\.(pptx?|key)$/.test(f)) return "lecture";
  if (/\.pdf$/.test(f) && has(s, /week|lecture|topic/)) return "lecture";
  return "other";
}

/** Teaching week from a section or item name: "Week 3", "Wk3", "W3:", "Teaching week 10". */
export function parseWeek(...names: (string | undefined)[]): number | null {
  for (const raw of names) {
    if (!raw) continue;
    const m = raw.match(/(?<![a-z])(?:teaching\s+)?w(?:ee)?k\.?[\s_-]*(\d{1,2})(?!\d)/i) ?? raw.match(/(?<![A-Za-z0-9])W(\d{1,2})(?![0-9A-Za-z])/);
    if (m) return Number(m[1]);
  }
  return null;
}

/** Lecture number from a name: "Lecture 5", "Lec 5", "L05". */
export function parseLectureNo(...names: (string | undefined)[]): number | null {
  for (const raw of names) {
    if (!raw) continue;
    const m = raw.match(/(?<![a-z])(?:lecture|lect?)\.?[\s_-]*(\d{1,2})(?!\d)/i) ?? raw.match(/(?<![A-Za-z0-9])L(\d{1,2})(?![0-9A-Za-z])/);
    if (m) return Number(m[1]);
  }
  return null;
}

export const slug = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 48);

export function stripHtml(html = ""): string {
  return html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#39;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type LibFile = { id: number; module: string; week: number | null; category: Category; itemName: string; filename: string; sectionName: string };
export type LectureGroup = { id: string; module: string; week: number | null; title: string; resourceIds: number[]; relatedIds: number[] };

/**
 * Group lecture files into lectures. Key: explicit lecture number if present, else teaching week,
 * else the Moodle item. Worksheets and solutions in the same week (or with the same number) are related.
 */
export function groupLectures(files: LibFile[]): LectureGroup[] {
  const groups = new Map<string, LectureGroup>();
  for (const f of files.filter((x) => x.category === "lecture")) {
    const n = parseLectureNo(f.itemName, f.filename);
    const key = n !== null ? `lecture-${n}` : f.week !== null ? `week-${f.week}` : `item-${slug(f.itemName || f.filename)}`;
    const id = `${f.module}-${key}`;
    const g = groups.get(id) ?? {
      id, module: f.module, week: f.week,
      title: cleanTitle(f.itemName || f.filename, f.sectionName, n, f.week),
      resourceIds: [], relatedIds: [],
    };
    g.resourceIds.push(f.id);
    groups.set(id, g);
  }
  for (const f of files.filter((x) => x.category === "worksheet" || x.category === "solution")) {
    const n = parseLectureNo(f.itemName, f.filename);
    for (const g of groups.values()) {
      if (g.module !== f.module) continue;
      const sameNo = n !== null && g.id.endsWith(`-lecture-${n}`);
      const sameWeek = n === null && f.week !== null && g.week === f.week;
      if (sameNo || sameWeek) g.relatedIds.push(f.id);
    }
  }
  return [...groups.values()].sort((a, b) => a.module.localeCompare(b.module) || (a.week ?? 99) - (b.week ?? 99) || a.id.localeCompare(b.id));
}

function cleanTitle(name: string, section: string, n: number | null, week: number | null): string {
  const base = name.replace(/\.(pdf|pptx?|docx?)$/i, "").replace(/[_]+/g, " ").trim();
  const sec = stripHtml(section).trim();
  if (base.length > 8 && !/^(slides?|lecture( slides)?|handout)$/i.test(base)) return base;
  if (sec) return sec;
  return n !== null ? `Lecture ${n}` : week !== null ? `Week ${week}` : base || "Lecture";
}

/** Is a file one the library should show (documents and images)? */
export const LIBRARY_FILE = /\.(pdf|pptx?|docx?|xlsx?|csv|txt|md|png|jpe?g|gif|webp|svg|ipynb|r|py|m|zip)$/i;
