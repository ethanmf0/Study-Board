"use client";
import { useCallback, useEffect, useState } from "react";
import { api, MODULE_NAMES } from "./api";
import { fmtDay, fmtDayTime, daysUntil } from "./format";

type A = { id: number; source: string; module_code: string | null; title: string; kind: string; due_at: string | null; due_status: string;
  previous_due_at: string | null; weighting: number | null; weighting_source: string | null; format: string | null; topics: string | null; url: string | null;
  instructions: string | null; status: string; submission_status: string | null; mark: string | null; mark_source: string | null; feedback: string | null; notes: string | null };

const START_DAYS = 10;
const STATUS = ["not_started", "in_progress", "submitted", "graded"];

export default function Assessments() {
  const [list, setList] = useState<A[] | null>(null);
  const [err, setErr] = useState("");
  const [mod, setMod] = useState("");
  const [showPast, setShowPast] = useState(false);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => api<A[]>("/api/assessments").then(setList).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <section className="card"><p className="error">{err}</p></section>;
  if (!list) return <section className="card"><p className="muted">Loading…</p></section>;
  const shown = list.filter((a) => !mod || a.module_code === mod);
  const upcoming = shown.filter((a) => !a.due_at || daysUntil(a.due_at) >= 0);
  const past = shown.filter((a) => a.due_at && daysUntil(a.due_at) < 0).reverse();
  return (
    <>
      <section className="card">
        <div className="chips">
          <button className={!mod ? "chip on" : "chip"} onClick={() => setMod("")}>All</button>
          {Object.keys(MODULE_NAMES).map((m) => <button key={m} className={m === mod ? "chip on" : "chip"} onClick={() => setMod(m)}>{m}</button>)}
        </div>
        <p className="muted small">Labels: <span className="badge ok">Moodle</span> confirmed from Moodle · <span className="badge man">manual</span> entered by you · <span className="badge est">estimated</span> not confirmed. Weightings show only when known.</p>
        <button className="ghost" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "+ Add exam or assessment"}</button>
        {adding && <AddForm onDone={() => { setAdding(false); load(); }} />}
      </section>
      {upcoming.map((a) => <Item key={a.id} a={a} reload={load} />)}
      {!upcoming.length && <section className="card"><p className="muted">No upcoming assessments.</p></section>}
      <button className="ghost" onClick={() => setShowPast(!showPast)}>{showPast ? "Hide" : "Show"} past assessments ({past.length})</button>
      {showPast && past.map((a) => <Item key={a.id} a={a} reload={load} />)}
    </>
  );
}

