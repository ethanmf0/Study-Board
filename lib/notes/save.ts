// Store a lecture/reading note: parse → validate → revision_notes, topics, lecture inventory.
import { db } from "../db";
import { parseNote, validateNote, type ParsedNote, type Validation } from "./parse";
import { MODULES } from "../student-profile";

export async function fileLinks(module: string): Promise<Record<string, string>> {
  const rows = await db()`select filename, fileurl from resources where module_code = ${module} and fileurl is not null and filename <> ''`;
  const out: Record<string, string> = {};
  for (const r of rows) out[r.filename] ??= r.fileurl;
  return out;
}

export type SaveResult = { ok: boolean; id?: string; validation: Validation; topicsAdded?: number };

export async function saveNote(markdown: string, source: "ai-batch" | "mcp" | "manual" | "repo", opts: { model?: string; lectureId?: string; strict?: boolean; minNotesChars?: number } = {}): Promise<SaveResult> {
  const sql = db();
  const moduleGuess = markdown.match(/^course:\s*(\S+)/m)?.[1]?.toUpperCase() ?? "";
  let note: ParsedNote;
  try {
    note = parseNote(markdown, moduleGuess ? await fileLinks(moduleGuess) : {});
  } catch (e) {
    return { ok: false, validation: { ok: false, problems: [e instanceof Error ? e.message : String(e)], warnings: [] } };
  }
  if (!MODULES.some((m) => m.code === note.course)) {
    return { ok: false, validation: { ok: false, problems: [`course must be one of ${MODULES.map((m) => m.code).join(", ")}`], warnings: [] } };
  }
  if (opts.lectureId && note.id !== opts.lectureId) note.id = opts.lectureId; // keep the inventory id authoritative
  const validation = validateNote(note, { minNotesChars: note.kind === "lecture" ? opts.minNotesChars : 1500 });
  if (!validation.ok && opts.strict !== false) return { ok: false, id: note.id, validation };

  if (source !== "repo" && !note.generated) note.generated = source === "manual" ? "Written by hand" : `AI-generated${opts.model ? ` (${opts.model})` : ""} on ${new Date().toISOString().slice(0, 10)}`;
  const { topics, ...data } = note;
  await sql`insert into revision_notes (id, module_code, data, markdown, source, model, updated_at)
    values (${note.id}, ${note.course}, ${sql.json({ ...data, topics } as never)}, ${markdown}, ${source}, ${opts.model ?? null}, now())
    on conflict (id) do update set module_code = excluded.module_code, data = excluded.data, markdown = excluded.markdown,
      source = excluded.source, model = excluded.model, updated_at = now()`;

  const weekNo = Number(note.week.match(/\d+/)?.[0] ?? NaN);
  const quantitative = MODULES.find((m) => m.code === note.course)?.quantitative ?? false;
  let added = 0;
  for (const [i, t] of topics.entries()) {
    const [parent] = await sql`insert into topics (module_code, lecture_id, week, kind, name, sort, quantitative, source)
      values (${note.course}, ${note.id}, ${Number.isFinite(weekNo) ? weekNo : null}, 'topic', ${t.name}, ${i}, ${quantitative}, ${source})
      on conflict (module_code, coalesce(parent_id, 0), lower(name)) do update set lecture_id = coalesce(topics.lecture_id, excluded.lecture_id), updated_at = now()
      returning id, (xmax = 0) as inserted`;
    if (parent.inserted) added++;
    for (const [j, s] of t.subtopics.entries()) {
      const [r] = await sql`insert into topics (module_code, parent_id, lecture_id, week, kind, name, sort, quantitative, source)
        values (${note.course}, ${parent.id}, ${note.id}, ${Number.isFinite(weekNo) ? weekNo : null}, 'subtopic', ${s}, ${j}, ${quantitative}, ${source})
        on conflict (module_code, coalesce(parent_id, 0), lower(name)) do nothing returning id`;
      if (r) added++;
    }
  }
  await sql`update lectures set status = 'done', generated_at = now(), last_error = null, source_changed_at = null, updated_at = now()
    where id = ${note.id}`;
  return { ok: true, id: note.id, validation, topicsAdded: added };
}
