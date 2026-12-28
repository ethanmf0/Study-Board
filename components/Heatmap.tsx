"use client";
// One tile grid per module: a row per main topic, a tile per subtopic, brighter = better understood.
// Levels are the student's own ratings from the Google Sheet (1-5). Hover or tap a tile for details.
import { useEffect, useMemo, useState } from "react";
import { api, MODULE_NAMES } from "./api";

export type Subtopic = {
  id: number; module: string; main_topic: string; subtopic: string; description: string;
  level: number | null; status: string; last_reviewed: string; evidence: string; week: string;
};

const ORDER = ["SOCS0030", "MATH0045", "POLS0007", "SOCS0024"];
const modColor = (m: string) => `var(--m-${m.toLowerCase()})`;
export const lvColor = (l: number | null) => `var(--hm-${l ?? 0})`;

function shortLabel(main: string, week: string) {
  const w = main.match(/^weeks?\s*(\d+(?:\s*[–-]\s*\d+)?)/i) ?? week.match(/^weeks?\s*(\d+(?:\s*[–-]\s*\d+)?)/i);
  if (w) return `Wk ${w[1].replace(/\s/g, "")}`;
  return main.split(/[\s:]/)[0].slice(0, 10) || "Other";
}

/** Labels for 1-5 come from the sheet's own "Mastery Status" words; a level never seen is shown as "Level N". */
function levelNames(rows: Subtopic[]) {
  const names: Record<number, string> = {};
  for (let l = 1; l <= 5; l++) {
    const counts = new Map<string, number>();
    rows.filter((r) => r.level === l && r.status).forEach((r) => counts.set(r.status, (counts.get(r.status) ?? 0) + 1));
    names[l] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? `Level ${l}`;
  }
  return names;
}

export default function Heatmaps({ compact = false, onStudy }: { compact?: boolean; onStudy?: (id: number) => void }) {
  const [rows, setRows] = useState<Subtopic[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ subtopics: Subtopic[] }>("/api/subtopics").then((r) => setRows(r.subtopics)).catch((e) => setErr(e.message)); }, []);
  const names = useMemo(() => levelNames(rows ?? []), [rows]);
  if (err) return <section className="card"><p className="error">{err}</p></section>;
  if (!rows) return <section className="card"><p className="muted">Loading topic map…</p></section>;
  if (!rows.length) return (
    <section className="card">
      <h3>Understanding by subtopic</h3>
      <p className="muted small">Your topic sheet hasn&apos;t been synced yet. Set it up in Settings → Topic sheet, then press Sync sheet now.</p>
    </section>
  );
  const mods = ORDER.filter((m) => rows.some((r) => r.module === m));
  return (
    <>
      <div className="hm-legend card">
        <span className="small muted">Understanding (your rating)</span>
        {[1, 2, 3, 4, 5].map((l) => <span key={l} className="small"><i className="sw" style={{ background: lvColor(l) }} />{l} {names[l]}</span>)}
        <span className="small"><i className="sw none" />not rated</span>
      </div>
      <div className={compact ? "grid2" : ""}>
        {mods.map((m) => <ModuleMap key={m} module={m} rows={rows.filter((r) => r.module === m)} names={names} onStudy={onStudy} />)}
      </div>
    </>
  );
}

function ModuleMap({ module, rows, names, onStudy }: { module: string; rows: Subtopic[]; names: Record<number, string>; onStudy?: (id: number) => void }) {
  const [active, setActive] = useState<Subtopic | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const groups = useMemo(() => {
    const g: { main: string; label: string; items: Subtopic[] }[] = [];
    for (const r of rows) {
      const last = g[g.length - 1];
      if (last && last.main === r.main_topic) last.items.push(r);
      else g.push({ main: r.main_topic, label: shortLabel(r.main_topic, r.week), items: [r] });
    }
    return g;
  }, [rows]);
  const rated = rows.filter((r) => r.level != null);
  const avg = rated.length ? rated.reduce((a, r) => a + (r.level ?? 0), 0) / rated.length : null;
  const solid = rows.filter((r) => (r.level ?? 0) >= 3).length;
  const shown = active ?? rows.find((r) => r.id === pinned) ?? null;

  return (
    <section className="card hm" onMouseLeave={() => setActive(null)}>
      <div className="row">
        <h3><span className="mdot" style={{ background: modColor(module) }} />{module} <span className="muted modname">· {MODULE_NAMES[module] ?? ""}</span></h3>
        <span className="small muted">{rows.length} subtopics{avg != null ? ` · avg ${avg.toFixed(1)}` : ""} · {solid} at 3+</span>
      </div>
      <div className="hm-grid">
        {groups.map((g, i) => (
          <div className="hm-row" key={`${g.main}-${i}`}>
            <span className="hm-lbl" title={g.main}>{g.label}</span>
            <div className="hm-tiles">
              {g.items.map((r) => (
                <button key={r.id} type="button" className={`hm-tile${pinned === r.id ? " on" : ""}${r.level == null ? " none" : ""}`}
                  style={{ background: lvColor(r.level) }}
                  aria-label={`${r.subtopic}: ${r.level ? `level ${r.level} ${names[r.level]}` : "not rated"}`}
                  onMouseEnter={() => setActive(r)} onFocus={() => setActive(r)} onBlur={() => setActive(null)}
                  onClick={() => setPinned(pinned === r.id ? null : r.id)} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="hm-detail">
        {shown ? (
          <>
            <p><b>{shown.subtopic}</b> <span className="badge" style={{ background: lvColor(shown.level), color: (shown.level ?? 0) >= 4 ? "#160b2e" : "var(--ink)" }}>
              {shown.level ? `${shown.level} · ${shown.status || names[shown.level]}` : "not rated"}</span></p>
            <p className="small muted">{shown.main_topic}{shown.last_reviewed ? ` · last reviewed ${shown.last_reviewed}` : ""}</p>
            {shown.description && <p className="small">{shown.description}</p>}
            {shown.evidence && <p className="small muted">Evidence: {shown.evidence}</p>}
            {onStudy && pinned === shown.id && <button className="chip" onClick={() => onStudy(shown.id)}>Study this</button>}
          </>
        ) : <p className="small muted">Hover over a tile to see the subtopic. Tap one to study it.</p>}
      </div>
    </section>
  );
}
