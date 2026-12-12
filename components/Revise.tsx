"use client";
import { useEffect, useState } from "react";
import type { RevisionWeek, RevisionIndexItem, FileRef } from "@/lib/revision";
import Markdown from "./Markdown";
import VoiceNote from "./VoiceNote";

const DONE_KEY = "sb_revised";

function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-GB";
  speechSynthesis.speak(u);
}

function Flashcards({ cards }: { cards: RevisionWeek["flashcards"] }) {
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  if (!cards.length) return null;
  const c = cards[i];
  return (
    <section className="card">
      <div className="row"><h3>Flashcards</h3><span className="muted small">{i + 1} / {cards.length}</span></div>
      <button className="flash" onClick={() => setFlip(!flip)}>
        {flip ? <span>{c.definition}</span> : <strong>{c.term}</strong>}
        <span className="muted small">{flip ? "Tap for term" : "Tap to reveal"}</span>
      </button>
      <div className="row">
        <button className="ghost" disabled={i === 0} onClick={() => { setI(i - 1); setFlip(false); }}>‹ Back</button>
        <button className="ghost" disabled={i === cards.length - 1} onClick={() => { setI(i + 1); setFlip(false); }}>Next ›</button>
      </div>
    </section>
  );
}

function Quiz({ quiz }: { quiz: RevisionWeek["quiz"] }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  if (!quiz.length) return null;
  const answered = Object.keys(picked).length;
  const score = quiz.filter((q, i) => picked[i] === q.answer).length;
  return (
    <section className="card">
      <div className="row"><h3>Quiz</h3>{answered === quiz.length && <span className="pill">{score} / {quiz.length}</span>}</div>
      {quiz.map((q, i) => (
        <div key={i} className="q">
          <p><strong>{i + 1}. {q.question}</strong></p>
          {q.options.map((o, j) => {
            const chosen = picked[i] === j;
            const show = picked[i] !== undefined;
            const cls = show && j === q.answer ? "opt right" : chosen ? "opt wrong" : "opt";
            return <button key={j} className={cls} disabled={show} onClick={() => setPicked({ ...picked, [i]: j })}>{o}</button>;
          })}
          {picked[i] !== undefined && <p className="muted small">{q.why}</p>}
        </div>
      ))}
    </section>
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

function Week({ w, onBack, done, toggle }: { w: RevisionWeek; onBack: () => void; done: boolean; toggle: () => void }) {
  const listenText = [w.title, ...w.summary, "Key ideas.", ...w.keyIdeas].join(". ");
  return (
    <>
      <button className="ghost" onClick={onBack}>‹ All weeks</button>
      <section className="card">
        <p className="muted small">{w.course} · {w.week}</p>
        <h2 className="dayhead">{w.title}</h2>
        {w.summary.map((l, i) => <p key={i}>{l}</p>)}
        <div className="row" style={{ marginTop: 10 }}>
          <button className="rec" onClick={() => speak(listenText)}>▶ Listen</button>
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
        <ul>{w.keyIdeas.map((k, i) => <li key={i}>{k}</li>)}</ul>
      </section>
      <Flashcards cards={w.flashcards} />
      {w.seminarQuestions.length > 0 && (
        <section className="card">
          <h3>Seminar questions</h3>
          {w.seminarQuestions.map((q, i) => (
            <details key={i}><summary>{q.question}</summary><p className="pre">{q.modelAnswer}</p></details>
          ))}
        </section>
      )}
      <Quiz quiz={w.quiz} />
      <VoiceNote label="Explain it back (1 minute)" />
      <Files title="Original slides" files={w.sourceFiles ?? w.sources.map((n) => ({ name: n }))} />
      {w.related && w.related.length > 0 && <Files title="Related files" files={w.related} />}
    </>
  );
}

export default function Revise({ weeks }: { weeks: RevisionIndexItem[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [week, setWeek] = useState<RevisionWeek | null>(null);
  const [mod, setMod] = useState("");
  const [done, setDone] = useState<Record<string, boolean>>({});
  useEffect(() => setDone(JSON.parse(localStorage.getItem(DONE_KEY) ?? "{}")), []);
  useEffect(() => {
    if (!open) { setWeek(null); return; }
    fetch(`/api/revision?id=${encodeURIComponent(open)}`).then((r) => r.json()).then(setWeek);
    window.scrollTo(0, 0);
  }, [open]);
  const toggle = (id: string) => {
    const next = { ...done, [id]: !done[id] };
    setDone(next); localStorage.setItem(DONE_KEY, JSON.stringify(next));
  };
  if (open) {
    if (!week) return <section className="card"><p className="muted">Loading notes…</p></section>;
    return <Week w={week} onBack={() => setOpen(null)} done={!!done[week.id]} toggle={() => toggle(week.id)} />;
  }
  if (!weeks.length) return <section className="card"><p className="muted">Revision notes appear here each morning, made from your lecture slides on Moodle.</p></section>;
  const courses = Array.from(new Set(weeks.map((x) => x.course)));
  const total = weeks.length, revised = weeks.filter((x) => done[x.id]).length;
  return (
    <>
      <section className="card">
        <p className="muted small">{revised} of {total} revised</p>
        <div className="chips">
          <button className={!mod ? "chip on" : "chip"} onClick={() => setMod("")}>All</button>
          {courses.map((c) => <button key={c} className={c === mod ? "chip on" : "chip"} onClick={() => setMod(c)}>{c}</button>)}
        </div>
      </section>
      {courses.filter((c) => !mod || c === mod).map((c) => (
        <section key={c} className="card">
          <h3>{c}</h3>
          {weeks.filter((x) => x.course === c).map((x) => (
            <button key={x.id} className="weekrow" onClick={() => setOpen(x.id)}>
              <span className={done[x.id] ? "tick on" : "tick"}>{done[x.id] ? "✓" : ""}</span>
              <span><strong>{x.title}</strong><br /><span className="muted small">{x.week}{x.kind === "reading" ? " · reading" : ""} · {x.quizLength}-question quiz</span></span>
              <span className="muted">›</span>
            </button>
          ))}
        </section>
      ))}
    </>
  );
}
