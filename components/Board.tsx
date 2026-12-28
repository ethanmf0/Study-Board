"use client";
import { useCallback, useEffect, useState } from "react";
import type { BoardData } from "@/lib/board";
import { DayView, WeekView } from "./Calendar";
import Study from "./Study";
import Revise from "./Revise";
import Lectures from "./Lectures";
import Plan from "./Plan";
import Assessments from "./Assessments";
import Topics from "./Topics";
import Heatmaps from "./Heatmap";
import Readings from "./Readings";
import Marks from "./Marks";
import More from "./More";
import Progress from "./Progress";
import type { RevisionIndexItem } from "@/lib/revision";
import { fmtDay, fmtDayTime, fmtTime, daysUntil } from "./format";

import Shell, { TABS, type Tab } from "./Shell";

const SUBTITLE: Record<Tab, string> = {
  Today: "Your plan, next deadline and what's due this week",
  Progress: "Notes, understanding, practice and deadlines at a glance",
  Week: "Classes and deadlines for the week",
  Assessments: "Every assessment, with dates and status",
  Study: "Every subtopic, with an explanation, a test, your slides and your notes",
  Lectures: "Lecture slides from Moodle and their notes",
  Revise: "Notes, flashcards, questions and quizzes",
  Topics: "Your subtopic ratings and topic tracker",
  Readings: "Assigned readings and summaries",
  Marks: "Released marks",
  More: "Office hours and commitments",
};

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
  const db = data.mode === "database";
  const [tab, setTabState] = useState<Tab>("Today");
  const [subtopic, setSubtopic] = useState<number | null>(null);
  const [openLecture, setOpenLecture] = useState<string | null>(null);
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const t = sp.get("tab");
    if (t && (TABS as readonly string[]).includes(t)) setTabState(t as Tab);
    if (Number(sp.get("subtopic"))) setSubtopic(Number(sp.get("subtopic")));
    if (sp.get("lecture")) setOpenLecture(sp.get("lecture"));
  }, []);
  const setTab = (t: Tab) => {
    setTabState(t);
    const u = new URL(location.href);
    u.searchParams.set("tab", t);
    if (t !== "Revise") u.searchParams.delete("lecture");
    if (t !== "Study") { u.searchParams.delete("subtopic"); setSubtopic(null); }
    history.replaceState(null, "", u);
  };
  const openSubtopic = useCallback((id: number | null) => {
    setSubtopic(id);
    const u = new URL(location.href);
    if (id) u.searchParams.set("subtopic", String(id)); else u.searchParams.delete("subtopic");
    history.replaceState(null, "", u);
  }, []);
  const [done, toggle] = useTicks("sb_ticks");
  const upcoming = data.deadlines.filter((d) => daysUntil(d.due) >= 0);
  const next = upcoming[0];
  const now = Date.now();
  const thisWeek = upcoming.filter((d) => daysUntil(d.due) <= 7);
  const startNow = upcoming.filter((d) => new Date(d.startBy).getTime() <= now + 2 * 86400000 && d.status !== "submitted" && d.status !== "graded");
  const bookNow = upcoming.flatMap((d) =>
    d.bookOfficeHours.filter((b) => Math.abs(new Date(b).getTime() - now) < 3 * 86400000)
      .map((b) => ({ id: `oh-${d.title}-${b}`, d, when: b })));

  return (
    <Shell active={tab} onSelect={setTab}
      status={db && data.lastSync ? <>Synced {fmtDayTime(data.lastSync.at)}</> : <>Updated {fmtTime(data.generatedAt)}</>}>
      <header className="page-head">
        <p className="eyebrow">UCL 2026/27 · {db && data.lastSync ? <>synced {fmtDayTime(data.lastSync.at)}</> : <>updated {fmtTime(data.generatedAt)}</>}</p>
        <h1>{tab}</h1>
        <p className="sub">{SUBTITLE[tab]}</p>
      </header>
      {data.demo && !data.tokenProblem && <p className="banner">SAMPLE DATA — nothing here is real. Configure DATABASE_URL and MOODLE_TOKEN (see Settings).</p>}
      {data.errors.map((e) => <p key={e} className="banner warn">{e}</p>)}
      {data.tokenProblem && <p className="banner"><a href="/connect-moodle">Fix the Moodle connection →</a></p>}

      {tab === "Today" && (
        <div className="split">
          <div className="split-main">
          <DayView data={data} />
          {db ? <Plan /> : <TodoLive startNow={startNow} bookNow={bookNow} done={done} toggle={toggle} />}
          </div>
          <div className="split-side">
          {next ? (
            <section className="card hero">
              <div className="big" suppressHydrationWarning>{daysUntil(next.due)}</div>
              <div>
                <strong>{next.title}</strong>
                <p className="muted">{next.course} · due {fmtDayTime(next.due)}{next.dueStatus && next.dueStatus !== "confirmed" ? ` · ${next.dueStatus} date` : ""}</p>
                <p className="muted">days to go · start by {fmtDay(next.startBy)}</p>
              </div>
            </section>
          ) : <section className="card"><p>{data.tokenProblem ? "Deadlines will show here once your Moodle key works." : "No upcoming deadlines found."}</p></section>}
          {thisWeek.length > 0 && (
            <section className="card">
              <h3>Due this week</h3>
              {thisWeek.map((d) => <p key={d.title + d.due}><strong>{fmtDay(d.due)}</strong> · {d.course} · {d.title}</p>)}
            </section>
          )}
          {!!data.announcements?.length && (
            <section className="card">
              <h3>Announcements</h3>
              {data.announcements.slice(0, 5).map((a) => (
                <p key={a.subject + a.posted}><span className="pill">{a.course}</span> {a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.subject}</a> : a.subject} <span className="muted small">{a.posted ? fmtDay(a.posted) : ""}</span></p>
              ))}
            </section>
          )}
          </div>
        </div>
      )}

      {tab === "Progress" && (db ? <Progress /> : <NeedsDb what="Progress charts" />)}
      {tab === "Week" && <WeekView data={data} />}
      {tab === "Assessments" && (db ? <Assessments /> : <LiveDeadlines data={data} />)}
      {tab === "Study" && (db ? <Study initial={subtopic} onTopic={openSubtopic} /> : <NeedsDb what="Study pages" />)}
      {tab === "Lectures" && <Lectures onOpenNote={(id) => { setOpenLecture(id); setTab("Revise"); }} />}
      {tab === "Revise" && <Revise weeks={revision} initial={openLecture} db={db} />}
      {tab === "Topics" && (db ? <><Heatmaps onStudy={(id) => { setTab("Study"); openSubtopic(id); }} /><Topics onOpenLecture={(id) => { setOpenLecture(id); setTab("Revise"); }} /></> : <NeedsDb what="Topic and mastery tracking" />)}
      {tab === "Readings" && (db ? <Readings /> : <LiveReadings data={data} />)}
      {tab === "Marks" && <Marks data={data} />}
      {tab === "More" && (db ? <More data={data} /> : <NeedsDb what="Office hours and commitments" />)}
    </Shell>
  );
}

