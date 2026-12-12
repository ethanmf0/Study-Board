"use client";
import { useEffect, useRef, useState } from "react";

type Note = { at: string; text: string };
const KEY = "sb_voice_notes";

// Speech is turned into text by the phone's own browser; notes are kept on this device.
export default function VoiceNote({ label = "Voice note" }: { label?: string }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState("");
  const [supported, setSupported] = useState(true);
  const rec = useRef<any>(null);

  useEffect(() => {
    setNotes(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
    const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SR) { setSupported(false); return; }
    const r = new SR();
    r.lang = "en-GB"; r.continuous = true; r.interimResults = true;
    r.onresult = (e: any) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      setDraft(text);
    };
    r.onend = () => setListening(false);
    rec.current = r;
  }, []);

  const save = (list: Note[]) => { setNotes(list); localStorage.setItem(KEY, JSON.stringify(list)); };
  const toggle = () => {
    if (!rec.current) return;
    if (listening) {
      rec.current.stop();
      if (draft.trim()) save([{ at: new Date().toISOString(), text: draft.trim() }, ...notes].slice(0, 100));
      setDraft("");
    } else {
      setDraft(""); rec.current.start(); setListening(true);
    }
  };

  return (
    <section className="card">
      <div className="row">
        <h3>{label}</h3>
        {supported
          ? <button className={listening ? "rec on" : "rec"} onClick={toggle}>{listening ? "Stop & save" : "Speak"}</button>
          : <span className="muted">Voice not supported in this browser</span>}
      </div>
      {draft && <p className="draft">{draft}</p>}
      {notes.slice(0, 5).map((n) => (
        <p key={n.at} className="note"><span className="muted">{new Date(n.at).toLocaleString("en-GB")}</span><br />{n.text}</p>
      ))}
    </section>
  );
}
