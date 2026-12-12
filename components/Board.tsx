"use client";
import { useEffect, useState } from "react";
import type { BoardData } from "@/lib/board";
import VoiceNote from "./VoiceNote";
import { DayView, WeekView } from "./Calendar";
import Revise from "./Revise";
import Lectures from "./Lectures";
import type { RevisionIndexItem } from "@/lib/revision";
import { fmtDay, fmtDayTime, fmtTime, daysUntil } from "./format";

const TABS = ["Today", "Week", "Deadlines", "Lectures", "Revise", "Readings", "Marks"] as const;
type Tab = (typeof TABS)[number];

function useTicks(key: string) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  useEffect(() => setDone(JSON.parse(localStorage.getItem(key) ?? "{}")), [key]);
  const toggle = (id: string) => {
    const next = { ...done, [id]: !done[id] };
    setDone(next); localStorage.setItem(key, JSON.stringify(next));
  };
  return [done, toggle] as const;
}

export default function Board({ data, revision }: { data: BoardData; revision: RevisionIndexItem[] }) {
  const [tab, setTab] = useState<Tab>("Today");
  const [done, toggle] = useTicks("sb_ticks");
  const upcoming = data.deadlines.filter((d) => daysUntil(d.due) >= 0);
  const next = upcoming[0];
  const now = Date.now();
  const thisWeek = upcoming.filter((d) => daysUntil(d.due) <= 7);
  const startNow = upcoming.filter((d) => new Date(d.startBy).getTime() <= now + 2 * 86400000);
  const bookNow = upcoming.flatMap((d) =>
    d.bookOfficeHours.filter((b) => Math.abs(new Date(b).getTime() - now) < 3 * 86400000)
      .map((b) => ({ id: `oh-${d.title}-${b}`, d, when: b })));

  return (
    <main>
      <header>
        <div>
          <h1>Study Board</h1>
          <p className="muted">{data.name} · updated {fmtTime(data.generatedAt)} · <a href="/settings">Settings</a></p>
        </div>
      </header>
      {data.demo && !data.tokenProblem && <p className="banner">Sample data. Add MOODLE_TOKEN in Vercel to see your real Moodle.</p>}
      {data.errors.map((e) => <p key={e} className="banner warn">{e}</p>)}
      {data.tokenProblem && <p className="banner"><a href="/connect-moodle">Fix the Moodle connection →</a></p>}

      <nav>{TABS.map((t) => (
        <button key={t} className={t === tab ? "active" : ""} onClick={() => setTab(t)}>{t}</button>
      ))}</nav>

      {tab === "Today" && (
        <>
          <DayView data={data} />
          {next ? (
            <section className="card hero">
              <div className="big" suppressHydrationWarning>{daysUntil(next.due)}</div>
              <div>
                <strong>{next.title}</strong>
                <p className="muted">{next.course} · due {fmtDayTime(next.due)}</p>
                <p className="muted">days to go · start by {fmtDay(next.startBy)}</p>
              </div>
            </section>
          ) : <section className="card"><p>{data.tokenProblem ? "Deadlines will show here once your Moodle key works." : "No upcoming deadlines found."}</p></section>}
          <section className="card">
            <h3>To do</h3>
            {startNow.map((d) => (
              <Check key={`s-${d.title}`} id={`start-${d.title}`} done={done} toggle={toggle}
                text={`Start: ${d.title}`} side={`due ${fmtDay(d.due)}`} />
            ))}
            {bookNow.map(({ id, d }) => (
              <Check key={id} id={id} done={done} toggle={toggle}
                text={`Book office hours for ${d.course}`} side={`${d.title.slice(0, 24)}…`} />
            ))}
            {startNow.length + bookNow.length === 0 && <p className="muted">Nothing urgent. Good day to get ahead.</p>}
          </section>
          {thisWeek.length > 0 && (
            <section className="card">
              <h3>Due this week</h3>
              {thisWeek.map((d) => <p key={d.title + d.due}><strong>{fmtDay(d.due)}</strong> · {d.course} · {d.title}</p>)}
            </section>
          )}
          <p className="muted small">Your study days: {data.studyDays.join(", ")}</p>
          <VoiceNote />
        </>
      )}

      {tab === "Deadlines" && upcoming.map((d) => (
        <section key={d.title + d.due} className="card">
          <div className="row"><strong>{d.title}</strong><span className="pill" suppressHydrationWarning>{daysUntil(d.due)}d</span></div>
          <p className="muted">{d.course} · due {fmtDayTime(d.due)}</p>
          <p>Start by <strong>{fmtDay(d.startBy)}</strong> · book office hours by {fmtDay(d.bookOfficeHours[0])} and {fmtDay(d.bookOfficeHours[1])}</p>
          {d.instructions && <details><summary>Instructions</summary><p className="pre">{d.instructions}</p></details>}
          {d.url && <a href={d.url} target="_blank" rel="noreferrer">Open in Moodle</a>}
        </section>
      ))}

      {tab === "Week" && <WeekView data={data} />}

      {tab === "Readings" && (data.readings.length ? data.readings.map((r) => (
        <section key={r.course + r.name + r.updated} className="card">
          <div className="row"><strong>{r.name}</strong><span className="pill">{r.course}</span></div>
          <p className="muted">{r.section} · added {fmtDay(r.updated)}</p>
          {r.instructions && <p className="pre">{r.instructions}</p>}
          {r.url && <a href={r.url} target="_blank" rel="noreferrer">Open in Moodle</a>}
        </section>
      )) : <section className="card"><p className="muted">Nothing new on Moodle in the last two weeks.</p></section>)}

      {tab === "Lectures" && <Lectures />}
      {tab === "Revise" && <Revise weeks={revision} />}
      {tab === "Marks" && <Marks data={data} />}
    </main>
  );
}

function Check({ id, text, side, done, toggle }: {
  id: string; text: string; side: string; done: Record<string, boolean>; toggle: (id: string) => void;
}) {
  return (
    <label className={done[id] ? "check done" : "check"}>
      <input type="checkbox" checked={!!done[id]} onChange={() => toggle(id)} />
      <span>{text}</span><span className="muted small">{side}</span>
    </label>
  );
}

function Marks({ data }: { data: BoardData }) {
  const scored = data.grades.filter((g) => g.percent !== null);
  const avg = scored.length ? scored.reduce((s, g) => s + (g.percent ?? 0), 0) / scored.length : null;
  return (
    <>
      <section className="card">
        <h3>Towards a First (70%+)</h3>
        {avg === null ? <p className="muted">No marks released in Moodle yet.</p> : (
          <p>Simple average so far: <strong>{avg.toFixed(1)}%</strong>.{" "}
            {avg >= 70 ? "On track for a First." : `About ${(70 - avg).toFixed(1)} points short; aim for ${Math.min(100, 70 + (70 - avg)).toFixed(0)}%+ on what's left.`}
          </p>
        )}
        <p className="muted small">Unweighted: UCL weights modules by credits and year, so check Portico for your official classification.</p>
      </section>
      {data.grades.map((g) => (
        <section key={g.course} className="card row"><strong>{g.course}</strong><span>{g.grade}</span></section>
      ))}
    </>
  );
}