export function NeedsDb({ what }: { what: string }) {
  return <section className="card"><p className="muted">{what} need the database. Set DATABASE_URL (see docs/SETUP.md).</p></section>;
}

type Upcoming = BoardData["deadlines"][number];
function TodoLive({ startNow, bookNow, done, toggle }: {
  startNow: Upcoming[]; bookNow: { id: string; d: Upcoming; when: string }[]; done: Record<string, boolean>; toggle: (id: string) => void;
}) {
  return (
    <section className="card">
      <h3>To do</h3>
      {startNow.map((d) => (
        <Check key={`s-${d.title}`} id={`start-${d.title}`} done={done} toggle={toggle} text={`Start: ${d.title}`} side={`due ${fmtDay(d.due)}`} />
      ))}
      {bookNow.map(({ id, d }) => (
        <Check key={id} id={id} done={done} toggle={toggle} text={`Book office hours for ${d.course}`} side={`${d.title.slice(0, 24)}…`} />
      ))}
      {startNow.length + bookNow.length === 0 && <p className="muted">Nothing urgent. Good day to get ahead.</p>}
      <p className="muted small">Connect a database for a full daily study plan.</p>
    </section>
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

function LiveDeadlines({ data }: { data: BoardData }) {
  const upcoming = data.deadlines.filter((d) => daysUntil(d.due) >= 0);
  return <>{upcoming.map((d) => (
    <section key={d.title + d.due} className="card">
      <div className="row"><strong>{d.title}</strong><span className="pill" suppressHydrationWarning>{daysUntil(d.due)}d</span></div>
      <p className="muted">{d.course} · due {fmtDayTime(d.due)}</p>
      <p>Start by <strong>{fmtDay(d.startBy)}</strong> · book office hours by {fmtDay(d.bookOfficeHours[0])} and {fmtDay(d.bookOfficeHours[1])}</p>
      {d.instructions && <details><summary>Instructions</summary><p className="pre">{d.instructions}</p></details>}
      {d.url && <a href={d.url} target="_blank" rel="noreferrer">Open in Moodle</a>}
    </section>
  ))}</>;
}

function LiveReadings({ data }: { data: BoardData }) {
  return data.readings.length ? <>{data.readings.map((r) => (
    <section key={r.course + r.name + r.updated} className="card">
      <div className="row"><strong>{r.name}</strong><span className="pill">{r.course}</span></div>
      <p className="muted">{r.section} · added {fmtDay(r.updated)}</p>
      {r.instructions && <p className="pre">{r.instructions}</p>}
      {r.url && <a href={r.url} target="_blank" rel="noreferrer">Open in Moodle</a>}
    </section>
  ))}</> : <section className="card"><p className="muted">Nothing new on Moodle in the last two weeks.</p></section>;
}
