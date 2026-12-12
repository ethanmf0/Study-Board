"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Heatmaps from "./Heatmap";
import { api, LEVELS, LEVEL_LABEL, MODULE_NAMES } from "./api";

type P = {
  lectures: { module: string; total: number; with_notes: number }[];
  mastery: { module: string; level: string; n: number }[];
  activity: { day: string; total: number; correct: number; marked: number }[];
  weeks: { week: string; n: number; exams: number }[];
  grades: { module: string; item: string; grade: string; percent: number; weight: string | null; graded_at: string | null }[];
  plan: { day: string; done: number; total: number; minutes: number }[];
};

const MODS = Object.keys(MODULE_NAMES);
const modColor = (m: string) => `var(--m-${m.toLowerCase()}, var(--faint))`;
const lvColor = (l: string) => `var(--lv-${l})`;
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(d);
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Hover tooltip positioned inside a relative container. */
function useTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const show = (e: React.MouseEvent | React.FocusEvent, body: ReactNode) => {
    const box = ref.current?.getBoundingClientRect();
    const t = (e.currentTarget as Element).getBoundingClientRect();
    if (box) setTip({ x: t.left + t.width / 2 - box.left, y: t.top - box.top, body });
  };
  const node = tip ? <div className="tip" style={{ left: tip.x, top: tip.y }}>{tip.body}</div> : null;
  // Track the card's width so SVG text stays at real pixel size on phones.
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, show, hide: () => setTip(null), node, w };
}

export default function Progress() {
  const [p, setP] = useState<P | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<P>("/api/progress").then(setP).catch((e) => setErr(e.message)); }, []);
  if (err) return <section className="card"><p className="error">{err}</p></section>;
  if (!p) return <section className="card"><p className="muted">Loading progress…</p></section>;

  const lecTotal = p.lectures.reduce((a, l) => a + l.total, 0);
  const lecDone = p.lectures.reduce((a, l) => a + l.with_notes, 0);
  const topicsTotal = p.mastery.reduce((a, m) => a + m.n, 0);
  const topicsGood = p.mastery.filter((m) => m.level === "competent" || m.level === "strong").reduce((a, m) => a + m.n, 0);
  const weekAgo = dayKey(new Date(Date.now() - 6 * 86400000));
  const week = p.activity.filter((a) => a.day >= weekAgo);
  const wTotal = week.reduce((a, d) => a + d.total, 0);
  const wMarked = week.reduce((a, d) => a + d.marked, 0);
  const wCorrect = week.reduce((a, d) => a + d.correct, 0);
  const streak = studyStreak(p);

  return (
    <>
      <div className="tiles">
        <Tile k="Lecture notes" v={<>{lecDone}<small> / {lecTotal}</small></>} d={lecTotal ? `${Math.round((lecDone / lecTotal) * 100)}% of lectures covered` : "no lectures synced yet"} hot />
        <Tile k="Topics competent+" v={topicsTotal ? <>{Math.round((topicsGood / topicsTotal) * 100)}<small>%</small></> : "–"} d={topicsTotal ? `${topicsGood} of ${topicsTotal} topics` : "topics appear with notes"} />
        <Tile k="Practice this week" v={wTotal} d={wMarked ? `${Math.round((wCorrect / wMarked) * 100)}% correct` : "quiz or flashcards to start"} />
        <Tile k="Study streak" v={<>{streak}<small> {streak === 1 ? "day" : "days"}</small></>} d="days in a row with practice or a plan task done" />
      </div>

      <Heatmaps compact />

      <div className="grid2">
        <Coverage p={p} />
        <Mastery p={p} />
      </div>
      <div style={{ height: 12 }} />
      <Activity p={p} />
      <div className="grid2">
        <Workload p={p} />
        <Marks p={p} />
      </div>
    </>
  );
}

function Tile({ k, v, d, hot }: { k: string; v: ReactNode; d: string; hot?: boolean }) {
  return <div className={hot ? "tile hot" : "tile"}><div className="k">{k}</div><div className="v">{v}</div><div className="d">{d}</div></div>;
}

