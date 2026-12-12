"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { MODULE_NAMES } from "./api";

type Saved = { id: number; at: string; module_code: string | null; lecture_id: string | null; title: string | null; transcript: string; has_audio: boolean };
type Local = { at: string; text: string };
const KEY = "sb_voice_notes";

// Personal voice notes. The browser transcribes speech (Chrome/Edge/Safari); the recording itself is kept too.
// With the database: audio + transcript are saved to the board (any device). Without: transcript stays on this device.
// These are YOUR notes, never official lecture content.
export default function VoiceNote({ label = "Voice note", lectureId, module, db = false, showModulePicker = false }:
  { label?: string; lectureId?: string; module?: string; db?: boolean; showModulePicker?: boolean }) {
  const [local, setLocal] = useState<Local[]>([]);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState("");
  const [canSpeech, setCanSpeech] = useState(true);
  const [mod, setMod] = useState(module ?? "");
  const [msg, setMsg] = useState("");
  const rec = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const media = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const started = useRef(0);
  const draftRef = useRef("");

  const load = useCallback(() => {
    if (!db) return;
    fetch(`/api/voice${lectureId ? `?lecture=${encodeURIComponent(lectureId)}` : ""}`).then((r) => r.json()).then((d) => Array.isArray(d) && setSaved(d)).catch(() => {});
  }, [db, lectureId]);

  useEffect(() => {
    setLocal(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
    load();
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!SR) { setCanSpeech(false); return; }
    const r = new SR();
    r.lang = "en-GB"; r.continuous = true; r.interimResults = true;
    r.onresult = (e: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      setDraft(text); draftRef.current = text;
    };
    rec.current = r;
  }, [load]);

  const upload = async (blob: Blob | null, transcript: string, seconds: number) => {
    const f = new FormData();
    if (blob && blob.size) f.append("audio", blob, "note.webm");
    f.append("transcript", transcript);
    if (mod) f.append("module_code", mod);
    if (lectureId) f.append("lecture_id", lectureId);
    f.append("duration_s", String(Math.round(seconds)));
    const r = await fetch("/api/voice", { method: "POST", body: f });
    setMsg(r.ok ? "Saved." : (await r.json().catch(() => ({}))).error ?? "Could not save.");
    load();
  };

  const start = async () => {
    setDraft(""); draftRef.current = ""; setMsg("");
    if (db && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mr = new MediaRecorder(stream);
        chunks.current = [];
        mr.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
        mr.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks.current, { type: mr.mimeType || "audio/webm" });
          upload(blob, draftRef.current.trim(), (Date.now() - started.current) / 1000);
        };
        media.current = mr;
        mr.start();
      } catch { setMsg("Microphone not available; transcript only."); }
    }
    started.current = Date.now();
    try { rec.current?.start(); } catch { /* already running */ }
    setListening(true);
  };

  const stop = () => {
    rec.current?.stop();
    setListening(false);
    if (media.current && media.current.state !== "inactive") { media.current.stop(); media.current = null; return; }
    const text = draftRef.current.trim();
    if (!text) return;
    if (db) upload(null, text, (Date.now() - started.current) / 1000);
    else { const list = [{ at: new Date().toISOString(), text }, ...local].slice(0, 100); setLocal(list); localStorage.setItem(KEY, JSON.stringify(list)); }
    setDraft("");
  };

  const uploadFile = async (file: File) => { setMsg("Uploading…"); await upload(file, "", 0); };
  const del = async (id: number) => { await fetch(`/api/voice?id=${id}`, { method: "DELETE" }); load(); };

  return (
    <section className="card">
      <div className="row">
        <h3>{label}</h3>
        {(canSpeech || db)
          ? <button className={listening ? "rec on" : "rec"} onClick={listening ? stop : start}>{listening ? "Stop & save" : "● Record"}</button>
          : <span className="muted small">Voice not supported in this browser</span>}
      </div>
      {showModulePicker && (
        <select value={mod} onChange={(e) => setMod(e.target.value)}><option value="">No module</option>{Object.keys(MODULE_NAMES).map((m) => <option key={m}>{m}</option>)}</select>
      )}
      {db && <label className="small muted"> or upload audio <input type="file" accept="audio/*" onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0])} /></label>}
      {!canSpeech && db && <p className="muted small">This browser can&apos;t transcribe; the recording is still saved.</p>}
      {draft && <p className="draft">{draft}</p>}
      {msg && <p className="muted small">{msg}</p>}
      {db ? saved.slice(0, lectureId ? 10 : 20).map((n) => (
        <div key={n.id} className="note">
          <span className="muted small">{new Date(n.at).toLocaleString("en-GB")}{n.module_code ? ` · ${n.module_code}` : ""}{n.lecture_id && !lectureId ? ` · ${n.lecture_id}` : ""} · personal note</span>
          {n.transcript && <p>{n.transcript}</p>}
          {n.has_audio && <audio controls preload="none" src={`/api/voice?audio=${n.id}`} />}
          <button className="linkbtn small" onClick={() => del(n.id)}>Delete</button>
        </div>
      )) : local.slice(0, 5).map((n) => (
        <p key={n.at} className="note"><span className="muted">{new Date(n.at).toLocaleString("en-GB")}</span><br />{n.text}</p>
      ))}
    </section>
  );
}
