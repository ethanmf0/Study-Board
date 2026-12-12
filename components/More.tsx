"use client";
import { useCallback, useEffect, useState } from "react";
import type { BoardData } from "@/lib/board";
import { api, MODULE_NAMES } from "./api";
import VoiceNote from "./VoiceNote";

type OH = { id: number; module_code: string | null; staff_name: string; role: string | null; email: string | null; location: string | null; times: string | null; booking_url: string | null; notes: string | null };
type C = { id: number; title: string; weekday: number | null; on_date: string | null; start_time: string; end_time: string; location: string | null; active: boolean };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function More({ data }: { data: BoardData }) {
  return (
    <>
      <VoiceNote label="Voice notes" db showModulePicker />
      <OfficeHours />
      <Commitments />
      {!!data.announcements?.length && (
        <section className="card">
          <h3>Moodle announcements</h3>
          {data.announcements.map((a, i) => (
            <p key={i} className="small note">{a.course} · {a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.subject}</a> : a.subject}{a.posted && <span className="muted"> · {new Date(a.posted).toLocaleDateString("en-GB")}</span>}</p>
          ))}
        </section>
      )}
      <section className="card"><p className="small"><a href="/settings">Settings, sync status and automation →</a></p></section>
    </>
  );
}

function OfficeHours() {
  const [list, setList] = useState<OH[]>([]);
  const [form, setForm] = useState<Partial<OH> | null>(null);
  const load = useCallback(() => api<OH[]>("/api/items/office_hours").then(setList).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    if (!form?.staff_name) return;
    await api("/api/items/office_hours", { method: form.id ? "PATCH" : "POST", json: form });
    setForm(null); load();
  };
  const f = (k: keyof OH) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <section className="card">
      <div className="row"><h3>Office hours &amp; contacts</h3><button className="ghost" onClick={() => setForm(form ? null : { module_code: "MATH0045" })}>{form ? "Cancel" : "+ Add"}</button></div>
      {form && (
        <div className="form">
          <label>Module <select value={form.module_code ?? ""} onChange={f("module_code")}>{Object.keys(MODULE_NAMES).map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>Name <input value={form.staff_name ?? ""} onChange={f("staff_name")} /></label>
          <label>Role <input value={form.role ?? ""} onChange={f("role")} placeholder="Lecturer, PGTA, tutor…" /></label>
          <label>Times <input value={form.times ?? ""} onChange={f("times")} placeholder="e.g. Tue 14:00–15:00" /></label>
          <label>Location <input value={form.location ?? ""} onChange={f("location")} /></label>
          <label>Email <input value={form.email ?? ""} onChange={f("email")} /></label>
          <label>Booking link <input value={form.booking_url ?? ""} onChange={f("booking_url")} /></label>
          <label>Notes <input value={form.notes ?? ""} onChange={f("notes")} /></label>
          <button className="rec" onClick={save}>Save</button>
        </div>
      )}
      {list.map((o) => (
        <div key={o.id} className="note small">
          <strong>{o.staff_name}</strong>{o.role && ` (${o.role})`} · {o.module_code}<br />
          {o.times && <>{o.times} </>}{o.location && <span className="muted">· {o.location}</span>}
          {o.email && <> · <a href={`mailto:${o.email}`}>email</a></>}{o.booking_url && <> · <a href={o.booking_url} target="_blank" rel="noreferrer">book</a></>}
          {o.notes && <p className="muted">{o.notes}</p>}
          <button className="linkbtn" onClick={() => setForm(o)}>Edit</button> <button className="linkbtn" onClick={async () => { await api(`/api/items/office_hours?id=${o.id}`, { method: "DELETE" }); load(); }}>Delete</button>
        </div>
      ))}
      {!list.length && !form && <p className="muted small">Add office hours from module handbooks; the planner suggests them when you have open questions in the weakness bank.</p>}
    </section>
  );
}

function Commitments() {
  const [list, setList] = useState<C[]>([]);
  const [form, setForm] = useState<{ title: string; weekday: string; start_time: string; end_time: string; location: string } | null>(null);
  const load = useCallback(() => api<C[]>("/api/items/commitments").then(setList).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const f = (k: string) => (e: { target: { value: string } }) => setForm({ ...form!, [k]: e.target.value });
  return (
    <section className="card">
      <div className="row"><h3>Regular commitments</h3><button className="ghost" onClick={() => setForm(form ? null : { title: "", weekday: "1", start_time: "18:00", end_time: "19:00", location: "" })}>{form ? "Cancel" : "+ Add"}</button></div>
      <p className="muted small">Work, sport, societies: the daily plan won&apos;t schedule study over these.</p>
      {form && (
        <div className="form">
          <label>What <input value={form.title} onChange={f("title")} /></label>
          <label>Day <select value={form.weekday} onChange={f("weekday")}>{WD.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
          <label>From <input type="time" value={form.start_time} onChange={f("start_time")} /></label>
          <label>To <input type="time" value={form.end_time} onChange={f("end_time")} /></label>
          <label>Where <input value={form.location} onChange={f("location")} /></label>
          <button className="rec" onClick={async () => { if (!form.title) return; await api("/api/items/commitments", { method: "POST", json: { ...form, weekday: Number(form.weekday) } }); setForm(null); load(); }}>Save</button>
        </div>
      )}
      {list.map((c) => (
        <div key={c.id} className="row small note">
          <span>{c.weekday !== null ? WD[c.weekday] : c.on_date} {c.start_time}–{c.end_time} · <strong>{c.title}</strong>{c.location && <span className="muted"> · {c.location}</span>}</span>
          <button className="linkbtn" onClick={async () => { await api(`/api/items/commitments?id=${c.id}`, { method: "DELETE" }); load(); }}>Delete</button>
        </div>
      ))}
    </section>
  );
}
