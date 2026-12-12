// Minimal iCalendar (.ics) reader for timetable feeds.
export type CalEvent = {
  uid: string;
  start: Date;
  end: Date;
  summary: string;
  location: string;
  description: string;
};

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function unescape(v: string): string {
  return v.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

// Offset in minutes of a time zone at a given UTC instant.
function tzOffset(tz: string, utc: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(utc);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return (asUtc - utc.getTime()) / 60000;
}

function parseDate(value: string, params: string): Date {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return new Date(NaN);
  const [, y, mo, d, h = "0", mi = "0", s = "0", z] = m;
  const naive = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (z) return new Date(naive);
  const tz = params.match(/TZID=([^;:]+)/)?.[1] ?? process.env.TZ_NAME ?? "Europe/London";
  try {
    const guess = new Date(naive);
    return new Date(naive - tzOffset(tz, guess) * 60000);
  } catch {
    return new Date(naive);
  }
}

export function parseIcs(text: string): CalEvent[] {
  const events: CalEvent[] = [];
  let cur: Record<string, { v: string; p: string }> | null = null;
  for (const line of unfold(text)) {
    if (line === "BEGIN:VEVENT") cur = {};
    else if (line === "END:VEVENT" && cur) {
      if (cur.DTSTART) {
        const start = parseDate(cur.DTSTART.v, cur.DTSTART.p);
        const end = cur.DTEND ? parseDate(cur.DTEND.v, cur.DTEND.p) : start;
        events.push({
          uid: cur.UID?.v ?? `${cur.DTSTART.v}|${cur.SUMMARY?.v ?? ""}`,
          start, end,
          summary: unescape(cur.SUMMARY?.v ?? ""),
          location: unescape(cur.LOCATION?.v ?? ""),
          description: unescape(cur.DESCRIPTION?.v ?? ""),
        });
      }
      cur = null;
    } else if (cur) {
      const idx = line.indexOf(":");
      if (idx < 0) continue;
      const head = line.slice(0, idx);
      const [name, ...rest] = head.split(";");
      cur[name.toUpperCase()] = { v: line.slice(idx + 1), p: rest.join(";") };
    }
  }
  return events.filter((e) => !isNaN(e.start.getTime())).sort((a, b) => +a.start - +b.start);
}

export async function fetchTimetable(): Promise<CalEvent[] | null> {
  const url = process.env.TIMETABLE_ICS_URL?.trim();
  if (!url) return null;
  const res = await fetch(url.replace(/^webcal:/, "https:"), { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Timetable feed returned ${res.status}`);
  return parseIcs(await res.text());
}
