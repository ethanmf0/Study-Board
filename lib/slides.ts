import { moodle, moodleBase } from "./moodle";
import { unzipSync, strFromU8 } from "fflate";

export const DOC = /\.(pdf|pptx?|docx?)$/i;

export type SlideFile = { module: string; filename: string; size: number; modified: string; fileurl: string };
export type SlideSection = { course: string; courseName: string; sectionIndex: number; section: string; files: SlideFile[] };

// Every lecture/seminar document in the student's current Moodle courses.
export async function listSlides(): Promise<SlideSection[]> {
  const site = await moodle.siteInfo();
  const now = Date.now();
  const courses = (await moodle.courses(site.userid)).filter(
    (c) => !c.hidden && (!c.enddate || c.enddate * 1000 > now - 30 * 86400000),
  );
  const all = await Promise.all(courses.map(async (c) => {
    let sections;
    try { sections = await moodle.contents(c.id); } catch { return []; }
    return sections.flatMap((s, i) => {
      const files = s.modules.flatMap((m) => (m.contents ?? [])
        .filter((f) => f.type === "file" && f.fileurl && DOC.test(f.filename))
        .map((f) => ({ module: m.name, filename: f.filename, size: f.filesize ?? 0,
          modified: new Date((f.timemodified ?? 0) * 1000).toISOString(), fileurl: f.fileurl! })));
      return files.length ? [{ course: c.shortname, courseName: c.fullname, sectionIndex: i, section: s.name, files }] : [];
    });
  }));
  return all.flat();
}

// Turn a Moodle file URL into an authenticated download URL (server side only).
export function authedFileUrl(u: string): URL | null {
  const token = process.env.MOODLE_TOKEN?.trim();
  let url: URL;
  try { url = new URL(u); } catch { return null; }
  if (!token || url.origin !== new URL(moodleBase()).origin || !/^\/(webservice\/)?pluginfile\.php\//.test(url.pathname)) return null;
  url.pathname = url.pathname.replace(/^\/pluginfile\.php\//, "/webservice/pluginfile.php/");
  url.searchParams.set("token", token);
  return url;
}

const MAX_READ = 80 * 1024 * 1024;

// Plain text of a PDF / PPTX / DOCX, one entry per page or slide.
export async function extractPages(fileurl: string, filename: string): Promise<string[]> {
  const url = authedFileUrl(fileurl);
  if (!url) throw new Error("Not a Moodle file link");
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Moodle returned ${res.status}`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_READ) throw new Error(`File is ${Math.round(len / 1048576)} MB, too big to read here. Open it from the board's Lectures tab instead.`);
  const buf = new Uint8Array(await res.arrayBuffer());
  const name = filename.toLowerCase();
  if (name.endsWith(".pdf")) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(buf);
    const { text } = await extractText(pdf, { mergePages: false });
    return (text as string[]).map((t) => t.replace(/[ \t]+/g, " ").trim());
  }
  if (name.endsWith(".pptx") || name.endsWith(".docx")) {
    const files = unzipSync(buf, { filter: (f) => /^ppt\/slides\/slide\d+\.xml$|^word\/document\.xml$/.test(f.name) });
    const keys = Object.keys(files).sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 0) - Number(b.match(/\d+/)?.[0] ?? 0));
    const tag = name.endsWith(".pptx") ? /<a:t>([^<]*)<\/a:t>/g : /<w:t[^>]*>([^<]*)<\/w:t>/g;
    return keys.map((k) => Array.from(strFromU8(files[k]).matchAll(tag), (m) => m[1]).join(" ").trim());
  }
  throw new Error("Only PDF, PPTX and DOCX can be read");
}
