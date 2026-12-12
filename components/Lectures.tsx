"use client";
import { useEffect, useState } from "react";
import { MODULE_NAMES } from "./api";

type F = { id?: number; module: string; filename: string; size: number; modified: string; download: string | null; external?: string | null;
  category?: string; isNew?: boolean; lectureId?: string | null; lectureStatus?: string | null };
type Sec = { course: string; courseName: string; sectionIndex: number; section: string; week?: number | null; files: F[] };

const short = (c: string) => c.replace(/_\d\d-\d\d$/, "");
const mb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(0)} MB` : n ? `${Math.max(1, Math.round(n / 1024))} KB` : "");
const CATS = ["lecture", "worksheet", "solution", "reading", "admin", "other"];

// Lecture library: every Moodle file per module and week; open, preview, download; links to generated notes.
export default function Lectures({ onOpenNote }: { onOpenNote?: (id: string) => void }) {
  const [secs, setSecs] = useState<Sec[] | null>(null);
  const [notes, setNotes] = useState<Set<string>>(new Set());
  const [err, setErr] = useState("");
  const [mod, setMod] = useState("");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [dl, setDl] = useState("");
  const [preview, setPreview] = useState<F | null>(null);
  useEffect(() => {
    fetch("/api/slides").then((r) => r.json()).then((d) => {
      if (d.error) setErr(d.error); else { setSecs(d.sections); setNotes(new Set(d.notes ?? [])); }
    }).catch(() => setErr("Couldn't load files."));
  }, []);
  if (err) return <section className="card"><p className="error">{err}</p></section>;
  if (!secs) return <section className="card"><p className="muted">Loading your Moodle files…</p></section>;
  const modules = Array.from(new Set(secs.map((s) => s.course)));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = secs
    .filter((s) => !mod || s.course === mod)
    .map((s) => ({ ...s, files: s.files.filter((f) => (!cat || f.category === cat) && words.every((w) => `${f.filename} ${f.module} ${s.section} ${f.category ?? ""}`.toLowerCase().includes(w))) }))
    .filter((s) => s.files.length);
  const all = shown.flatMap((s) => s.files).filter((f) => f.download);
  const BIG = 100 * 1048576;
  const toSave = all.filter((f) => f.size <= BIG);
  async function downloadAll() {
    for (let i = 0; i < toSave.length; i++) {
      setDl(`Saving ${i + 1} of ${toSave.length}: ${toSave[i].filename}`);
      const a = document.createElement("a");
      a.href = `${toSave[i].download}&view=dl`; a.download = toSave[i].filename;
      document.body.appendChild(a); a.click(); a.remove();
      await new Promise((r) => setTimeout(r, 1500));
    }
    setDl(`Done: ${toSave.length} files sent to your Downloads folder.`);
  }
  return (
    <>
      <section className="card">
        <div className="chips">
          <button className={!mod ? "chip on" : "chip"} onClick={() => setMod("")}>All</button>
          {modules.map((m) => <button key={m} className={m === mod ? "chip on" : "chip"} onClick={() => setMod(m)} title={MODULE_NAMES[m]}>{short(m)}</button>)}
        </div>
        {secs.some((s) => s.files.some((f) => f.category)) && (
          <div className="chips">
            <button className={!cat ? "chip on" : "chip"} onClick={() => setCat("")}>Any type</button>
            {CATS.map((c) => <button key={c} className={c === cat ? "chip on" : "chip"} onClick={() => setCat(c)}>{c}</button>)}
          </div>
        )}
        <input className="search" placeholder="Search e.g. week 3, elasticity, worksheet" value={q} onChange={(e) => setQ(e.target.value)} />
        {mod && toSave.length > 0 && (
          <p className="small">
            <button className="chip" onClick={downloadAll} disabled={dl.startsWith("Saving")}>⬇ Download all {toSave.length} shown ({mb(toSave.reduce((n, f) => n + f.size, 0))})</button>
            {all.length > toSave.length && <span className="muted"> · {all.length - toSave.length} file(s) over 100 MB skipped</span>}
            {dl && <><br /><span className="muted">{dl}</span></>}
          </p>
        )}
      </section>
      {preview && preview.download && (
        <section className="card">
          <div className="row"><strong>{preview.filename}</strong><button className="ghost" onClick={() => setPreview(null)}>Close</button></div>
          <iframe className="preview" src={`${preview.download}&view=1`} title={preview.filename} />
        </section>
      )}
      {shown.map((s) => (
        <section key={s.course + s.sectionIndex} className="card">
          <p className="muted small">{short(s.course)}{s.week ? ` · week ${s.week}` : ""}</p>
          <h3>{s.section.trim() || "General"}</h3>
          {s.files.map((f, i) => (
            <div key={(f.download ?? f.external ?? "") + i} className="filerow">
              <span className="ext">{f.external && !f.download ? "LINK" : f.filename.split(".").pop()?.toUpperCase()}</span>
              <span>
                <a href={f.download ? `${f.download}&view=1` : f.external ?? "#"} target="_blank" rel="noreferrer"><strong>{f.filename.replace(/\.[^.]+$/, "")}</strong></a>
                {f.isNew && <span className="badge new">new</span>}
                <br /><span className="muted small">{[f.category, mb(f.size), f.modified.slice(0, 10)].filter(Boolean).join(" · ")}</span>
                {f.lectureId && notes.has(f.lectureId) && onOpenNote && <> · <button className="linkbtn small" onClick={() => onOpenNote(f.lectureId!)}>Notes & revision →</button></>}
                {f.lectureId && !notes.has(f.lectureId) && f.lectureStatus && <span className="muted small"> · notes {f.lectureStatus}</span>}
              </span>
              <span className="fileacts">
                {f.download && /\.pdf$/i.test(f.filename) && <button className="chip" onClick={() => setPreview(f)}>Preview</button>}
                {f.download && <a className="chip" href={`${f.download}&view=dl`}>⬇</a>}
              </span>
            </div>
          ))}
        </section>
      ))}
      {!shown.length && <section className="card"><p className="muted">No files match.</p></section>}
    </>
  );
}
