"use client";
import { useEffect, useMemo, useState } from "react";
import type { RevisionWeek, RevisionIndexItem, FileRef } from "@/lib/revision";
import Markdown, { inline } from "./Markdown";
import VoiceNote from "./VoiceNote";
import { api, MODULE_NAMES } from "./api";

const DONE_KEY = "sb_revised";

function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\$[^$]+\$/g, " formula "));
  u.lang = "en-GB";
  speechSynthesis.speak(u);
}

async function record(db: boolean, body: Record<string, unknown>) {
  if (!db) return;
  try { await api("/api/attempts", { method: "POST", json: body }); } catch { /* offline: not fatal */ }
}

function Flashcards({ w, db }: { w: RevisionWeek; db: boolean }) {
  const cards = w.flashcards;
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  const [again, setAgain] = useState<number[]>([]);
  if (!cards.length) return null;
  const c = cards[i];
  const rate = (conf: number) => {
    record(db, { lectureId: w.id, itemType: "flashcard", itemRef: `card:${i}`, confidence: conf, correct: conf > 1 });
    if (conf === 1) setAgain((a) => [...a, i]);
    setFlip(false);
    setI((x) => (x + 1 < cards.length ? x + 1 : x));
  };
  return (
    <section className="card">
      <div className="row"><h3>Flashcards</h3><span className="muted small">{i + 1} / {cards.length}{again.length ? ` · ${again.length} to repeat` : ""}</span></div>
      <button className="flash" onClick={() => setFlip(!flip)}>
        {flip ? <span>{inline(c.definition)}</span> : <strong>{inline(c.term)}</strong>}
        <span className="muted small">{flip ? "How well did you know it?" : "Recall the answer, then tap"}</span>
      </button>
      {flip ? (
        <div className="row">
          <button className="chip" onClick={() => rate(1)}>✗ Didn&apos;t know</button>
          <button className="chip" onClick={() => rate(2)}>~ Partly</button>
          <button className="chip" onClick={() => rate(3)}>✓ Knew it</button>
        </div>
      ) : (
        <div className="row">
          <button className="ghost" disabled={i === 0} onClick={() => { setI(i - 1); setFlip(false); }}>‹ Back</button>
          {again.length > 0 && i === cards.length - 1 && <button className="ghost" onClick={() => { setI(again[0]); setAgain(again.slice(1)); }}>Repeat missed</button>}
          <button className="ghost" disabled={i === cards.length - 1} onClick={() => { setI(i + 1); setFlip(false); }}>Next ›</button>
        </div>
      )}
    </section>
  );
}

function QuizItem({ w, qi, db, onAnswered }: { w: RevisionWeek; qi: number; db: boolean; onAnswered?: (right: boolean) => void }) {
  const q = w.quiz[qi];
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [w.id, qi]);
  return (
    <div className="q">
      <p><strong>{inline(q.question)}</strong></p>
      {q.options.map((o, j) => {
        const show = picked !== null;
        const cls = show && j === q.answer ? "opt right" : picked === j ? "opt wrong" : "opt";
        return <button key={j} className={cls} disabled={show} onClick={() => {
          setPicked(j);
          record(db, { lectureId: w.id, itemType: "quiz", itemRef: `quiz:${qi}`, correct: j === q.answer, question: q.question, chosen: o, correctAnswer: q.options[q.answer] });
          onAnswered?.(j === q.answer);
        }}>{inline(o)}</button>;
      })}
      {picked !== null && <div className="muted small">{picked === q.answer ? "✓ Correct. " : "✗ Not quite. "}{inline(q.why)}</div>}
    </div>
  );
}

function Quiz({ w, db }: { w: RevisionWeek; db: boolean }) {
  const [score, setScore] = useState({ right: 0, done: 0 });
  if (!w.quiz.length) return null;
  return (
    <section className="card">
      <div className="row"><h3>Quiz</h3>{score.done > 0 && <span className="pill">{score.right} / {score.done}</span>}</div>
      {w.quiz.map((_, i) => <QuizItem key={w.id + i} w={w} qi={i} db={db} onAnswered={(r) => setScore((s) => ({ right: s.right + (r ? 1 : 0), done: s.done + 1 }))} />)}
    </section>
  );
}

