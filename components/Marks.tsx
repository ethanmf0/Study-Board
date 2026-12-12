"use client";
import type { BoardData } from "@/lib/board";

// Official marks from Moodle only; nothing is estimated here. Estimates you enter live on the Assessments tab.
export default function Marks({ data }: { data: BoardData }) {
  const totals = data.grades.filter((g) => (g.item ?? "Module total") === "Module total");
  const items = data.grades.filter((g) => g.item && g.item !== "Module total");
  const scored = totals.filter((g) => g.percent !== null);
  const avg = scored.length ? scored.reduce((s, g) => s + (g.percent ?? 0), 0) / scored.length : null;
  const mods = Array.from(new Set(items.map((g) => g.course)));
  return (
    <>
      <section className="card">
        <h3>Towards a First (70%+)</h3>
        {avg === null ? <p className="muted">No module totals released in Moodle yet.</p> : (
          <p>Simple average of module totals so far: <strong>{avg.toFixed(1)}%</strong>.{" "}
            {avg >= 70 ? "On track for a First." : `About ${(70 - avg).toFixed(1)} points short of 70%.`}
          </p>
        )}
        <p className="muted small">Official marks from Moodle only. Unweighted: UCL weights modules by credits and year, and first-year marks may not count towards classification. Check Portico for your official record.</p>
      </section>
      {totals.map((g) => (
        <section key={`t-${g.course}`} className="card row"><strong>{g.course}</strong><span>{g.grade || "—"}</span></section>
      ))}
      {mods.map((m) => (
        <section key={m} className="card">
          <h3>{m}</h3>
          {items.filter((g) => g.course === m).map((g, i) => (
            <div key={i} className="markrow">
              <div className="row"><span>{g.item}</span><strong>{g.grade}</strong></div>
              {g.weight && g.weight !== "-" && <p className="muted small">Weight (Moodle): {g.weight}</p>}
              {g.feedback && <details><summary>Feedback</summary><p className="pre">{g.feedback}</p></details>}
            </div>
          ))}
        </section>
      ))}
      {!data.grades.length && <section className="card"><p className="muted">No marks released yet. Marks and feedback appear here after each Moodle sync.</p></section>}
    </>
  );
}
