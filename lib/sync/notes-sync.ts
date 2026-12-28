// The student's own notes: one Google Doc per module, shared with the service account as Viewer.
// Links are saved in Settings (settings key "note_docs"), so adding one needs no redeploy.
import { db, getSetting, setSetting } from "../db";
import { accessToken, serviceAccount } from "../sheet";
import { docId, docSections, type GDoc } from "../gdocs";
import { cleanText } from "./text-sync";
import { errMsg, log } from "../log";

export const noteDocs = () => getSetting<Record<string, string>>("note_docs", {});

async function fetchDoc(id: string, token: string): Promise<GDoc> {
  const res = await fetch(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(id)}?includeTabsContent=true`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  const j = await res.json().catch(() => ({}));
  if (res.ok) return j;
  const msg: string = j.error?.message ?? "";
  if (/has not been used|is disabled/i.test(msg)) throw new Error("The Google Docs API is not switched on in your Google Cloud project.");
  if (res.status === 403 || res.status === 404) throw new Error(`Google can't open this doc. Share it with ${serviceAccount()?.client_email} as Viewer.`);
  throw new Error(`Google Docs ${res.status}: ${msg || "request failed"}`);
}

export async function syncNotes() {
  const sql = db();
  const docs = await noteDocs();
  const out: Record<string, { sections?: number; error?: string }> = {};
  let token = "";
  for (const [module, link] of Object.entries(docs)) {
    try {
      const id = docId(link);
      if (!id) throw new Error("That is not a Google Doc link.");
      token ||= await accessToken("documents");
      const rows = docSections(await fetchDoc(id, token), id)
        .map((s, i) => ({ module_code: module, source: "notes", title: cleanText(s.title), url: s.url, page: i + 1, week: s.week, body: cleanText(s.body) })).filter((r) => r.body);
      if (!rows.length) throw new Error("The doc opened but has no text.");
      await sql.begin(async (tx) => {
        await tx`delete from study_pages where module_code = ${module} and source = 'notes'`;
        for (let i = 0; i < rows.length; i += 200) await tx`insert into study_pages ${tx(rows.slice(i, i + 200))}`;
      });
      out[module] = { sections: rows.length };
    } catch (e) {
      out[module] = { error: errMsg(e) };
      await log("warn", "notes", `${module}: ${errMsg(e)}`);
    }
  }
  await setSetting("last_notes_sync", { at: new Date().toISOString(), modules: out });
  return out;
}
