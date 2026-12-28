// Turns a Google Doc (Docs API JSON) into headed sections, each with a link that opens the doc there.
type El = { paragraph?: { paragraphStyle?: { namedStyleType?: string; headingId?: string }; bullet?: unknown; elements?: { textRun?: { content?: string } }[] };
  table?: { tableRows?: { tableCells?: { content?: El[] }[] }[] } };
type Tab = { tabProperties?: { tabId?: string; title?: string }; documentTab?: { body?: { content?: El[] } }; childTabs?: Tab[] };
export type GDoc = { documentId?: string; title?: string; tabs?: Tab[]; body?: { content?: El[] } };
export type NoteSection = { title: string; url: string; body: string; week: number | null };

const MAX = 4000;

function textOf(els: El[]): string {
  return els.map((e) => {
    if (e.paragraph) return (e.paragraph.bullet ? "- " : "") + (e.paragraph.elements ?? []).map((x) => x.textRun?.content ?? "").join("");
    if (e.table) return (e.table.tableRows ?? []).map((r) => (r.tableCells ?? []).map((c) => textOf(c.content ?? []).trim().replace(/\n+/g, " ")).join(" | ")).join("\n") + "\n";
    return "";
  }).join("");
}

export const weekOf = (s: string) => { const m = s.match(/\bw(?:ee)?k\s*(\d{1,2})\b/i); return m ? Number(m[1]) : null; };

export function docSections(doc: GDoc, id: string): NoteSection[] {
  const base = `https://docs.google.com/document/d/${id}/edit`;
  const out: NoteSection[] = [];
  const walk = (content: El[], tabId: string | undefined, tabTitle: string) => {
    let heading = "", anchor = "", buf: El[] = [], week = weekOf(tabTitle);
    const flush = () => {
      const body = textOf(buf).replace(/\n{3,}/g, "\n\n").trim();
      buf = [];
      if (!body) return;
      const title = [tabTitle, heading].filter(Boolean).join(" › ") || doc.title || "Notes";
      const url = `${base}${tabId ? `?tab=${tabId}` : ""}${anchor ? `#heading=${anchor}` : ""}`;
      for (let i = 0; i < body.length; i += MAX) out.push({ title, url, body: body.slice(i, i + MAX), week });
    };
    for (const e of content) {
      const st = e.paragraph?.paragraphStyle;
      const text = e.paragraph ? textOf([e]).trim() : "";
      if (text && /^(HEADING_\d|TITLE)$/.test(st?.namedStyleType ?? "")) {
        flush(); heading = text; anchor = st?.headingId ?? ""; week = weekOf(text) ?? week;
      } else buf.push(e);
    }
    flush();
  };
  const tabs = (ts: Tab[]) => ts.forEach((t) => {
    walk(t.documentTab?.body?.content ?? [], t.tabProperties?.tabId, ts.length > 1 || t.childTabs?.length ? t.tabProperties?.title ?? "" : "");
    tabs(t.childTabs ?? []);
  });
  if (doc.tabs?.length) tabs(doc.tabs); else walk(doc.body?.content ?? [], undefined, "");
  return out;
}

export const docId = (s: string) => s.match(/\/d\/([\w-]{20,})/)?.[1] ?? (/^[\w-]{20,}$/.test(s.trim()) ? s.trim() : null);
