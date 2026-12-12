// Daily study planner. Pure function: inputs in, a realistic list of timed tasks out.
// Rules: never schedule over classes or personal commitments; cap total minutes by free time and by a
// daily limit; urgent deadlines and weak topics first; every task says what, why, how long and with what.

export type Busy = { start: Date; end: Date; title: string };
export type PlanDeadline = { id: number; title: string; module: string; due: Date; startBy: Date; status: string; weighting: number | null; kind: string };
export type PlanReading = { id: number; title: string; module: string; week: number | null; due: Date | null; url?: string | null };
export type PlanTopic = { id: number; name: string; module: string; status: string; theory: string; problem: string; lastReviewed: Date | null; quantitative: boolean; lectureId: string | null };
export type PlanLecture = { id: string; module: string; title: string; heldOrPosted: Date; revised: boolean };
export type PlanSeminar = { start: Date; title: string; module: string | null; kind: string };
export type PlanInput = {
  day: Date;                 // any instant within the day (Europe/London)
  now: Date;
  busy: Busy[];
  deadlines: PlanDeadline[];
  readings: PlanReading[];
  topics: PlanTopic[];
  weaknessCounts: Record<string, number>; // module -> unresolved weaknesses
  lectures: PlanLecture[];
  seminars: PlanSeminar[];
  studyDay: boolean;         // a free day: more capacity
  dayStart?: string;         // "09:00"
  dayEnd?: string;           // "21:00"
  maxMinutes?: number;       // overrides default capacity
};
export type PlanTask = {
  key: string; title: string; why: string; minutes: number; module: string | null; topic: string | null;
  activity: string; link: string | null; score: number; start?: string; end?: string;
};

const DAY = 86400000;
const TZ = "Europe/London";
export const MASTERY = ["unassessed", "not_understood", "developing", "competent", "strong"] as const;
export type Mastery = (typeof MASTERY)[number];
export const MASTERY_LABEL: Record<Mastery, string> = {
  unassessed: "Unassessed", not_understood: "Not understood", developing: "Developing", competent: "Competent", strong: "Strong mastery",
};

/** Wall-clock HH:MM on the given London day → Date. */
export function londonTime(day: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(day);
  const [y, mo, d] = ymd.split("-").map(Number);
  const naive = Date.UTC(y, mo - 1, d, h, m);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(naive));
  const lh = Number(parts.find((p) => p.type === "hour")!.value), lm = Number(parts.find((p) => p.type === "minute")!.value);
  let offset = ((lh * 60 + lm) - (h * 60 + m) + 1440) % 1440; // minutes London is ahead of UTC
  if (offset > 720) offset -= 1440;
  return new Date(naive - offset * 60000);
}

export function freeBlocks(day: Date, busy: Busy[], start = "09:00", end = "21:00", notBefore?: Date): { start: Date; end: Date }[] {
  let s = londonTime(day, start).getTime();
  const e = londonTime(day, end).getTime();
  if (notBefore && notBefore.getTime() > s) s = Math.ceil(notBefore.getTime() / (15 * 60000)) * 15 * 60000;
  const sorted = busy.map((b) => ({ s: b.start.getTime() - 10 * 60000, e: b.end.getTime() + 10 * 60000 })).filter((b) => b.e > s && b.s < e).sort((a, b) => a.s - b.s);
  const out: { start: Date; end: Date }[] = [];
  let cur = s;
  for (const b of sorted) {
    if (b.s > cur) out.push({ start: new Date(cur), end: new Date(Math.min(b.s, e)) });
    cur = Math.max(cur, b.e);
  }
  if (cur < e) out.push({ start: new Date(cur), end: new Date(e) });
  return out.filter((b) => b.end.getTime() - b.start.getTime() >= 25 * 60000);
}

const daysBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / DAY;

