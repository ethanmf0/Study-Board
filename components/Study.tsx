"use client";
// Study: every subtopic of every module, each with an explanation, a test, the matching slides and your notes.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, ChevronRight, ExternalLink, FileText, NotebookPen, Search, X } from "lucide-react";
import type { StudyRow, Question, PageRef } from "@/lib/study";
import { api, MODULE_NAMES } from "./api";
import Markdown, { inline } from "./Markdown";
import { lvColor } from "./Heatmap";

const ORDER = ["SOCS0030", "MATH0045", "POLS0007", "SOCS0024"];
type Topic = StudyRow & { guide: string; questions: Question[]; slides: PageRef[]; notes: PageRef[] };
type View = { kind: "list" } | { kind: "topic"; id: number } | { kind: "test"; qs: Question[]; label: string; back: View };

const strip = (s: string) => inline(s);
export const fileHref = (r: { url: string; page: number; filename: string | null }) =>
  r.filename ? `/api/file?u=${encodeURIComponent(r.url)}&view=1${/\.pdf$/i.test(r.filename) ? `#page=${r.page}` : ""}` : r.url;

export default function Study({ initial, onTopic }: { initial: number | null; onTopic: (id: number | null) => void }) {
  const [rows, setRows] = useState<StudyRow[] | null>(null);
  const [err, setErr] = useState("");
  const [mod, setMod] = useState(ORDER[0]);
  const [view, setView] = useState<View>(initial ? { kind: "topic", id: initial } : { kind: "list" });
  const [reading, setReading] = useState<number | null>(null);
  const load = useCallback(() => api<{ subtopics: StudyRow[]; unread: number }>("/api/study").then((r) => { setRows(r.subtopics); setReading((x) => x ?? r.unread); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load, view]);
  // Opening Study reads any new Moodle files in the background, a few minutes' worth per request.
  useEffect(() => {
    if (!reading) return;
    let live = true;
    api<{ texts: { left: number; read: number } }>("/api/sync", { method: "POST", json: { what: "texts" } })
      .then((r) => { if (live) setReading(r.texts.read ? r.texts.left : 0); }).catch(() => { if (live) setReading(0); });
    return () => { live = false; };
  }, [reading]);
  useEffect(() => { if (initial) setView({ kind: "topic", id: initial }); }, [initial]);
  const go = (v: View) => { setView(v); if (v.kind !== "test") onTopic(v.kind === "topic" ? v.id : null); window.scrollTo(0, 0); };
  const test = async (module: string, topic: string | null, n: number, label: string) => {
    try { go({ kind: "test", qs: await api<Question[]>(`/api/study?test=${module}&n=${n}${topic ? `&topic=${encodeURIComponent(topic)}` : ""}`), label, back: { kind: "list" } }); }
    catch (e) { setErr((e as Error).message); }
  };
  if (err) return <section className="card"><p className="error">{err}</p><button className="ghost" onClick={() => { setErr(""); load(); }}>Try again</button></section>;
  if (!rows) return <section className="card"><p className="muted">Loading your subtopics…</p></section>;
  if (view.kind === "test") return <Test qs={view.qs} label={view.label} onExit={() => go(view.back)} />;
  if (view.kind === "topic") {
    const same = rows.filter((r) => r.module === rows.find((x) => x.id === view.id)?.module);
    const i = same.findIndex((r) => r.id === view.id);
    return <TopicPage key={view.id} id={view.id} prev={same[i - 1]} next={same[i + 1]} onOpen={(id) => go({ kind: "topic", id })}
      onBack={() => { if (same[i]) setMod(same[i].module); go({ kind: "list" }); }}
      onTest={(t) => go({ kind: "test", qs: t.questions, label: t.subtopic, back: { kind: "topic", id: t.id } })} />;
  }
  if (!rows.length) return <section className="card"><p className="muted">Your topic sheet hasn&apos;t been read yet. Open Settings → Topic sheet and press Sync sheet now.</p></section>;

  const mine = rows.filter((r) => r.module === mod);
  const groups: { main: string; items: StudyRow[] }[] = [];
  for (const r of mine) { const g = groups[groups.length - 1]; if (g?.main === r.main_topic) g.items.push(r); else groups.push({ main: r.main_topic, items: [r] }); }
  const sum = (k: "questions" | "tried" | "right", xs = mine) => xs.reduce((a, r) => a + r[k], 0);
  return (
    <>
      <div className="chips">
        {ORDER.filter((m) => rows.some((r) => r.module === m)).map((m) => (
          <button key={m} className={m === mod ? "chip on" : "chip"} onClick={() => setMod(m)}>{MODULE_NAMES[m]}</button>))}
      </div>
      <div className="study-split">
        <div>
          {groups.map((g, gi) => (
            <section key={g.main + gi} className="card study-group">
              <div className="row">
                <h3>{g.main}</h3>
                {sum("questions", g.items) > 0 && <button className="chip" onClick={() => test(mod, g.main, 10, g.main)}>Test this</button>}
              </div>
              {g.items.map((r) => (
                <button key={r.id} className="study-row" onClick={() => go({ kind: "topic", id: r.id })}>
                  <i className="sw" style={{ background: lvColor(r.level) }} title={r.level ? `Your rating: ${r.level} of 5` : "Not rated"} />
                  <span className="grow">{r.subtopic}</span>
                  <span className="muted small num">{r.questions ? (r.tried ? `${r.right}/${r.questions} right` : `${r.questions} questions`) : "no questions yet"}</span>
                  <ChevronRight size={16} className="muted" />
                </button>
              ))}
            </section>
          ))}
        </div>
        <div className="study-side">
          <section className="card">
            <h3>Test yourself</h3>
            <p className="small muted">Mixed questions from {MODULE_NAMES[mod]}. Ones you missed or haven&apos;t tried come first, then your weakest subtopics.</p>
            <div className="chips">
              {[10, 20, 40].map((n) => <button key={n} className={n === 10 ? "rec" : "chip"} disabled={!sum("questions")} onClick={() => test(mod, null, n, `${MODULE_NAMES[mod]} mixed test`)}>{n} questions</button>)}
            </div>
            <p className="small muted num">{sum("tried")} of {sum("questions")} answered · {sum("right")} right at last try</p>
          </section>
          {!!reading && <p className="small muted">Reading {reading} new course files so they show up beside each subtopic. Keep this tab open.</p>}
          <Finder module={mod} />
        </div>
      </div>
    </>
  );
}

function Finder({ module }: { module: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<(PageRef & { source: string })[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { setHits(null); }, [module]);
  const run = () => { if (!q.trim()) return; setErr(""); api<(PageRef & { source: string })[]>(`/api/study?search=${encodeURIComponent(q)}&module=${module}`).then(setHits).catch((e) => setErr(e.message)); };
  return (
    <section className="card">
      <h3>Search slides and notes</h3>
      <form className="study-search" onSubmit={(e) => { e.preventDefault(); run(); }}>
        <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Word or phrase" aria-label={`Search ${MODULE_NAMES[module]}`} />
        <button className="iconbtn" aria-label="Search"><Search size={16} /></button>
      </form>
      {err && <p className="error small">{err}</p>}
      {hits && !hits.length && <p className="small muted">Nothing found in this module.</p>}
      {hits?.map((h) => <Ref key={h.id} r={h} />)}
    </section>
  );
}

function Ref({ r, onPreview, active }: { r: PageRef; onPreview?: () => void; active?: boolean }) {
  const note = !r.filename;
  const pdf = /\.pdf$/i.test(r.filename ?? "");
  return (
    <div className={`study-ref${active ? " on" : ""}`}>
      <div className="row">
        <a href={fileHref(r)} target="_blank" rel="noreferrer">{note ? <NotebookPen size={14} /> : <FileText size={14} />}<span>{r.title}</span></a>
        <span className="muted small num">{note ? (r.week ? `week ${r.week}` : "") : `${/\.docx$/i.test(r.filename!) ? "document" : `p. ${r.page}`}`}</span>
      </div>
      <p className="small muted">{r.snippet}</p>
      {onPreview && pdf && <button className="linkbtn small" onClick={onPreview}>{active ? "Hide page" : "Show page"}</button>}
    </div>
  );
}

function TopicPage({ id, prev, next, onOpen, onBack, onTest }: { id: number; prev?: StudyRow; next?: StudyRow; onOpen: (id: number) => void; onBack: () => void; onTest: (t: Topic) => void }) {
  const [t, setT] = useState<Topic | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { api<Topic>(`/api/study?id=${id}`).then(setT).catch((e) => setErr(e.message)); }, [id]);
  const back = <button className="ghost study-back" onClick={onBack}><ArrowLeft size={15} /> All subtopics</button>;
  if (err) return <>{back}<section className="card"><p className="error">{err}</p></section></>;
  if (!t) return <>{back}<section className="card"><p className="muted">Loading…</p></section></>;
  return (
    <>
      {back}
      <div className="study-split">
        <div>
          <section className="card">
            <p className="small muted">{MODULE_NAMES[t.module]} · {t.main_topic}</p>
            <h2 className="study-title">{t.subtopic}</h2>
            <p className="small"><i className="sw" style={{ background: lvColor(t.level) }} /> {t.level ? `Your rating: ${t.level} of 5${t.status ? `, ${t.status}` : ""}` : "Not rated yet"}</p>
            {t.guide ? <Markdown text={t.guide} /> : <p className="muted">{t.description || "No explanation written yet."}</p>}
            {t.guide && <p className="small muted study-ai">Written by Claude for this subtopic, not by your lecturer. Trust the slides if anything differs.</p>}
          </section>
          {t.questions.length > 0 && (
            <section className="card">
              <div className="row"><h3>Practice questions</h3><button className="rec" onClick={() => onTest(t)}>Take as a test</button></div>
              {t.questions.map((q, i) => <QuestionCard key={q.id} q={q} n={i + 1} />)}
            </section>
          )}
          <div className="row">
            {prev ? <button className="ghost" onClick={() => onOpen(prev.id)}>‹ {prev.subtopic}</button> : <span />}
            {next && <button className="ghost" onClick={() => onOpen(next.id)}>{next.subtopic} ›</button>}
          </div>
        </div>
        <div className="study-side">
          <section className="card">
            <h3>Your notes</h3>
            {t.notes.map((r) => <Ref key={r.id} r={r} />)}
            {!t.notes.length && <p className="small muted">{t.module === "MATH0045" ? "No Google Doc linked for maths." : <>No matching notes. Link your Google Doc in <a href="/settings#notes">Settings</a>.</>}</p>}
          </section>
          <section className="card">
            <h3>In your slides</h3>
            {t.slides.map((r) => (
              <div key={r.id}>
                <Ref r={r} active={open === r.id} onPreview={() => setOpen(open === r.id ? null : r.id)} />
                {open === r.id && <iframe className="study-frame" src={fileHref(r)} title={`${r.title}, page ${r.page}`} />}
              </div>
            ))}
            {!t.slides.length && <p className="small muted">No matching slide text found yet. Files are read a batch at a time after each Moodle sync.</p>}
          </section>
          {t.evidence && !/^Baseline: no demonstrated/.test(t.evidence) && <section className="card"><h3>From your topic sheet</h3><p className="small">{t.evidence}</p></section>}
        </div>
      </div>
    </>
  );
}

const save = (q: Question, correct: boolean, answer: string, chosen?: string) =>
  api("/api/attempts", { method: "POST", json: { module: q.module, itemType: q.kind === "mcq" ? "quiz" : "question", itemRef: `bank:${q.id}`, correct, answer,
    question: `${q.subtopic}: ${q.question}`, chosen, correctAnswer: q.kind === "mcq" ? q.options[q.answer ?? 0] : undefined } });

function QuestionCard({ q, n, onDone }: { q: Question; n?: number; onDone?: (right: boolean) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [shown, setShown] = useState(false);
  const [marked, setMarked] = useState<boolean | null>(null);
  const [err, setErr] = useState("");
  const finish = (right: boolean, answer: string, chosen?: string) => {
    setMarked(right); onDone?.(right);
    save(q, right, answer, chosen).catch((e) => setErr(`Answer not saved: ${e.message}`));
  };
  return (
    <div className="q">
      <div className="row q-head"><p><b>{n ? `${n}. ` : ""}{strip(q.question)}</b></p>{q.last !== null && marked === null && <span className={`badge ${q.last ? "ok" : "est"}`}>{q.last ? "right last time" : "missed last time"}</span>}</div>
      {q.kind === "mcq" ? q.options.map((o, i) => (
        <button key={i} disabled={picked !== null} className={`opt${picked !== null && i === q.answer ? " right" : picked === i ? " wrong" : ""}`}
          onClick={() => { setPicked(i); finish(i === q.answer, o, o); }}>
          {strip(o)}{picked !== null && i === q.answer ? <Check size={16} className="opt-i" aria-label="right answer" /> : picked === i ? <X size={16} className="opt-i" aria-label="your answer, wrong" /> : null}
        </button>
      )) : !shown && (
        <>
          <textarea className="paste study-answer" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write your answer, or work it out on paper" aria-label="Your answer" />
          <button className="chip" onClick={() => setShown(true)}>Show model answer</button>
        </>
      )}
      {q.kind === "mcq" && picked !== null && <div className="study-why"><Markdown text={q.explanation} /></div>}
      {q.kind === "written" && shown && (
        <>
          {text && <p className="pre small muted">{text}</p>}
          <div className="study-why"><b className="small">Model answer</b><Markdown text={q.explanation} /></div>
          {marked === null ? <div className="chips"><span className="small muted">Did yours cover it?</span><button className="chip" onClick={() => finish(true, text)}>Yes</button><button className="chip" onClick={() => finish(false, text)}>Not fully</button></div>
            : <p className="small muted">{marked ? "Marked as covered." : "Marked to come back to."}</p>}
        </>
      )}
      {err && <p className="error small">{err}</p>}
    </div>
  );
}

function Test({ qs, label, onExit }: { qs: Question[]; label: string; onExit: () => void }) {
  const [i, setI] = useState(0);
  const [res, setRes] = useState<Record<number, boolean>>({});
  const [run, setRun] = useState(qs);
  const [round, setRound] = useState(0);
  const right = useMemo(() => Object.values(res).filter(Boolean).length, [res]);
  const exit = <button className="ghost study-back" onClick={onExit}><ArrowLeft size={15} /> End test</button>;
  if (!run.length) return <>{exit}<section className="card"><p className="muted">No questions here yet.</p></section></>;
  if (i >= run.length) {
    const missed = run.filter((q) => res[q.id] !== true);
    return (
      <>
        {exit}
        <section className="card narrow">
          <h3>{label}</h3>
          <p className="study-score num">{right} / {run.length}</p>
          {missed.length ? <><p className="small muted">Worth another look:</p><ul>{[...new Set(missed.map((q) => q.subtopic))].map((s) => <li key={s}>{s}</li>)}</ul></> : <p>Every question right.</p>}
          <div className="chips">
            {missed.length > 0 && <button className="rec" onClick={() => { setRun(missed); setRes({}); setI(0); setRound(round + 1); }}>Redo the {missed.length} missed</button>}
            <button className="chip" onClick={onExit}>Finish</button>
          </div>
        </section>
      </>
    );
  }
  const q = run[i];
  return (
    <>
      {exit}
      <section className="card narrow">
        <div className="row"><h3>{label}</h3><span className="small muted num">{i + 1} of {run.length}</span></div>
        <div className="study-bar"><span style={{ width: `${((i + (q.id in res ? 1 : 0)) / run.length) * 100}%` }} /></div>
        <p className="small muted">{q.subtopic}</p>
        <QuestionCard key={`${round}-${q.id}`} q={{ ...q, last: null }} onDone={(r) => setRes((x) => ({ ...x, [q.id]: r }))} />
        <div className="row study-next"><button className="linkbtn small" onClick={() => setI(i + 1)}>{q.id in res ? "" : "Skip"}</button>
          {q.id in res && <button className="rec" autoFocus onClick={() => setI(i + 1)}>{i + 1 < run.length ? "Next question" : "See result"}</button>}</div>
      </section>
    </>
  );
}
