// Daily study-plan email. Built from the database; sent by SMTP (Gmail app password) or Resend.
// Nothing is sent unless EMAIL_ENABLED=true AND EMAIL_TO is set (you approve the address by setting it).
import { db, getSetting } from "./db";
import { loadBoardFromDb } from "./board-db";
import { generatePlan } from "./plan-db";
import { londonDate } from "./planner";
import { recommendTopics } from "./mastery";
import { allWeeks } from "./revision";
import { log, errMsg } from "./log";

const TZ = "Europe/London";
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...o }).format(new Date(iso));
const time = (iso: string) => fmt(iso, { hour: "2-digit", minute: "2-digit" });
const dayLabel = (iso: string) => fmt(iso, { weekday: "short", day: "numeric", month: "short" });
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const daysLeft = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);

export function emailConfig() {
  const provider = process.env.EMAIL_PROVIDER ?? (process.env.RESEND_API_KEY ? "resend" : "smtp");
  return {
    enabled: process.env.EMAIL_ENABLED === "true",
    to: process.env.EMAIL_TO?.trim() ?? "",
    from: process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || "",
    provider,
    configured: provider === "resend" ? !!process.env.RESEND_API_KEY : !!(process.env.SMTP_USER && process.env.SMTP_PASS),
    time: process.env.EMAIL_TIME ?? "07:00",
  };
}

type Section = { title: string; items: string[] };

export async function buildDailyEmail(origin = process.env.BOARD_URL ?? "") {
  const sql = db();
  const today = londonDate(new Date());
  const [board, plan, recs, weeks, oh, failures, lastSync] = await Promise.all([
    loadBoardFromDb(),
    generatePlan(today),
    recommendTopics(5),
    allWeeks(),
    sql`select * from office_hours order by module_code`,
    sql`select kind, errors, finished_at from sync_runs where status in ('failed','partial') and started_at > now() - interval '26 hours' order by id desc limit 5`,
    getSetting<{ at: string } | null>("last_moodle_sync", null),
  ]);
  const aiFail = await sql`select id, last_error from lectures where status = 'failed' and updated_at > now() - interval '26 hours'`;

  const sections: Section[] = [];
  const problems: string[] = [];
  for (const f of failures) problems.push(`${f.kind} sync: ${(f.errors as string[]).slice(0, 2).join("; ")}`);
  for (const a of aiFail) problems.push(`Note generation failed for ${a.id}: ${a.last_error}`);
  if (!lastSync || Date.now() - new Date(lastSync.at).getTime() > 36 * 3600000) problems.push("Moodle has not synced successfully in the last 36 hours. Open Settings → Sync on the board.");
  if (problems.length) sections.push({ title: "⚠️ Needs attention", items: problems });

  const classes = board.seminars.filter((s) => londonDate(new Date(s.start)) === today);
  sections.push({ title: "Today's timetable", items: classes.length ? classes.map((c) => `${time(c.start)}–${time(c.end)} ${c.title}${c.location ? ` · ${c.location}` : ""}`) : ["No classes today."] });
  sections.push({ title: "Study plan", items: plan.tasks.length ? plan.tasks.map((t) =>
    `${t.start_at ? `${time(t.start_at)} · ` : ""}<b>${esc(t.title)}</b> (${t.minutes} min${t.module_code ? `, ${t.module_code}` : ""})<br><span style="color:#5f6b7a">${esc(t.why ?? "")} ${t.activity ? `— ${esc(t.activity)}` : ""}</span>`) : ["Nothing scheduled: a good day to get ahead."] });
  const upcoming = board.deadlines.filter((d) => daysLeft(d.due) >= 0 && daysLeft(d.due) <= 14);
  sections.push({ title: "Upcoming deadlines (14 days)", items: upcoming.length ? upcoming.map((d) =>
    `<b>${daysLeft(d.due)}d</b> · ${d.course} · ${esc(d.title)} — ${dayLabel(d.due)} ${time(d.due)}${d.dueStatus && d.dueStatus !== "confirmed" ? ` (${d.dueStatus})` : ""}${d.previousDue ? " ⚠️ date changed" : ""}`) : ["None in the next two weeks."] });
  const toStart = board.deadlines.filter((d) => new Date(d.startBy).getTime() <= Date.now() + 2 * 86400000 && d.status === "not_started" && daysLeft(d.due) >= 0);
  if (toStart.length) sections.push({ title: "Coursework to start", items: toStart.map((d) => `${d.course} · ${esc(d.title)} — start by ${dayLabel(d.startBy)}`) });
  const reads = board.readings.filter((r) => r.status === "to_read" || r.status === "reading").slice(0, 6);
  sections.push({ title: "Readings outstanding", items: reads.length ? reads.map((r) => `${r.course} · ${esc(r.name)}${r.section ? ` (${esc(r.section)})` : ""}`) : ["Nothing outstanding."] });
  const tasksOpen = await sql`select title, day from plan_tasks where status = 'todo' and day < ${today} and day > ${today}::date - 7 order by day desc limit 5`;
  if (tasksOpen.length) sections.push({ title: "Unfinished tasks from earlier", items: tasksOpen.map((t) => `${esc(t.title)} (${londonDate(new Date(t.day))})`) });
  const exams = board.deadlines.filter((d) => (d.kind === "exam" || d.kind === "test" || d.kind === "quiz") && daysLeft(d.due) <= 60);
  if (exams.length) sections.push({ title: "Upcoming assessments", items: exams.map((d) => `${d.course} · ${esc(d.title)} — ${dayLabel(d.due)}${d.weighting !== null && d.weighting !== undefined ? ` · ${d.weighting}%` : ""}`) });
  if (recs.length) sections.push({ title: "Revise next", items: recs.map((r) => `${r.module} · <b>${esc(r.name)}</b> — ${esc(r.reason)}`) });
  const ohMods = new Set(plan.tasks.filter((t) => t.title.startsWith("Book office hours")).map((t) => t.module_code));
  const ohList = oh.filter((o) => ohMods.has(o.module_code) || upcoming.some((d) => d.course === o.module_code && daysLeft(d.due) <= 10));
  if (ohList.length) sections.push({ title: "Office hours worth booking", items: ohList.map((o) => `${o.module_code ?? ""} · ${esc(o.staff_name)}${o.times ? ` — ${esc(o.times)}` : ""}${o.location ? ` · ${esc(o.location)}` : ""}${o.booking_url ? ` · <a href="${esc(o.booking_url)}">book</a>` : ""}`) });

  // One practice question: prefer a lecture behind a recommended topic.
  const pool = weeks.filter((w) => w.seminarQuestions.length);
  const pref = pool.filter((w) => recs.some((r) => r.lectureId === w.id));
  const src = (pref.length ? pref : pool)[new Date().getDate() % Math.max(1, (pref.length ? pref : pool).length)];
  if (src) {
    const q = src.seminarQuestions[new Date().getDate() % src.seminarQuestions.length];
    sections.push({ title: "Practice question", items: [`<i>${src.course} · ${esc(src.title)}</i><br>${esc(q.question)}<br><a href="${origin}/?tab=Revise&lecture=${encodeURIComponent(src.id)}">Answer it on the board</a>`] });
  }

  const subject = `Study plan · ${fmt(new Date().toISOString(), { weekday: "long", day: "numeric", month: "long" })}${problems.length ? " · ⚠️ action needed" : ""}`;
  const html = `<div style="font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#18212b;max-width:620px">
<h2 style="color:#1f3a5f;margin:0 0 4px">Today</h2><p style="color:#5f6b7a;margin:0 0 12px">${origin ? `<a href="${origin}">Open your study board</a>` : ""}</p>
${sections.map((s) => `<h3 style="margin:18px 0 6px;font-size:16px">${s.title}</h3><ul style="padding-left:18px;margin:0">${s.items.map((i) => `<li style="margin:4px 0">${i.startsWith("<") || i.includes("<b>") ? i : esc(i)}</li>`).join("")}</ul>`).join("\n")}
<p style="color:#8a94a3;font-size:12px;margin-top:24px">Sent by your Study Board. Times are UK time.</p></div>`;
  const text = sections.map((s) => `${s.title.toUpperCase()}\n${s.items.map((i) => `- ${i.replace(/<br>/g, " ").replace(/<[^>]+>/g, "")}`).join("\n")}`).join("\n\n");
  return { subject, html, text };
}

