"use client";
// App frame: sidebar on desktop, icon rail on tablet, bottom bar + menu sheet on phones.
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  LayoutDashboard, BarChart3, CalendarDays, ClipboardList, Presentation, GraduationCap, Grid3x3,
  BookOpen, Award, LayoutList, Settings, Search, Menu, Target, X, type LucideIcon,
} from "lucide-react";

export const TABS = ["Today", "Progress", "Week", "Assessments", "Study", "Lectures", "Revise", "Topics", "Readings", "Marks", "More"] as const;
export type Tab = (typeof TABS)[number];

const ICON: Record<Tab, LucideIcon> = {
  Today: LayoutDashboard, Progress: BarChart3, Week: CalendarDays, Assessments: ClipboardList, Study: Target, Lectures: Presentation,
  Revise: GraduationCap, Topics: Grid3x3, Readings: BookOpen, Marks: Award, More: LayoutList,
};
const GROUPS: { label: string; items: Tab[] }[] = [
  { label: "Menu", items: ["Today", "Progress", "Week", "Assessments"] },
  { label: "Study", items: ["Study", "Lectures", "Revise", "Topics", "Readings"] },
  { label: "Record", items: ["Marks", "More"] },
];
const BOTTOM: Tab[] = ["Today", "Study", "Progress", "Topics"];

export function Logo() {
  return <span className="logo" aria-hidden><svg viewBox="0 0 40 40" width="18" height="18" fill="currentColor"><rect width="18" height="18" rx="5" opacity=".6" /><rect x="22" width="18" height="18" rx="5" /><rect y="22" width="18" height="18" rx="5" opacity=".32" /><rect x="22" y="22" width="18" height="18" rx="5" opacity=".6" /></svg></span>;
}

/** active: current tab ("Settings" on the settings page). onSelect missing = navigate to the board. */
export default function Shell({ active, onSelect, status, children }: {
  active: Tab | "Settings"; onSelect?: (t: Tab) => void; status?: ReactNode; children: ReactNode;
}) {
  const [q, setQ] = useState("");
  const [sheet, setSheet] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); search.current?.focus(); }
      if (e.key === "Escape") setSheet(false);
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  const go = (t: Tab) => {
    setSheet(false); setQ("");
    if (onSelect) onSelect(t); else location.href = `/?tab=${t}`;
  };
  const match = (t: Tab) => !q || t.toLowerCase().includes(q.trim().toLowerCase());
  const Item = ({ t }: { t: Tab }) => {
    const I = ICON[t];
    return (
      <button type="button" className={`nav-item${t === active ? " on" : ""}`} onClick={() => go(t)} title={t} aria-current={t === active ? "page" : undefined}>
        <I size={18} strokeWidth={1.8} /><span>{t}</span>
      </button>
    );
  };

  return (
    <div className="shell">
      <aside className="side">
        <a className="side-brand" href="/" onClick={(e) => { if (onSelect) { e.preventDefault(); go("Today"); } }}>
          <Logo /><span>Study Board</span>
        </a>
        <label className="side-search">
          <Search size={15} />
          <input ref={search} value={q} placeholder="Jump to…" onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { const t = TABS.find(match); if (t) go(t); } }} />
          <kbd>⌘K</kbd>
        </label>
        <div className="side-scroll">
          {GROUPS.map((g) => {
            const items = g.items.filter(match);
            return items.length ? (
              <div key={g.label} className="side-group">
                <p className="side-label">{g.label}</p>
                {items.map((t) => <Item key={t} t={t} />)}
              </div>
            ) : null;
          })}
          <div className="side-group">
            <a href="/settings" className={`nav-item${active === "Settings" ? " on" : ""}`} title="Settings"><Settings size={18} strokeWidth={1.8} /><span>Settings</span></a>
          </div>
        </div>
        <div className="side-foot">
          <span className="avatar">UCL</span>
          <div className="side-foot-text"><b>BSc SSDS · Year 1</b><span>{status ?? "2026/27"}</span></div>
        </div>
      </aside>

      <div className="content">{children}</div>

      <nav className="bottombar" aria-label="Sections">
        {BOTTOM.map((t) => {
          const I = ICON[t];
          return (
            <button key={t} type="button" className={t === active ? "on" : ""} onClick={() => go(t)}>
              <I size={20} strokeWidth={1.8} /><span>{t}</span>
            </button>
          );
        })}
        <button type="button" className={!BOTTOM.includes(active as Tab) ? "on" : ""} onClick={() => setSheet(true)}>
          <Menu size={20} strokeWidth={1.8} /><span>Menu</span>
        </button>
      </nav>

      {sheet && (
        <div className="sheet-bg" onClick={() => setSheet(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="All sections">
            <div className="row"><b>All sections</b><button type="button" className="iconbtn" onClick={() => setSheet(false)} aria-label="Close"><X size={16} /></button></div>
            <div className="sheet-grid">
              {TABS.map((t) => { const I = ICON[t]; return (
                <button key={t} type="button" className={t === active ? "on" : ""} onClick={() => go(t)}><I size={20} strokeWidth={1.8} /><span>{t}</span></button>
              ); })}
              <a href="/settings" className={active === "Settings" ? "on" : ""}><Settings size={20} strokeWidth={1.8} /><span>Settings</span></a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
