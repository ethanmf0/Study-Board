"use client";
import { useMemo, useState } from "react";
import type { BoardData } from "@/lib/board";
import { fmtTime } from "./format";

const TZ = "Europe/London";
const DAY = 86400000;
const dayKey = (d: Date | string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d));
const weekday = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short" }).format(d);
const dayNum = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric" }).format(d);
const longDay = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d);

// "Materials Level 4 [Lecture]" -> { name: "Materials Level 4", kind: "Lecture" }
export function splitKind(title: string) {
  const m = title.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
  return m ? { name: m[1].replace(/^TP:\s*/, ""), kind: m[2] } : { name: title.replace(/^TP:\s*/, ""), kind: "Class" };
}
function kindClass(kind: string) {
  const k = kind.toLowerCase();
  if (k.includes("lecture")) return "k-lecture";
  if (k.includes("workshop") || k.includes("lab") || k.includes("practical")) return "k-workshop";
  if (k.includes("tutorial") || k.includes("seminar")) return "k-seminar";
  if (k.includes("trip") || k.includes("visit")) return "k-trip";
  return "k-other";
}

type Item = {
  key: string; sort: string; time: string; title: string; sub: string; cls: string;
};

function itemsByDay(data: BoardData): Map<string, Item[]> {
  const map = new Map<string, Item[]>();
  const add = (day: string, item: Item) => map.set(day, [...(map.get(day) ?? []), item]);
  for (const s of data.seminars) {
    const { name, kind } = splitKind(s.title);
    add(dayKey(s.start), {
      key: "c" + s.start + s.title, sort: s.start, time: `${fmtTime(s.start)}–${fmtTime(s.end)}`,
      title: name, sub: [kind, s.location].filter(Boolean).join(" · "), cls: kindClass(kind),
    });
  }
  for (const d of data.deadlines) {
    add(dayKey(d.due), { key: "d" + d.title + d.due, sort: d.due, time: fmtTime(d.due), title: `Due: ${d.title}`, sub: d.course, cls: "k-due" });
    add(dayKey(d.startBy), { key: "s" + d.title, sort: d.startBy.slice(0, 10) + "T00:00", time: "Today", title: `Start: ${d.title}`, sub: `${d.course} · due ${new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short" }).format(new Date(d.due))}`, cls: "k-start" });
    d.bookOfficeHours.forEach((b, i) =>
      add(dayKey(b), { key: "o" + d.title + i, sort: b.slice(0, 10) + "T00:01", time: "Today", title: `Book office hours`, sub: `${d.course} · ${i === 0 ? "2 weeks" : "1 week"} before ${d.title}`, cls: "k-start" }));
  }
  for (const list of map.values()) list.sort((a, b) => a.sort.localeCompare(b.sort));
  return map;
}

function DayList({ items, studyDay }: { items: Item[]; studyDay: boolean }) {
  if (!items.length) return <p className="muted empty">{studyDay ? "No classes. Study day: work on what's due next." : "Nothing scheduled."}</p>;
  return (
    <ol className="agenda">
      {items.map((it) => (
        <li key={it.key} className={`slot ${it.cls}`}>
          <span className="time">{it.time}</span>
          <span className="what"><strong>{it.title}</strong><span className="muted small">{it.sub}</span></span>
        </li>
      ))}
    </ol>
  );
}

export function DayView({ data }: { data: BoardData }) {
  const byDay = useMemo(() => itemsByDay(data), [data]);
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => new Date(Date.now() + i * DAY)), []);
  const [sel, setSel] = useState(0);
  const [page, setPage] = useState(0);
  const d = days[sel];
  const items = byDay.get(dayKey(d)) ?? [];
  const study = data.studyDays.includes(weekday(d));
  const shown = days.slice(page * 7, page * 7 + 7);
  return (
    <section className="card">
      <div className="weekbar">
        <button className="arrow" aria-label="Previous week" disabled={page === 0} onClick={() => setPage(0)}>‹</button>
        <div className="strip" role="tablist">
          {shown.map((day, j) => {
            const i = page * 7 + j;
            const n = (byDay.get(dayKey(day)) ?? []).length;
            return (
              <button key={i} role="tab" aria-selected={i === sel} className={i === sel ? "dayb on" : "dayb"} onClick={() => setSel(i)}>
                <span className="wd">{i === 0 ? "Today" : weekday(day)}</span>
                <span className="dn">{dayNum(day)}</span>
                <span className={n ? "dot" : "dot none"} />
              </button>
            );
          })}
        </div>
        <button className="arrow" aria-label="Next week" disabled={page === 1} onClick={() => setPage(1)}>›</button>
      </div>
      <h2 className="dayhead">{longDay(d)}{study && <span className="tag">Study day</span>}</h2>
      <DayList items={items} studyDay={study} />
    </section>
  );
}

export function WeekView({ data }: { data: BoardData }) {
  const byDay = useMemo(() => itemsByDay(data), [data]);
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() + i * DAY));
  return (
    <>
      {days.map((d, i) => {
        const study = data.studyDays.includes(weekday(d));
        return (
          <section key={i} className={i === 0 ? "card today" : "card"}>
            <h2 className="dayhead">{i === 0 ? "Today · " : i === 1 ? "Tomorrow · " : ""}{longDay(d)}{study && <span className="tag">Study day</span>}</h2>
            <DayList items={byDay.get(dayKey(d)) ?? []} studyDay={study} />
          </section>
        );
      })}
    </>
  );
}
