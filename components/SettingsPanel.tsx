"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

type Status = {
  env: { database: boolean; moodleToken: boolean; timetable: boolean; passcode: boolean; cronSecret: boolean;
    ai: { enabled: boolean; flag: boolean; hasKey: boolean; model: string; lecturesPerDay: number; readingsPerDay: number; monthlyBudgetUsd: number };
    email: { enabled: boolean; provider: string; configured: boolean; toSet: boolean; time: string } };
  counts?: Record<string, number>; site?: { sitename?: string; functions?: string[]; missingFunctions?: string[] } | null;
  lastTick?: { at: string } | null;
  runs?: { id: number; kind: string; trigger: string; started_at: string; status: string; errors: unknown[]; change_count: number }[];
  logs?: { at: string; level: string; scope: string; message: string }[];
  lectures?: { module_code: string; status: string; n: number }[];
  jobs?: { id: number; kind: string; status: string; item_ids: string[]; submitted_at: string; est_cost_usd: number | null }[];
  emails?: { at: string; kind: string; status: string; error: string | null }[];
  aiSpendThisMonth?: number;
};
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const yes = (b: boolean, t = "set", f = "not set") => <span className={`badge ${b ? "ok" : "est"}`}>{b ? t : f}</span>;

export default function SettingsPanel() {
  const [s, setS] = useState<Status | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [bg, setBg] = useState("");
  const [days, setDays] = useState<string[]>([]);
  const [hours, setHours] = useState({ start: "09:00", end: "21:00" });
  const load = useCallback(() => {
    api<Status>("/api/status").then(setS).catch((e) => setMsg(e.message));
    api<{ student_profile: { background: string }; study_days: string[] | null; study_hours: { start: string; end: string } }>("/api/settings")
      .then((r) => { setBg(r.student_profile.background); setDays(r.study_days ?? DAY_NAMES); setHours(r.study_hours); }).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true); setMsg(`${label}…`);
    try { const r = await fn(); setMsg(`${label}: done. ${summarise(r)}`); } catch (e) { setMsg(`${label}: ${(e as Error).message}`); }
    setBusy(false); load();
  };
  if (!s) return <section className="card"><p className="muted">{msg || "Loading status…"}</p></section>;
  const e = s.env;
  const lec = (st: string) => (s.lectures ?? []).filter((l) => l.status === st).reduce((a, l) => a + l.n, 0);
  return (
    <>
      <section className="card">
        <h3>Connections</h3>
        <p className="small">Database {yes(e.database, "connected", "missing")} · Moodle token {yes(e.moodleToken)} · Timetable feed {yes(e.timetable)} · Cron secret {yes(e.cronSecret)}</p>
        {s.site?.sitename && <p className="small">Moodle site: {s.site.sitename}</p>}
        {!!s.site?.missingFunctions?.length && <p className="small error">Your Moodle token can&apos;t call: {s.site.missingFunctions.join(", ")}. Those parts of the sync are skipped (nothing is invented in their place).</p>}
        {s.lastTick && <p className="small muted">Last automation run: {new Date(s.lastTick.at).toLocaleString("en-GB")}</p>}
        {s.counts && <div className="stat small">{Object.entries(s.counts).map(([k, v]) => <div key={k}><b>{v}</b>{k}</div>)}</div>}
        <div className="actions">
          <button disabled={busy || !e.moodleToken} onClick={() => act("Moodle sync", () => api("/api/sync", { method: "POST", json: { what: "moodle" } }))}>Sync Moodle now</button>
          <button disabled={busy || !e.timetable} onClick={() => act("Timetable sync", () => api("/api/sync", { method: "POST", json: { what: "timetable" } }))}>Sync timetable</button>
        </div>
        {msg && <p className="small">{msg}</p>}
      </section>

      <section className="card">
        <h3>Lecture notes (AI)</h3>
        <p className="small">Generation {yes(e.ai.enabled, "on", "off")} · API key {yes(e.ai.hasKey)} · model <code>{e.ai.model}</code> · {e.ai.lecturesPerDay} lectures + {e.ai.readingsPerDay} readings/day · budget ${e.ai.monthlyBudgetUsd}/month</p>
        <p className="small">This month: <strong>${(s.aiSpendThisMonth ?? 0).toFixed(2)}</strong> estimated. Lectures: {lec("done")} done · {lec("pending")} waiting · {lec("queued")} in progress · {lec("failed")} failed.</p>
        {!e.ai.enabled && <p className="small muted">Off until you set AI_GENERATION_ENABLED=true and ANTHROPIC_API_KEY in Vercel. See docs/SETUP.md for the cost estimate.</p>}
        <div className="actions">
          <button disabled={busy} onClick={() => act("Collect finished notes", () => api("/api/lectures", { method: "POST", json: { action: "collect" } }))}>Collect finished batches</button>
        </div>
        {(s.jobs ?? []).slice(0, 5).map((j) => <p key={j.id} className="small muted">Batch {j.id}: {j.kind} · {j.status} · {j.item_ids.length} items · {new Date(j.submitted_at).toLocaleDateString("en-GB")}{j.est_cost_usd != null && ` · ~$${Number(j.est_cost_usd).toFixed(2)}`}</p>)}
      </section>

      <section className="card">
        <h3>Daily email</h3>
        <p className="small">Sending {yes(e.email.enabled, "on", "off")} · provider {e.email.provider} {yes(e.email.configured, "configured", "not configured")} · recipient {yes(e.email.toSet)} · after {e.email.time}</p>
        <div className="actions">
          <a className="chip" href="/api/email" target="_blank" rel="noreferrer">Preview today&apos;s email</a>
          <button disabled={busy || !e.email.enabled} onClick={() => act("Test email", () => api("/api/email", { method: "POST" }))}>Send a test</button>
        </div>
        {(s.emails ?? []).map((m, i) => <p key={i} className="small muted">{new Date(m.at).toLocaleString("en-GB")} · {m.kind} · {m.status}{m.error && ` · ${m.error}`}</p>)}
      </section>

      <section className="card">
        <h3>About me (used to pitch the notes)</h3>
        <textarea className="paste" rows={6} value={bg} onChange={(ev) => setBg(ev.target.value)} />
        <p className="small muted">E.g. A-level subjects and grades, what you found hard. Only you and the note generator see this.</p>
        <h3>Study days and hours</h3>
        <div className="chips">{DAY_NAMES.map((d) => (
          <button key={d} className={days.includes(d) ? "chip on" : "chip"} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{d}</button>))}</div>
        <div className="row"><label className="small">From <input type="time" value={hours.start} onChange={(ev) => setHours({ ...hours, start: ev.target.value })} /></label>
          <label className="small">To <input type="time" value={hours.end} onChange={(ev) => setHours({ ...hours, end: ev.target.value })} /></label></div>
        <button className="rec" disabled={busy} onClick={() => act("Save", () => api("/api/settings", { method: "PATCH", json: { background: bg, study_days: days, study_hours: hours } }))}>Save</button>
      </section>

      <section className="card">
        <h3>Recent sync runs</h3>
        <table className="plain"><tbody>{(s.runs ?? []).map((r) => (
          <tr key={r.id}><td>{new Date(r.started_at).toLocaleString("en-GB")}</td><td>{r.kind} ({r.trigger})</td><td>{r.status}</td><td>{r.change_count} changes{r.errors?.length ? ` · ${r.errors.length} errors` : ""}</td></tr>))}</tbody></table>
        {!s.runs?.length && <p className="muted small">No syncs yet.</p>}
        {!!s.logs?.length && <details><summary>Warnings and errors</summary>{s.logs.map((l, i) => <p key={i} className="small"><span className="muted">{new Date(l.at).toLocaleString("en-GB")} {l.scope}</span> {l.message}</p>)}</details>}
      </section>
    </>
  );
}

function summarise(r: unknown): string {
  if (!r || typeof r !== "object") return "";
  const o = r as Record<string, unknown>;
  if (o.moodle && typeof o.moodle === "object") { const m = o.moodle as Record<string, unknown>; return `${m.status ?? ""} ${JSON.stringify(m.stats ?? {})}`.slice(0, 200); }
  return JSON.stringify(o).slice(0, 200);
}
