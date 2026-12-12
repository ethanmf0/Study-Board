"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { fmtTime } from "./format";

type Task = { id: number; title: string; why: string | null; module_code: string | null; activity: string | null; minutes: number; link: string | null; start_at: string | null; status: string; source: string };
type PlanResp = { day: string; tasks: Task[]; freeMinutes?: number; capacity?: number };

// Today's study plan: generated from timetable, deadlines, readings, mastery and weaknesses.
export default function Plan() {
  const [plan, setPlan] = useState<PlanResp | null>(null);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("");
  const [mins, setMins] = useState(30);
  const load = useCallback((regen = false) => api<PlanResp>(`/api/plan${regen ? "?regenerate=1" : ""}`).then(setPlan).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const set = async (id: number, status: string) => { await api("/api/plan", { method: "PATCH", json: { id, status } }); load(); };
  const add = async () => { if (!title.trim()) return; await api("/api/plan", { method: "POST", json: { title, minutes: mins } }); setTitle(""); load(); };
  if (err) return <section className="card"><p className="error">{err}</p></section>;
  if (!plan) return <section className="card"><p className="muted">Planning your day…</p></section>;
  const open = plan.tasks.filter((t) => t.status === "todo");
  const total = open.reduce((s, t) => s + t.minutes, 0);
  return (
    <section className="card">
      <div className="row"><h3>Study plan</h3><span className="muted small">{total} min planned{plan.freeMinutes !== undefined ? ` · ${Math.round(plan.freeMinutes / 60)}h free` : ""}</span></div>
      {plan.tasks.length === 0 && <p className="muted">Nothing needed today. A good day to get ahead or rest.</p>}
      {plan.tasks.map((t) => (
        <div key={t.id} className={`task ${t.status}`}>
          <div className="row">
            <span className="tasktime">{t.start_at ? fmtTime(t.start_at) : "—"}</span>
            <span className="grow"><strong>{t.link ? <a href={t.link}>{t.title}</a> : t.title}</strong>
              <span className="muted small"> · {t.minutes} min{t.module_code ? ` · ${t.module_code}` : ""}{t.source === "manual" ? " · added by you" : ""}</span></span>
          </div>
          {t.why && <p className="muted small">Why: {t.why}</p>}
          {t.activity && <p className="small">{t.activity}</p>}
          <div className="actions">
            {t.status === "todo" ? <>
              <button className="chip" onClick={() => set(t.id, "done")}>✓ Done</button>
              <button className="chip" onClick={() => set(t.id, "postponed")}>→ Tomorrow</button>
              <button className="chip" onClick={() => set(t.id, "dropped")}>✕ Drop</button>
            </> : <button className="chip" onClick={() => set(t.id, "todo")}>Undo ({t.status})</button>}
          </div>
        </div>
      ))}
      <div className="row addrow">
        <input className="search" placeholder="Add your own task" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <select value={mins} onChange={(e) => setMins(Number(e.target.value))}>{[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}</select>
        <button className="rec" onClick={add}>Add</button>
      </div>
      <p className="small"><button className="ghost" onClick={() => load(true)}>↻ Re-plan</button> <span className="muted">keeps your own tasks and ticks</span></p>
    </section>
  );
}