export async function sendEmail(msg: { subject: string; html: string; text: string }, kind = "daily") {
  const cfg = emailConfig();
  if (!cfg.enabled) throw new Error("Email is off: set EMAIL_ENABLED=true after you approve the configuration.");
  if (!cfg.to) throw new Error("EMAIL_TO is not set.");
  if (!cfg.configured) throw new Error("No email provider configured (SMTP_USER/SMTP_PASS or RESEND_API_KEY).");
  try {
    if (cfg.provider === "resend") {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: cfg.from || "Study Board <onboarding@resend.dev>", to: [cfg.to], subject: msg.subject, html: msg.html, text: msg.text }),
      });
      if (!r.ok) throw new Error(`Resend returned ${r.status}`);
    } else {
      const nodemailer = (await import("nodemailer")).default;
      const port = Number(process.env.SMTP_PORT ?? 465);
      const t = nodemailer.createTransport({ host: process.env.SMTP_HOST ?? "smtp.gmail.com", port, secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
      await t.sendMail({ from: cfg.from, to: cfg.to, subject: msg.subject, html: msg.html, text: msg.text });
    }
    await db()`insert into email_log (kind, status) values (${kind}, 'sent')`;
  } catch (e) {
    await db()`insert into email_log (kind, status, error) values (${kind}, 'failed', ${errMsg(e)})`;
    await log("error", "email", `Sending failed: ${errMsg(e)}`);
    throw e;
  }
}

export async function sentToday(kind = "daily") {
  const [r] = await db()`select count(*)::int as n from email_log where kind = ${kind} and status = 'sent'
    and at > (date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London')`;
  return r.n > 0;
}