type Feedback = { mode: "ai" | "self"; verdict?: string; feedback?: string; next_step?: string; misconception?: string; modelAnswer?: string; official?: boolean };

function QuestionItem({ w, qi, db }: { w: RevisionWeek; qi: number; db: boolean }) {
  const q = w.seminarQuestions[qi];
  const [answer, setAnswer] = useState("");
  const [fb, setFb] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [marked, setMarked] = useState("");
  useEffect(() => { setAnswer(""); setFb(null); setErr(""); setMarked(""); }, [w.id, qi]);
  const submit = async () => {
    setBusy(true); setErr("");
    try { setFb(await api<Feedback>("/api/feedback", { method: "POST", json: { lectureId: w.id, index: qi, answer } })); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const self = async (m: string) => { setMarked(m); await api("/api/feedback", { method: "POST", json: { lectureId: w.id, index: qi, answer, selfMark: m } }).catch(() => {}); };
  return (
    <div className="q">
      <p><strong>{inline(q.question)}</strong></p>
      {!fb && <>
        <textarea className="paste" rows={4} placeholder="Write your answer and working (LaTeX like $x^2$ is fine)…" value={answer} onChange={(e) => setAnswer(e.target.value)} />
        <div className="row"><button className="rec" disabled={busy || !answer.trim()} onClick={submit}>{busy ? "Marking…" : "Check my answer"}</button>
          <button className="linkbtn small" onClick={() => setFb({ mode: "self", modelAnswer: q.modelAnswer })}>I&apos;m stuck — show the answer</button></div>
      </>}
      {err && <p className="error">{err}</p>}
      {fb?.mode === "ai" && (
        <div className={`fb ${fb.verdict}`}>
          <p><strong>{fb.verdict === "correct" ? "✓ Correct" : fb.verdict === "partially_correct" ? "◐ Partly right" : "✗ Not yet"}</strong></p>
          <Markdown text={fb.feedback ?? ""} />
          {fb.next_step && <p className="small"><strong>Next:</strong> {inline(fb.next_step)}</p>}
          <p className="muted small">AI marker{fb.official ? ", compared with the official solution" : ", compared with the note's model answer"}.</p>
          <details><summary>Show the model answer</summary><Markdown text={q.modelAnswer.replace(/<br>/g, "\n\n")} /></details>
          <button className="ghost" onClick={() => setFb(null)}>Try again</button>
        </div>
      )}
      {fb?.mode === "self" && (
        <div className="fb">
          <p className="small muted">Compare your working step by step with the model answer:</p>
          <Markdown text={(fb.modelAnswer ?? q.modelAnswer).replace(/<br>/g, "\n\n")} />
          {answer.trim() && !marked && <div className="row"><span className="small">Mark yourself:</span>
            <button className="chip" onClick={() => self("correct")}>✓ Right</button>
            <button className="chip" onClick={() => self("partially_correct")}>◐ Partly</button>
            <button className="chip" onClick={() => self("incorrect")}>✗ Wrong</button></div>}
          {marked && <p className="muted small">Recorded: {marked.replace("_", " ")}.</p>}
        </div>
      )}
    </div>
  );
}

function Files({ title, files }: { title: string; files: FileRef[] }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      {files.map((f) => f.file
        ? <a key={f.name} className="filerow" href={`/api/file?u=${encodeURIComponent(f.file)}&view=1`} target="_blank" rel="noreferrer">
            <span className="ext">{f.name.split(".").pop()?.toUpperCase()}</span><span>{f.name}</span><span className="muted">↗</span></a>
        : <p key={f.name} className="muted small">{f.name}</p>)}
    </section>
  );
}

function Week({ w, onBack, done, toggle, db }: { w: RevisionWeek; onBack: () => void; done: boolean; toggle: () => void; db: boolean }) {
  const listenText = [w.title, ...w.summary, "Key ideas.", ...w.keyIdeas].join(". ");
  const [practice, setPractice] = useState(false);
  if (practice) return <Practice weeks={[w]} onExit={() => setPractice(false)} db={db} label={w.title} />;
  return (
    <>
      <button className="ghost" onClick={onBack}>‹ All lectures</button>
      <section className="card">
        <p className="muted small">{w.course} · {w.week}{w.lecturer ? ` · ${w.lecturer}` : ""}</p>
        <h2 className="dayhead">{w.title}</h2>
        {w.generated && <p className="badge est">{w.generated} — explanations are AI-written; check against the original files</p>}
        {w.summary.map((l, i) => <p key={i}>{inline(l)}</p>)}
        <div className="row" style={{ marginTop: 10 }}>
          <button className="rec" onClick={() => speak(listenText)}>▶ Listen</button>
          <button className="rec" onClick={() => setPractice(true)}>Practice one at a time</button>
          <label className="check" style={{ border: 0 }}>
            <input type="checkbox" checked={done} onChange={toggle} /><span>Revised</span><span />
          </label>
        </div>
      </section>
      {w.notes && (
        <section className="card">
          <details open><summary><strong>Full lecture notes</strong></summary><Markdown text={w.notes} /></details>
        </section>
      )}
      <section className="card">
        <h3>Key ideas</h3>
        <ul>{w.keyIdeas.map((k, i) => <li key={i}>{inline(k)}</li>)}</ul>
      </section>
      <Flashcards w={w} db={db} />
      {w.seminarQuestions.length > 0 && (
        <section className="card">
          <h3>Practice questions</h3>
          <p className="muted small">Answer first. You get feedback on your working, not just the answer.</p>
          {w.seminarQuestions.map((_, i) => <QuestionItem key={w.id + i} w={w} qi={i} db={db} />)}
        </section>
      )}
      <Quiz w={w} db={db} />
      <VoiceNote label="Explain it back (1 minute)" lectureId={w.id} module={w.course} db={db} />
      <Files title="Original slides" files={w.sourceFiles ?? w.sources.map((n) => ({ name: n }))} />
      {w.related && w.related.length > 0 && <Files title="Worksheets and solutions" files={w.related} />}
    </>
  );
}

type Item = { w: RevisionWeek; kind: "quiz" | "question"; i: number };

// One-question-at-a-time practice across one lecture, a module, or weak topics.
function Practice({ weeks, onExit, db, label }: { weeks: RevisionWeek[]; onExit: () => void; db: boolean; label: string }) {
  const items = useMemo<Item[]>(() => {
    const all: Item[] = weeks.flatMap((w) => [...w.quiz.map((_, i) => ({ w, kind: "quiz" as const, i })), ...w.seminarQuestions.map((_, i) => ({ w, kind: "question" as const, i }))]);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    // Easier items (quiz) first, then written questions: difficulty rises through the session.
    return [...all.filter((x) => x.kind === "quiz"), ...all.filter((x) => x.kind === "question")].slice(0, 20);
  }, [weeks]);
  const [k, setK] = useState(0);
  const [right, setRight] = useState(0);
  if (!items.length) return <section className="card"><p className="muted">No questions in this selection yet.</p><button className="ghost" onClick={onExit}>Back</button></section>;
  const it = items[k];
  return (
    <>
      <button className="ghost" onClick={onExit}>‹ End practice</button>
      <section className="card">
        <div className="row"><h3>Practice: {label}</h3><span className="pill">{k + 1} / {items.length}{right ? ` · ${right} ✓` : ""}</span></div>
        <p className="muted small">{it.w.course} · {it.w.title}</p>
        {it.kind === "quiz" ? <QuizItem w={it.w} qi={it.i} db={db} onAnswered={(r) => r && setRight((x) => x + 1)} /> : <QuestionItem w={it.w} qi={it.i} db={db} />}
        <div className="row"><span />{k + 1 < items.length ? <button className="rec" onClick={() => setK(k + 1)}>Next question ›</button> : <button className="rec" onClick={onExit}>Finish</button>}</div>
      </section>
    </>
  );
}

export default function Revise({ weeks, initial, db }: { weeks: RevisionIndexItem[]; initial?: string | null; db: boolean }) {
  const [open, setOpen] = useState<string | null>(initial ?? null);
  const [week, setWeek] = useState<RevisionWeek | null>(null);
  const [mod, setMod] = useState("");
  const [q, setQ] = useState("");
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [practice, setPractice] = useState<{ weeks: RevisionWeek[]; label: string } | null>(null);
  const [loadingPractice, setLoadingPractice] = useState(false);
  useEffect(() => setDone(JSON.parse(localStorage.getItem(DONE_KEY) ?? "{}")), []);
  useEffect(() => { if (initial) setOpen(initial); }, [initial]);
  useEffect(() => {
    if (!open) { setWeek(null); return; }
    fetch(`/api/revision?id=${encodeURIComponent(open)}`).then((r) => r.json()).then((d) => setWeek(d.error ? null : d));
    window.scrollTo(0, 0);
  }, [open]);
  const toggle = (id: string) => {
    const next = { ...done, [id]: !done[id] };
    setDone(next); localStorage.setItem(DONE_KEY, JSON.stringify(next));
  };
  const startPractice = async (ids: string[], label: string) => {
    setLoadingPractice(true);
    const ws = (await Promise.all(ids.slice(0, 12).map((id) => fetch(`/api/revision?id=${encodeURIComponent(id)}`).then((r) => r.json())))).filter((x) => !x.error);
    setPractice({ weeks: ws, label }); setLoadingPractice(false);
  };
  const practiceWeak = async () => {
    const r = await api<{ recommendations: { lectureId: string | null }[] }>("/api/topics");
    const ids = Array.from(new Set(r.recommendations.map((x) => x.lectureId).filter(Boolean))) as string[];
    startPractice(ids.slice(0, 5), "weakest topics");
  };
  if (practice) return <Practice weeks={practice.weeks} label={practice.label} db={db} onExit={() => setPractice(null)} />;
  if (open) {
    if (!week) return <section className="card"><p className="muted">Loading notes…</p><button className="ghost" onClick={() => setOpen(null)}>Back</button></section>;
    return <Week w={week} onBack={() => setOpen(null)} done={!!done[week.id]} toggle={() => toggle(week.id)} db={db} />;
  }
  if (!weeks.length) return <section className="card"><p className="muted">Lecture notes, flashcards and quizzes appear here as they are generated from your Moodle slides (see Settings → Note generation).</p></section>;
  const courses = Array.from(new Set(weeks.map((x) => x.course)));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (x: RevisionIndexItem) => (!mod || x.course === mod) && words.every((w) => `${x.title} ${x.week}`.toLowerCase().includes(w));
  const total = weeks.length, revised = weeks.filter((x) => done[x.id]).length;
  return (
    <>
      <section className="card">
        <p className="muted small">{total} lecture notes · {revised} marked revised</p>
        <div className="chips">
          <button className={!mod ? "chip on" : "chip"} onClick={() => setMod("")}>All</button>
          {courses.map((c) => <button key={c} className={c === mod ? "chip on" : "chip"} onClick={() => setMod(c)} title={MODULE_NAMES[c]}>{c}</button>)}
        </div>
        <input className="search" placeholder="Search lectures" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="row" style={{ marginTop: 8 }}>
          {mod && <button className="rec" disabled={loadingPractice} onClick={() => startPractice(weeks.filter((x) => x.course === mod).map((x) => x.id), `${mod} (whole module)`)}>Practise {mod}</button>}
          {db && <button className="rec" disabled={loadingPractice} onClick={practiceWeak}>Practise my weakest topics</button>}
          {loadingPractice && <span className="muted small">Loading…</span>}
        </div>
      </section>
      {courses.filter((c) => !mod || c === mod).map((c) => (
        <section key={c} className="card">
          <h3>{c} <span className="muted small">{MODULE_NAMES[c]}</span></h3>
          {weeks.filter((x) => x.course === c && match(x)).map((x) => (
            <button key={x.id} className="weekrow" onClick={() => setOpen(x.id)}>
              <span className={done[x.id] ? "tick on" : "tick"}>{done[x.id] ? "✓" : ""}</span>
              <span><strong>{x.title}</strong><br /><span className="muted small">{x.week}{x.kind === "reading" ? " · reading" : ""} · {x.cards} cards · {x.quizLength}-question quiz</span></span>
              <span className="muted">›</span>
            </button>
          ))}
        </section>
      ))}
    </>
  );
}
