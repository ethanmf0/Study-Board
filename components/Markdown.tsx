import { Fragment, type ReactNode } from "react";
import katex from "katex";

// Small, safe Markdown renderer for notes: headings, lists, tables, quotes/callouts, code, bold, italics,
// links, <br>, and LaTeX maths ($…$ inline, $$…$$ display) rendered with KaTeX. No raw HTML is passed through.

function tex(src: string, display: boolean, key: number): ReactNode {
  const html = katex.renderToString(src, { displayMode: display, throwOnError: false, strict: "ignore", trust: false, output: "htmlAndMathml" });
  return display
    ? <div key={key} className="md-math" dangerouslySetInnerHTML={{ __html: html }} />
    : <span key={key} dangerouslySetInnerHTML={{ __html: html }} />;
}

const safeHref = (u: string) => (/^(https?:|\/|#|mailto:)/i.test(u) ? u : "#");

export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\$\$[^$]+\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|<br\s*\/?>|\*[^*\s][^*]*\*)/g;
  let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("$$")) out.push(tex(t.slice(2, -2), true, k++));
    else if (t.startsWith("$")) out.push(tex(t.slice(1, -1), false, k++));
    else if (t.startsWith("**")) out.push(<strong key={k++}>{inline(t.slice(2, -2))}</strong>);
    else if (t.startsWith("`")) out.push(<code key={k++}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) {
      const lm = t.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)!;
      out.push(<a key={k++} href={safeHref(lm[2])} target={lm[2].startsWith("http") ? "_blank" : undefined} rel="noreferrer">{lm[1]}</a>);
    } else if (t.startsWith("<br")) out.push(<br key={k++} />);
    else out.push(<em key={k++}>{inline(t.slice(1, -1))}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (/^\s*\$\$/.test(l)) {
      const buf: string[] = [l.replace(/^\s*\$\$/, "")];
      if (/\$\$\s*$/.test(buf[0]) && buf[0].trim() !== "") { blocks.push(tex(buf[0].replace(/\$\$\s*$/, ""), true, k++)); i++; continue; }
      i++;
      while (i < lines.length && !/\$\$\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
      if (i < lines.length) buf.push(lines[i].replace(/\$\$\s*$/, ""));
      i++;
      blocks.push(tex(buf.join("\n"), true, k++));
      continue;
    }
    const fence = l.match(/^```\s*(\w*)/);
    if (fence) {
      const code: string[] = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i++; }
      i++;
      blocks.push(<pre key={k++} className="md-code">{fence[1] && <span className="md-lang">{fence[1]}</span>}<code>{code.join("\n")}</code></pre>);
      continue;
    }
    if (/^>\s?/.test(l)) {
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { q.push(lines[i].replace(/^>\s?/, "")); i++; }
      const warn = /⚠️|misconception|mistake/i.test(q[0] ?? "");
      blocks.push(<blockquote key={k++} className={warn ? "md-note warn" : "md-note"}><Markdown text={q.join("\n")} /></blockquote>);
      continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(l)) { blocks.push(<hr key={k++} />); i++; continue; }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { const lvl = Math.min(4, h[1].length + 1); const T = `h${lvl}` as "h2" | "h3" | "h4"; blocks.push(<T key={k++} className="md-h">{inline(h[2])}</T>); i++; continue; }
    if (/^\s*\|/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim()));
        i++;
      }
      blocks.push(<div key={k++} className="md-table"><table><thead><tr>{rows[0].map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items: { depth: number; text: string }[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        const mm = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/)!;
        items.push({ depth: mm[1].length >= 2 ? 1 : 0, text: mm[3] }); i++;
      }
      const L = ordered ? "ol" : "ul";
      blocks.push(<L key={k++} className="md-list">{items.map((it, j) => <li key={j} className={it.depth ? "sub" : ""}>{inline(it.text)}</li>)}</L>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*\||\s*([-*]|\d+\.)\s|```|>|\s*\$\$)/.test(lines[i])) { para.push(lines[i]); i++; }
    if (!para.length) { blocks.push(<p key={k++}>{inline(lines[i])}</p>); i++; continue; }
    blocks.push(<p key={k++}>{inline(para.join(" "))}</p>);
  }
  return <div className="md">{blocks.map((b, j) => <Fragment key={j}>{b}</Fragment>)}</div>;
}
