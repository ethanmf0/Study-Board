"use client";
import { useState } from "react";

export default function CopyField({ value, secret }: { value: string; secret?: boolean }) {
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);
  return (
    <div className="row">
      <p className="keybox" style={{ flex: 1 }}>{shown ? value : "•".repeat(24)}</p>
      {secret && <button className="ghost" onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</button>}
      <button className="rec" onClick={() => { navigator.clipboard.writeText(value); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}
