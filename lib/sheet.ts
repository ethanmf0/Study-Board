// Reads the student's "SubTopic Attainment" Google Sheet with a Google service account.
// Free: a service account needs no billing. The sheet stays private; it is shared with the
// service account's email as Viewer. Credentials live only in Vercel env vars:
//   GOOGLE_SERVICE_ACCOUNT_JSON  the whole JSON key file downloaded from Google Cloud
//   SUBTOPIC_SHEET_ID            the sheet's id (or its full URL)
import { createSign } from "node:crypto";
import { MODULE_CODES } from "./student-profile";

export type SubtopicRow = {
  module_code: string; main_topic: string; subtopic: string; description: string;
  level: number | null; status: string; last_reviewed: string; evidence: string; week: string; sort: number;
};

export function sheetId(): string | null {
  const raw = process.env.SUBTOPIC_SHEET_ID?.trim();
  if (!raw) return null;
  return raw.match(/\/d\/([a-zA-Z0-9_-]{20,})/)?.[1] ?? raw;
}

export function serviceAccount(): { client_email: string; private_key: string } | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (!j.client_email || !j.private_key) return null;
    return { client_email: j.client_email, private_key: String(j.private_key).replace(/\\n/g, "\n") };
  } catch { return null; }
}

export const sheetConfigured = () => !!sheetId() && !!serviceAccount();

/** Tab name to module code. Tolerates typos like "MATHS0045" by matching the digits and the first letters. */
export function moduleOfTab(tab: string): string | null {
  const t = tab.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const exact = MODULE_CODES.find((c) => t.includes(c));
  if (exact) return exact;
  return MODULE_CODES.find((c) => t.includes(c.slice(4)) && t.startsWith(c.slice(0, 3))) ?? null;
}

const col = (header: string[], ...names: string[]) =>
  header.findIndex((h) => names.some((n) => h.trim().toLowerCase().startsWith(n)));

/** Turn one tab's cell values into rows. Rows without a subtopic (section headers) are skipped. */
export function parseTab(module: string, values: string[][]): SubtopicRow[] {
  if (!values.length) return [];
  const header = values[0].map(String);
  const c = {
    main: col(header, "main topic", "topic"), sub: col(header, "subtopic", "sub-topic", "sub topic"),
    desc: col(header, "description", "learning"), level: col(header, "mastery level", "level"),
    status: col(header, "mastery status", "status"), reviewed: col(header, "last reviewed", "reviewed"),
    evidence: col(header, "evidence", "notes"), week: col(header, "teaching week", "week"),
  };
  if (c.sub < 0) return [];
  const cell = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");
  const out: SubtopicRow[] = [];
  const seen = new Map<string, number>();
  values.slice(1).forEach((r) => {
    let subtopic = cell(r, c.sub);
    if (!subtopic) return;
    const main = cell(r, c.main);
    const key = `${main}\u0000${subtopic}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > 1) subtopic = `${subtopic} (${n})`;
    const lv = parseInt(cell(r, c.level), 10);
    out.push({
      module_code: module, main_topic: main, subtopic, description: cell(r, c.desc),
      level: lv >= 1 && lv <= 5 ? lv : null, status: cell(r, c.status), last_reviewed: cell(r, c.reviewed),
      evidence: cell(r, c.evidence), week: cell(r, c.week), sort: out.length,
    });
  });
  return out;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** Read-only Google access token for the service account. scope: "spreadsheets" or "documents". */
export async function accessToken(scope: "spreadsheets" | "documents" = "spreadsheets"): Promise<string> {
  const sa = serviceAccount();
  if (!sa) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is missing or is not a valid JSON key file.");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: sa.client_email, scope: `https://www.googleapis.com/auth/${scope}.readonly`,
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }))}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(sig)}` }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error(`Google sign-in failed (${res.status}): ${j.error_description ?? j.error ?? "no token"}`);
  return j.access_token;
}

async function gget(path: string, token: string) {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, { headers: { authorization: `Bearer ${token}` } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = res.status === 403 || res.status === 404
      ? "Share the sheet with the service account's email as Viewer."
      : res.status === 400 && /has not been used|disabled/i.test(JSON.stringify(j)) ? "Enable the Google Sheets API in your Google Cloud project." : "";
    throw new Error(`Google Sheets ${res.status}: ${j.error?.message ?? "request failed"} ${why}`.trim());
  }
  return j;
}

/** Fetch every module tab. Tabs that do not name one of the four modules are ignored. */
export async function fetchSubtopicSheet(): Promise<{ tabs: { tab: string; module: string; rows: SubtopicRow[] }[]; ignored: string[] }> {
  const id = sheetId();
  if (!id) throw new Error("SUBTOPIC_SHEET_ID is not set.");
  const token = await accessToken();
  const meta = await gget(`${encodeURIComponent(id)}?fields=sheets.properties.title`, token);
  const titles: string[] = (meta.sheets ?? []).map((s: { properties: { title: string } }) => s.properties.title);
  const wanted = titles.map((t) => ({ tab: t, module: moduleOfTab(t) }));
  const use = wanted.filter((w): w is { tab: string; module: string } => !!w.module);
  if (!use.length) return { tabs: [], ignored: titles };
  const qs = use.map((w) => `ranges=${encodeURIComponent(`'${w.tab.replace(/'/g, "''")}'!A1:Z1000`)}`).join("&");
  const data = await gget(`${encodeURIComponent(id)}/values:batchGet?${qs}`, token);
  const tabs = use.map((w, i) => ({ ...w, rows: parseTab(w.module, data.valueRanges?.[i]?.values ?? []) }));
  return { tabs, ignored: wanted.filter((w) => !w.module).map((w) => w.tab) };
}
