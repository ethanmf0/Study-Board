"use client";
import { useCallback, useEffect, useState } from "react";
import { api, LEVELS, LEVEL_LABEL, MODULE_NAMES } from "./api";

type T = { id: number; module_code: string; parent_id: number | null; lecture_id: string | null; week: number | null; kind: string; name: string;
  quantitative: boolean; status: string; theory_mastery: string; problem_mastery: string; last_reviewed: string | null; notes: string | null; attempts: number; weak: number; source: string };
type Sug = { topicId: number; name: string; module: string; field: string; current: string; suggested: string; evidence: string };
type Rec = { topicId: number; name: string; module: string; lectureId: string | null; status: string; reason: string };
type W = { id: number; module_code: string | null; kind: string; description: string; occurrences: number; last_seen: string; resolved_at: string | null; source: string; lecture_id: string | null };

const lvlClass = (l: string) => `lvl lvl-${l}`;

export default function Topics({ onOpenLecture }: { onOpenLecture: (id: string) => void }) {
  const [data, setData] = useState<{ topics: T[]; suggestions: Sug[]; recommendations: Rec[] } | null>(null);
  const [weak, setWeak] = useState<W[]>([]);
  const [mod, setMod] = useState("MATH0045");
  const [err, setErr] = useState("");
  const [newTopic, setNewTopic] = useState("");
  const [newWeak, setNewWeak] = useState("");
  const [showResolved, setShowResolved] = useState(false);
  const load = useCallback(() => {
    api<{ topics: T[]; suggestions: Sug[]; recommendations: Rec[] }>("/api/topics").then(setData).catch((e) => setErr(e.message));
    api<W[]>("/api/items/weaknesses").then(setWeak).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  const setLevel = async (id: number, field: string, level: string, source = "manual") => { await api("/api/topics", { method: "PATCH", json: { id, field, level, source } }); load(); };
  if (err) return <section className="card"><p className="error">{err}</p></section>;
  if (!data) return <section className="card"><p className="muted">Loading topics…</p></section>;
  const topics = data.topics.filter((t) => t.module_code === mod);
  const parents = topics.filter((t) => !t.parent_id);
  const counts = LEVELS.map((l) => topics.filter((t) => t.status === l).length);
  const weakShown = weak.filter((w) => (showResolved || !w.resolved_at) && (!mod || w.module_code === mod || !w.module_code));

  return (
    <>
      <section className="card">
        <div className="chips">
          {Object.keys(MODULE_NAMES).map((m) => <button key={m} className={m === mod ? "chip on" : "chip"} onClick={() => setMod(m)}>{m}</button>)}
        </div>
        <p className="small">{MODULE_NAMES[mod]} · {topics.length} topics/subtopics</p>
        <div className="masterybar">{LEVELS.map((l, i) => counts[i] ? <span key={l} className={lvlClass(l)} style={{ flex: counts[i] }} title={`${LEVEL_LABEL[l]}: ${counts[i]}`}>{counts[i]}</span> : null)}</div>
        <p className="muted small">Mastery only changes when you set it. Quiz results produce suggestions below.</p>
      </section>

      {data.suggestions.filter((s) => s.module === mod).length > 0 && (
        <section className="card">
          <h3>Suggested changes (from your quiz results)</h3>
          {data.suggestions.filter((s) => s.module === mod).map((s) => (
            <div key={s.topicId} className="row small">
              <span><strong>{s.name}</strong>: {LEVEL_LABEL[s.current]} → <strong>{LEVEL_LABEL[s.suggested]}</strong><br /><span className="muted">{s.evidence}</span></span>
              <button className="chip" onClick={() => setLevel(s.topicId, s.field, s.suggested, "suggestion")}>Accept</button>
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <h3>Revise next</h3>
        {data.recommendations.filter((r) => r.module === mod).slice(0, 5).map((r) => (
          <p key={r.topicId} className="small"><strong>{r.name}</strong> — <span className="muted">{r.reason}</span>
            {r.lectureId && <> · <button className="linkbtn" onClick={() => onOpenLecture(r.lectureId!)}>revise</button></>}</p>
        ))}
        {!data.recommendations.some((r) => r.module === mod) && <p className="muted small">Nothing flagged for this module yet.</p>}
      </section>

      {parents.map((p) => (
        <section key={p.id} className="card">
          <TopicRow t={p} setLevel={setLevel} onOpenLecture={onOpenLecture} top />
          {topics.filter((c) => c.parent_id === p.id).map((c) => <TopicRow key={c.id} t={c} setLevel={setLevel} onOpenLecture={onOpenLecture} />)}
          <AddSub parent={p} reload={load} />
        </section>
      ))}
      {!parents.length && <section className="card"><p className="muted">Topics are created automatically when lecture notes are generated (each note lists its topics and subtopics). You can also add them yourself.</p></section>}
      <section className="card row addrow">
        <input className="search" placeholder={`Add a topic to ${mod}`} value={newTopic} onChange={(e) => setNewTopic(e.target.value)} />
        <button className="rec" onClick={async () => { if (newTopic.trim()) { await api("/api/topics", { method: "POST", json: { module_code: mod, name: newTopic } }); setNewTopic(""); load(); } }}>Add</button>
      </section>

      <section className="card">
        <div className="row"><h3>Weakness bank</h3><label className="small"><input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> show resolved</label></div>
        {weakShown.map((w) => (
          <div key={w.id} className={`weak ${w.resolved_at ? "done" : ""}`}>
            <span className="small"><span className="badge">{w.kind}</span> {w.occurrences > 1 && <strong>×{w.occurrences} </strong>}{w.description}
              <span className="muted"> · {w.module_code ?? "general"} · {w.source}</span></span>
            {w.lecture_id && <button className="linkbtn small" onClick={() => onOpenLecture(w.lecture_id!)}>lecture</button>}
            <button className="chip" onClick={async () => { await api("/api/items/weaknesses", { method: "PATCH", json: { id: w.id, resolved_at: w.resolved_at ? null : new Date().toISOString() } }); load(); }}>{w.resolved_at ? "Reopen" : "Resolved"}</button>
          </div>
        ))}
        {!weakShown.length && <p className="muted small">Nothing logged. Wrong quiz answers and things you add appear here.</p>}
        <div className="row addrow">
          <input className="search" placeholder="Something you keep getting wrong, or a question for office hours" value={newWeak} onChange={(e) => setNewWeak(e.target.value)} />
          <button className="rec" onClick={async () => { if (newWeak.trim()) { await api("/api/items/weaknesses", { method: "POST", json: { module_code: mod, description: newWeak, kind: newWeak.trim().endsWith("?") ? "question" : "weakness" } }); setNewWeak(""); load(); } }}>Log</button>
        </div>
      </section>
    </>
  );
}

function TopicRow({ t, setLevel, onOpenLecture, top }: { t: T; setLevel: (id: number, f: string, l: string) => void; onOpenLecture: (id: string) => void; top?: boolean }) {
  const sel = (field: string, value: string, label: string) => (
    <label className="lvlsel"><span className="muted small">{label}</span>
      <select className={lvlClass(value)} value={value} onChange={(e) => setLevel(t.id, field, e.target.value)}>
        {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
      </select></label>
  );
  return (
    <div className={top ? "topic top" : "topic"}>
      <div className="grow">
        {top ? <strong>{t.name}</strong> : <span>{t.name}</span>}
        <span className="muted small">{t.week ? ` · wk ${t.week}` : ""}{t.last_reviewed ? ` · reviewed ${new Date(t.last_reviewed).toLocaleDateString("en-GB")}` : ""}{t.weak ? ` · ${t.weak} weak` : ""}</span>
        {top && t.lecture_id && <> · <button className="linkbtn small" onClick={() => onOpenLecture(t.lecture_id!)}>notes</button></>}
      </div>
      <div className="lvls">
        {sel("status", t.status, "Overall")}
        {t.quantitative && sel("theory_mastery", t.theory_mastery, "Theory")}
        {t.quantitative && sel("problem_mastery", t.problem_mastery, "Problems")}
      </div>
    </div>
  );
}

function AddSub({ parent, reload }: { parent: T; reload: () => void }) {
  const [v, setV] = useState("");
  const [open, setOpen] = useState(false);
  if (!open) return <button className="linkbtn small" onClick={() => setOpen(true)}>+ subtopic</button>;
  return (
    <div className="row addrow">
      <input className="search" value={v} placeholder="Subtopic or learning objective" onChange={(e) => setV(e.target.value)} />
      <button className="chip" onClick={async () => { if (v.trim()) { await api("/api/topics", { method: "POST", json: { module_code: parent.module_code, parent_id: parent.id, name: v, lecture_id: parent.lecture_id, week: parent.week } }); setV(""); setOpen(false); reload(); } }}>Add</button>
    </div>
  );
}