function studyStreak(p: P): number {
  const active = new Set([...p.activity.filter((a) => a.total > 0).map((a) => a.day), ...p.plan.filter((d) => d.done > 0).map((d) => d.day)]);
  let n = 0;
  let t = Date.now();
  if (!active.has(dayKey(new Date(t)))) t -= 86400000; // today not started yet: count from yesterday
  while (active.has(dayKey(new Date(t)))) { n++; t -= 86400000; }
  return n;
}

function Coverage({ p }: { p: P }) {
  return (
    <section className="card">
      <h3>Notes coverage by module</h3>
      <p className="muted small">Lectures with revision notes, of those found on Moodle.</p>
      {MODS.map((m) => {
        const l = p.lectures.find((x) => x.module === m);
        const pct = l?.total ? l.with_notes / l.total : 0;
        return (
          <div key={m} className="bar-row" title={`${MODULE_NAMES[m]}: ${l?.with_notes ?? 0} of ${l?.total ?? 0}`}>
            <span><span className="mdot" style={{ background: modColor(m) }} />{m}</span>
            <div className="track"><div className="fill" style={{ width: `${pct * 100}%`, background: modColor(m) }} /></div>
            <span className="n">{l?.with_notes ?? 0}/{l?.total ?? 0}</span>
          </div>
        );
      })}
    </section>
  );
}

function Mastery({ p }: { p: P }) {
  const t = useTip();
  const has = p.mastery.length > 0;
  return (
    <section className="card chart" ref={t.ref}>
      <h3>Mastery by module</h3>
      <div className="legend">{LEVELS.map((l) => <span key={l}><i style={{ background: lvColor(l) }} />{LEVEL_LABEL[l]}</span>)}</div>
      {!has && <p className="muted small">Topics are created from lecture notes and your Google Doc notes. You set each level yourself.</p>}
      {has && MODS.map((m) => {
        const rows = LEVELS.map((l) => ({ l, n: p.mastery.find((x) => x.module === m && x.level === l)?.n ?? 0 }));
        const total = rows.reduce((a, r) => a + r.n, 0);
        return (
          <div key={m} className="bar-row">
            <span><span className="mdot" style={{ background: modColor(m) }} />{m}</span>
            {total ? (
              <div className="stack">
                {rows.filter((r) => r.n).map((r) => (
                  <span key={r.l} style={{ flex: r.n, background: lvColor(r.l) }} tabIndex={0}
                    onMouseEnter={(e) => t.show(e, <><b>{m}</b> · {LEVEL_LABEL[r.l]}: {r.n} of {total}</>)} onMouseLeave={t.hide}
                    onFocus={(e) => t.show(e, <><b>{m}</b> · {LEVEL_LABEL[r.l]}: {r.n} of {total}</>)} onBlur={t.hide} />
                ))}
              </div>
            ) : <div className="stack" />}
            <span className="n">{total}</span>
          </div>
        );
      })}
      {t.node}
    </section>
  );
}

