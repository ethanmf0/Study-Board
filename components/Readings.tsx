"use client";
import { useCallback, useEffect, useState } from "react";
import { api, MODULE_NAMES } from "./api";
import Markdown from "./Markdown";

type R = { id: number; source: string; module_code: string | null; week: number | null; section_name: string; title: string; author: string | null; url: string | null;
  topic: string | null; kind: string; status: string; due_at: string | null; instructions: string; has_summary: boolean; summary_source: string | null; filename: string | null; fileurl: string | null };
const STATUSES = ["to_read", "reading", "done", "skipped"];

export default function Readings() {
  const [list, setList] = useState<R[] | null>(null);
  const [err, setErr] = useState("");
  const [mod, setMod] = useState("");
  const [st, setSt] = useState("open");
  const [summary, setSummary] = useState<{ id: number; md: string; source: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => api<R[]>("/api/readings").then(setList).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <section className="card"><p className="error">{err}</p></section>;
  if (!list) return <section className="card"><p className="muted">Loading readings…</p></section>;
  const shown = list.filter((r) => (!mod || r.module_code === mod) && (st === "all" || (st === "open" ? ["to_read", "reading"].includes(r.status) : r.status === st)));
  const groups = Array.from(new Set(shown.map((r) => `${r.module_code ?? "—"}|${r.week ?? ""}|${r.section_name}`)));
  const setStatus = async (id: number, status: string) => { await api("/api/readings", { method: "PATCH", json: { id, status } }); load(); };
  const openSummary = async (id: number) => { const r = await api<{ summary_md: string; summary_source: string }>(`/api/readings?id=${id}`); setSummary({ id, md: r.summary_md, source: r.summary_source }); };
  return (
    <>
      <section className="card">
        <div className="chips">
          <button className={!mod ? "chip on" : "chip"} onClick={() => setMod("")}>All</button>
          {Object.keys(MODULE_NAMES).map((m) => <button key={m} className={m === mod ? "chip on" : "chip"} onClick={() => setMod(m)}>{m}</button>)}
        </div>
        <div className="chips">{["open", "done", "skipped", "all"].map((s) => <button key={s} className={s === st ? "chip on" : "chip"} onClick={() => setSt(s)}>{s === "open" ? "To read" : s}</button>)}</div>
        <p className="muted small">{list.filter((r) => r.status === "done").length} of {list.length} done. Readings come from Moodle sections and reading-list links; add any others yourself.</p>
        <button className="ghost" onClick={() => setAdding(!adding)}>{adding ? "Cancel" : "+ Add a reading"}</button>
        {adding && <AddReading onDone={() => { setAdding(false); load(); }} />}
      </section>
      {summary && (
        <section className="card">
          <div className="row"><h3>Summary</h3><button className="ghost" onClick={() => setSummary(null)}>Close</button></div>
          <p className="badge est">{summary.source === "manual" ? "Written by you" : "AI-generated summary — the author's claims vs interpretation are labelled; check the original"}</p>
          <Markdown text={summary.md} />
        </section>
      )}
      {groups.map((g) => {
        const [m, w, sec] = g.split("|");
        return (
          <section key={g} className="card">
            <p className="muted small">{m}{w ? ` · week ${w}` : ""}</p>
            <h3>{sec || "Readings"}</h3>
            {shown.filter((r) => `${r.module_code ?? "—"}|${r.week ?? ""}|${r.section_name}` === g).map((r) => (
              <div key={r.id} className={`reading ${r.status}`}>
                <div className="row">
                  <span className="grow"><strong>{r.title}</strong>{r.author && <span className="muted"> — {r.author}</span>}
                    {r.kind !== "reading" && <span className="badge">{r.kind}</span>}{r.source === "manual" && <span className="badge man">added</span>}</span>
                  <select value={r.status} onChange={(e) => setStatus(r.id, e.target.value)}>{STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
                </div>
                {r.instructions && <p className="small pre">{r.instructions.slice(0, 400)}</p>}
                <p className="small">
                  {r.fileurl && <a href={`/api/file?u=${encodeURIComponent(r.fileurl)}&view=1`} target="_blank" rel="noreferrer">Open file ↗</a>}
                  {r.url && <> {r.fileurl ? "· " : ""}<a href={r.url} target="_blank" rel="noreferrer">Open link ↗</a></>}
                  {r.has_summary ? <> · <button className="linkbtn" onClick={() => openSummary(r.id)}>Summary</button></> : <span className="muted"> · summary not generated yet</span>}
                  {r.due_at && <span className="muted"> · due {new Date(r.due_at).toLocaleDateString("en-GB")}</span>}
                </p>
              </div>
            ))}
          </section>
        );
      })}
      {!shown.length && <section className="card"><p className="muted">No readings here.</p></section>}
    </>
  );
}

function AddReading({ onDone }: { onDone: () => void }) {
  const [v, setV] = useState({ title: "", author: "", url: "", module_code: "SOCS0024", week: "", topic: "" });
  const f = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="form">
      <label>Title <input value={v.title} onChange={f("title")} /></label>
      <label>Author <input value={v.author} onChange={f("author")} /></label>
      <label>Link <input value={v.url} onChange={f("url")} /></label>
      <label>Module <select value={v.module_code} onChange={f("module_code")}>{Object.keys(MODULE_NAMES).map((m) => <option key={m}>{m}</option>)}</select></label>
      <label>Week <input value={v.week} onChange={f("week")} inputMode="numeric" /></label>
      <label>Topic <input value={v.topic} onChange={f("topic")} /></label>
      <button className="rec" onClick={async () => { if (!v.title) return; await api("/api/readings", { method: "POST", json: { ...v, week: v.week ? Number(v.week) : null } }); onDone(); }}>Add</button>
    </div>
  );
}