export function planDay(input: PlanInput): { tasks: PlanTask[]; freeMinutes: number; capacity: number } {
  const { now, day } = input;
  const cands: PlanTask[] = [];
  const nextAssessmentDays = (module: string) => {
    const ds = input.deadlines.filter((d) => d.module === module && d.due > now && d.status !== "submitted" && d.status !== "graded").map((d) => daysBetween(now, d.due));
    return ds.length ? Math.min(...ds) : Infinity;
  };

  // 1. Coursework and assessments
  for (const d of input.deadlines) {
    if (d.status === "submitted" || d.status === "graded" || d.due < now) continue;
    const left = daysBetween(now, d.due);
    if (left > 21) continue;
    const startDue = d.startBy.getTime() <= day.getTime() + DAY;
    if (!startDue && left > 10) continue;
    const exam = d.kind === "exam" || d.kind === "test";
    const w = d.weighting ?? 20;
    const score = 100 - left * 4 + Math.min(w, 60) / 3 + (d.status === "not_started" && startDue ? 10 : 0);
    const verb = exam ? "Revise for" : d.status === "not_started" ? "Start" : "Work on";
    cands.push({
      key: `deadline:${d.id}`, title: `${verb}: ${d.title}`, module: d.module, topic: null,
      why: `Due in ${left < 1 ? `${Math.round(left * 24)} hours` : `${Math.round(left)} days`}${d.weighting !== null ? `, worth ${d.weighting}% of the module` : ""}${startDue && d.status === "not_started" ? "; its start-by date has arrived" : ""}.`,
      minutes: left < 3 ? 120 : left < 7 ? 90 : 60,
      activity: exam ? "Timed practice questions, then fix mistakes" : d.status === "not_started" ? "Read the brief, outline the answer, list what you need" : "Draft the next section",
      link: null, score,
    });
  }

  // 2. Seminar/tutorial preparation (today later, or tomorrow)
  for (const s of input.seminars) {
    const h = daysBetween(now, s.start);
    if (h < 0 || h > 1.6 || !/seminar|tutorial|class|workshop|problem/i.test(`${s.kind} ${s.title}`)) continue;
    const reads = input.readings.filter((r) => r.module === s.module).slice(0, 2);
    cands.push({
      key: `prep:${s.module}:${s.start.toISOString().slice(0, 10)}`, title: `Prepare for ${s.title}`, module: s.module, topic: null,
      why: `It is ${h < 0.6 ? "later today" : "tomorrow"} at ${new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(s.start)}; arriving prepared makes the session count.`,
      minutes: 45, activity: reads.length ? `Read: ${reads.map((r) => r.title).join("; ")}. Note one question to ask.` : "Attempt the set questions and note where you get stuck.",
      link: reads[0]?.url ?? null, score: 80 - h * 20,
    });
  }

  // 3. Readings
  for (const r of input.readings.slice(0, 6)) {
    const due = r.due ? daysBetween(now, r.due) : null;
    cands.push({
      key: `reading:${r.id}`, title: `Read: ${r.title}`, module: r.module, topic: null,
      why: due !== null ? `Assigned, due in ${Math.max(0, Math.round(due))} days.` : `Assigned reading${r.week ? ` for week ${r.week}` : ""} that you have not finished.`,
      minutes: 40, activity: "Read actively: main argument, evidence, one criticism. Then check the summary on the board.",
      link: r.url ?? null, score: due !== null ? 70 - due * 5 : 35,
    });
  }

  // 4. Consolidate recent lectures (within 4 days, not revised yet)
  for (const l of input.lectures) {
    const ago = daysBetween(l.heldOrPosted, now);
    if (l.revised || ago < 0 || ago > 6) continue;
    cands.push({
      key: `lecture:${l.id}`, title: `Consolidate: ${l.title}`, module: l.module, topic: null,
      why: "Reviewing within a few days of the lecture is when it sticks; nothing recorded for it yet.",
      minutes: 35, activity: "Read the notes' summary and key ideas, do the flashcards, then the quiz.",
      link: `/?tab=Revise&lecture=${encodeURIComponent(l.id)}`, score: 55 - ago * 4,
    });
  }

  // 5. Weak topics and spaced review
  const weight: Record<string, number> = { not_understood: 40, developing: 28, unassessed: 10, competent: 6, strong: 0 };
  for (const t of input.topics) {
    const since = t.lastReviewed ? daysBetween(t.lastReviewed, now) : 30;
    const problemGap = t.quantitative && MASTERY.indexOf(t.problem as Mastery) < MASTERY.indexOf(t.theory as Mastery);
    let score = weight[t.status] ?? 10;
    if (t.status === "competent" && since < 14) continue;
    if (t.status === "strong" && since < 30) continue;
    if (t.status === "unassessed" && !t.lectureId) continue;
    score += Math.min(since, 30) / 2;
    const ad = nextAssessmentDays(t.module);
    if (ad < 21) score += 20 - ad;
    if (problemGap) score += 6;
    score += Math.min(input.weaknessCounts[t.module] ?? 0, 5);
    cands.push({
      key: `topic:${t.id}`, title: `${t.status === "competent" || t.status === "strong" ? "Spaced review" : "Practise"}: ${t.name}`, module: t.module, topic: t.name,
      why: `Mastery: ${t.status.replace("_", " ")}${problemGap ? " (problem-solving behind theory)" : ""}; last reviewed ${t.lastReviewed ? `${Math.round(since)} days ago` : "never"}${ad < 21 ? `; assessment in ${Math.round(ad)} days` : ""}.`,
      minutes: t.status === "not_understood" ? 45 : 30,
      activity: t.quantitative ? "Re-derive the key result from the notes, then 3 practice problems one at a time with working." : "Explain it from memory in 5 bullet points, check against the notes, then the questions.",
      link: t.lectureId ? `/?tab=Revise&lecture=${encodeURIComponent(t.lectureId)}` : null, score,
    });
  }

  // 6. Office hours when difficulties pile up
  for (const [mod, n] of Object.entries(input.weaknessCounts)) {
    if (n < 3) continue;
    cands.push({ key: `office:${mod}`, title: `Book office hours for ${mod}`, module: mod, topic: null,
      why: `${n} unresolved weaknesses/questions logged for ${mod}; a 10-minute conversation can clear several at once.`,
      minutes: 10, activity: "Pick your top 3 questions from the weakness bank and book a slot.", link: "/?tab=More", score: 30 + n });
  }

  // Fill realistic capacity
  const blocks = freeBlocks(day, input.busy, input.dayStart, input.dayEnd, sameLondonDay(day, now) ? now : undefined);
  const freeMinutes = blocks.reduce((s, b) => s + (b.end.getTime() - b.start.getTime()) / 60000, 0);
  const capacity = Math.min(input.maxMinutes ?? (input.studyDay ? 300 : 150), Math.floor(freeMinutes * 0.6));
  const chosen: PlanTask[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const c of cands.sort((a, b) => b.score - a.score)) {
    if (seen.has(c.key) || chosen.length >= 7) continue;
    const mins = Math.min(c.minutes, capacity - used);
    if (mins < 20 && c.minutes >= 20) continue;
    chosen.push({ ...c, minutes: mins });
    seen.add(c.key);
    used += mins;
    if (used >= capacity) break;
  }
  // Place in free blocks, in priority order, with 10-minute breaks
  const cursor = blocks.map((b) => ({ ...b, at: b.start.getTime() }));
  for (const t of chosen) {
    const slot = cursor.find((b) => b.end.getTime() - b.at >= t.minutes * 60000);
    if (!slot) continue;
    t.start = new Date(slot.at).toISOString();
    t.end = new Date(slot.at + t.minutes * 60000).toISOString();
    slot.at += (t.minutes + 10) * 60000;
  }
  return { tasks: chosen, freeMinutes: Math.round(freeMinutes), capacity };
}

function sameLondonDay(a: Date, b: Date) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
  return f.format(a) === f.format(b);
}
export const londonDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