function Item({ a, reload }: { a: A; reload: () => void }) {
  const [edit, setEdit] = useState(false);
  const d = a.due_at ? daysUntil(a.due_at) : null;
  const startBy = a.due_at ? new Date(new Date(a.due_at).getTime() - START_DAYS * 86400000).toISOString() : null;
  const urgent = d !== null && d >= 0 && d <= 3 ? "p-high" : d !== null && d >= 0 && d <= 10 ? "p-mid" : "";
  const patch = async (v: Record<string, unknown>) => { await api("/api/assessments", { method: "PATCH", json: { id: a.id, ...v } }); reload(); };
  return (
    <section className={`card ${urgent}`}>
      <div className="row">
        <strong>{a.title}</strong>
        {d !== null && <span className="pill" suppressHydrationWarning>{d >= 0 ? `${d}d` : `${-d}d ago`}</span>}
      </div>
      <p className="muted small">
        {a.module_code ?? "—"} · {a.kind}
        {a.due_at && <> · due {fmtDayTime(a.due_at)}</>}{" "}
        <span className={`badge ${a.due_status === "confirmed" ? "ok" : a.due_status === "manual" ? "man" : "est"}`}>{a.source === "moodle" && a.due_status === "confirmed" ? "Moodle" : a.due_status}</span>
        {a.weighting !== null && <> · <strong>{a.weighting}%</strong> <span className="muted">({a.weighting_source ?? "?"})</span></>}
      </p>
      {a.previous_due_at && <p className="banner warn small">Date changed on Moodle (was {fmtDayTime(a.previous_due_at)}).</p>}
      {d !== null && d >= 0 && startBy && <p className="small">Start by <strong>{fmtDay(startBy)}</strong> · book office hours by {fmtDay(new Date(new Date(a.due_at!).getTime() - 14 * 86400000).toISOString())}</p>}
      <div className="row small">
        <select value={a.status} onChange={(e) => patch({ status: e.target.value })}>{STATUS.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
        {a.submission_status && <span className="muted">Moodle: {a.submission_status}</span>}
        {a.url && <a href={a.url} target="_blank" rel="noreferrer">Moodle ↗</a>}
        <button className="chip" onClick={() => setEdit(!edit)}>{edit ? "Close" : "Edit"}</button>
      </div>
      {a.mark && <p>Mark: <strong>{a.mark}</strong> <span className={`badge ${a.mark_source === "moodle" ? "ok" : "est"}`}>{a.mark_source === "moodle" ? "official (Moodle)" : "your estimate"}</span></p>}
      {a.feedback && <details><summary>Feedback</summary><p className="pre">{a.feedback}</p></details>}
      {a.instructions && <details><summary>Instructions</summary><p className="pre">{a.instructions}</p></details>}
      {a.topics && <p className="small">Topics: {a.topics}</p>}
      {a.notes && <p className="small muted">Notes: {a.notes}</p>}
      {edit && <EditForm a={a} onSave={async (v) => { await patch(v); setEdit(false); }} onDelete={async () => { await api(`/api/assessments?id=${a.id}`, { method: "DELETE" }); reload(); }} />}
    </section>
  );
}

const toLocalInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

function EditForm({ a, onSave, onDelete }: { a: A; onSave: (v: Record<string, unknown>) => void; onDelete: () => void }) {
  const [v, setV] = useState({ due_at: toLocalInput(a.due_at), due_status: a.due_status, weighting: a.weighting?.toString() ?? "", format: a.format ?? "", topics: a.topics ?? "", notes: a.notes ?? "", mark: a.mark_source === "moodle" ? "" : a.mark ?? "" });
  const f = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="form">
      <label>Due <input type="datetime-local" value={v.due_at} onChange={f("due_at")} /></label>
      <label>Date is <select value={v.due_status} onChange={f("due_status")}><option value="confirmed" disabled={a.source !== "moodle"}>confirmed (Moodle)</option><option value="manual">manual (you know it)</option><option value="estimated">estimated</option></select></label>
      <label>Weighting % <input inputMode="decimal" value={v.weighting} onChange={f("weighting")} placeholder="only if published" /></label>
      <label>Format <input value={v.format} onChange={f("format")} placeholder="e.g. 2,000-word essay" /></label>
      <label>Topics <input value={v.topics} onChange={f("topics")} /></label>
      {a.mark_source !== "moodle" && <label>Your estimated mark <input value={v.mark} onChange={f("mark")} placeholder="estimate, e.g. 65%" /></label>}
      <label>Notes <textarea value={v.notes} onChange={f("notes")} rows={2} /></label>
      <div className="row">
        <button className="rec" onClick={() => onSave({
          ...(v.due_at !== toLocalInput(a.due_at) ? { due_at: v.due_at ? new Date(v.due_at).toISOString() : null, due_status: v.due_status === "confirmed" ? "manual" : v.due_status } : { due_status: v.due_status }),
          weighting: v.weighting === "" ? null : Number(v.weighting), format: v.format || null, topics: v.topics || null, notes: v.notes || null,
          ...(a.mark_source !== "moodle" ? { mark: v.mark || null, mark_source: v.mark ? "estimate" : null } : {}),
        })}>Save</button>
        <button className="ghost" onClick={onDelete}>{a.source === "manual" ? "Delete" : "Reset to Moodle"}</button>
      </div>
    </div>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [v, setV] = useState({ title: "", module_code: "SOCS0030", kind: "exam", due_at: "", due_status: "manual", weighting: "" });
  const [err, setErr] = useState("");
  const f = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="form">
      <label>Title <input value={v.title} onChange={f("title")} /></label>
      <label>Module <select value={v.module_code} onChange={f("module_code")}>{Object.keys(MODULE_NAMES).map((m) => <option key={m}>{m}</option>)}</select></label>
      <label>Kind <select value={v.kind} onChange={f("kind")}>{["exam", "coursework", "test", "quiz", "presentation", "other"].map((k) => <option key={k}>{k}</option>)}</select></label>
      <label>Date <input type="datetime-local" value={v.due_at} onChange={f("due_at")} /></label>
      <label>Date is <select value={v.due_status} onChange={f("due_status")}><option value="manual">known (manual)</option><option value="estimated">estimated</option></select></label>
      <label>Weighting % <input value={v.weighting} onChange={f("weighting")} placeholder="leave blank if unknown" /></label>
      {err && <p className="error">{err}</p>}
      <button className="rec" onClick={async () => {
        try {
          await api("/api/assessments", { method: "POST", json: { ...v, due_at: v.due_at ? new Date(v.due_at).toISOString() : null, weighting: v.weighting ? Number(v.weighting) : null } });
          onDone();
        } catch (e) { setErr((e as Error).message); }
      }}>Add</button>
    </div>
  );
}