function Activity({ p }: { p: P }) {
  const t = useTip();
  const days = Array.from({ length: 28 }, (_, i) => dayKey(new Date(Date.now() - (27 - i) * 86400000)));
  const by = new Map(p.activity.map((a) => [a.day, a]));
  const max = Math.max(4, ...p.activity.map((a) => a.total));
  const W = t.w || 700, H = 150, padL = 26, padB = 22, top = 8;
  const bw = (W - padL) / days.length;
  const y = (v: number) => top + (H - padB - top) * (1 - v / max);
  const ticks = [0, Math.round(max / 2), max];
  return (
    <section className="card chart" ref={t.ref}>
      <div className="row"><h3>Practice, last 28 days</h3><span className="muted small">quiz answers, questions and flashcards</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Practice items per day over the last 28 days">
        {ticks.map((v) => <g key={v}><line className="grid" x1={padL} x2={W} y1={y(v)} y2={y(v)} /><text className="axis" x={padL - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        {days.map((d, i) => {
          const a = by.get(d);
          const v = a?.total ?? 0;
          const x = padL + i * bw + 1;
          const h = Math.max(0, H - padB - y(v));
          const tipBody = <><b>{shortDay(d)}</b> · {v} items{a?.marked ? ` · ${Math.round((a.correct / a.marked) * 100)}% correct` : ""}</>;
          return (
            <g key={d}>
              {v > 0 && <path className="mk" d={roundTop(x, y(v), bw - 2, h, 4)} fill="var(--accent)" />}
              <rect className="hit" x={x - 1} y={top} width={bw} height={H - padB - top} onMouseEnter={(e) => t.show(e, tipBody)} onMouseLeave={t.hide} />
              {((W < 500 ? i % 14 === 0 : i % 7 === 0) || i === days.length - 1) && <text className="axis" x={i === days.length - 1 ? W : x + (bw - 2) / 2} y={H - 6} textAnchor={i === days.length - 1 ? "end" : "middle"}>{i === days.length - 1 ? "Today" : shortDay(d)}</text>}
            </g>
          );
        })}
      </svg>
      {!p.activity.length && <p className="muted small">No practice recorded yet. Answers in Revise (quizzes, flashcards, questions) show up here.</p>}
      {t.node}
    </section>
  );
}

function Workload({ p }: { p: P }) {
  const t = useTip();
  const start = new Date();
  const monday = new Date(start); monday.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const weeks = Array.from({ length: 10 }, (_, i) => dayKey(new Date(monday.getTime() + i * 7 * 86400000)));
  const by = new Map(p.weeks.map((w) => [w.week, w]));
  const max = Math.max(3, ...p.weeks.map((w) => w.n));
  const W = t.w || 420, H = 150, padB = 22, top = 14;
  const bw = W / weeks.length;
  const y = (v: number) => top + (H - padB - top) * (1 - v / max);
  return (
    <section className="card chart" ref={t.ref}>
      <h3>Deadlines ahead</h3>
      <p className="muted small">Assessments due per week, next 10 weeks. Only dates from Moodle or that you entered.</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Deadlines per week for the next 10 weeks">
        <line className="grid" x1={0} x2={W} y1={H - padB} y2={H - padB} />
        {weeks.map((w, i) => {
          const d = by.get(w);
          const v = d?.n ?? 0;
          const x = i * bw + 3;
          const body = <><b>w/c {shortDay(w)}</b> · {v} due{d?.exams ? ` · ${d.exams} exam/test` : ""}</>;
          return (
            <g key={w}>
              {v > 0 && <path className="mk" d={roundTop(x, y(v), bw - 6, H - padB - y(v), 4)} fill={d?.exams ? "var(--accent-2)" : "var(--m-math0045)"} />}
              {v > 0 && <text className="val" x={x + (bw - 6) / 2} y={y(v) - 4} textAnchor="middle">{v}</text>}
              <rect className="hit" x={i * bw} y={0} width={bw} height={H - padB} onMouseEnter={(e) => t.show(e, body)} onMouseLeave={t.hide} />
              {i % 2 === 0 && <text className="axis" x={x + (bw - 6) / 2} y={H - 6} textAnchor="middle">{shortDay(w)}</text>}
            </g>
          );
        })}
      </svg>
      <div className="legend"><span><i style={{ background: "var(--m-math0045)" }} />Coursework / quiz</span><span><i style={{ background: "var(--accent-2)" }} />Week with an exam or test</span></div>
      {t.node}
    </section>
  );
}

function Marks({ p }: { p: P }) {
  const present = MODS.filter((m) => p.grades.some((g) => g.module === m));
  return (
    <section className="card">
      <h3>Released marks</h3>
      {present.length > 1 && <div className="legend">{present.map((m) => <span key={m}><i style={{ background: modColor(m) }} />{m}</span>)}</div>}
      {!p.grades.length && <p className="muted small">No marks with a percentage released on Moodle yet.</p>}
      {p.grades.slice(-10).map((g, i) => (
        <div key={i} className="bar-row" style={{ gridTemplateColumns: "minmax(0,1.3fr) 1fr 44px" }} title={`${g.module} · ${g.item}: ${g.grade}${g.weight ? ` · weight ${g.weight}` : ""}`}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.item}</span>
          <div className="track"><div className="fill" style={{ width: `${Math.min(100, Math.max(0, g.percent))}%`, background: modColor(g.module) }} /></div>
          <span className="n">{Math.round(g.percent)}%</span>
        </div>
      ))}
    </section>
  );
}

/** Column with a 4px rounded top, square at the baseline. */
function roundTop(x: number, y: number, w: number, h: number, r: number) {
  if (h <= 0) return "";
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}
