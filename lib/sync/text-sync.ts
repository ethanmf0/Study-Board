// Moodle files → searchable text, one row per page or slide. Runs at the end of each automation tick
// with whatever time is left, so a big backlog clears over a few runs. Diagrams are not text: the
// study pages link to the original page for those.
import { db } from "../db";
import { extractPages } from "../slides";
import { errMsg, log } from "../log";

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_ATTEMPTS = 3;

const pending = () => db()`from resources r left join resource_texts t on t.resource_id = r.id
  where r.removed_at is null and r.fileurl is not null and r.filename ~* '\\.(pdf|pptx|docx)$' and coalesce(r.filesize, 0) <= ${MAX_BYTES}
    and (t.resource_id is null or t.timemodified is distinct from r.timemodified or (t.error is not null and t.attempts < ${MAX_ATTEMPTS}))`;

export async function pendingTexts(): Promise<number> {
  const [r] = await db()`select count(*)::int as n ${pending()}`;
  return r.n;
}

// Postgres cannot store NUL characters, which some PDFs contain.
export const cleanText = (s: string) => s.replace(/\u0000/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "").trim();

/** One reader at a time, so an open tab and the scheduled run never store the same file twice. */
export async function syncTexts(deadline: number) {
  const sql = db();
  const [mine] = await sql`insert into settings (key, value) values ('text_lock', 'true') on conflict (key) do update set updated_at = now()
    where settings.updated_at < now() - interval '6 minutes' returning key`;
  if (!mine) return { read: 0, failed: 0, left: await pendingTexts() };
  try { return await readPending(deadline); }
  finally { await sql`delete from settings where key = 'text_lock'`; }
}

async function readPending(deadline: number) {
  const sql = db();
  const queue = [...await sql`select r.id, r.module_code, r.week, r.item_name, r.filename, r.fileurl, r.timemodified ${pending()}
    order by coalesce(t.attempts, 0), (r.module_code <> 'SOCS0030'), r.filesize nulls last`];
  const total = queue.length;
  let read = 0, failed = 0;
  const worker = async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      // Leave room for one slow file before the function's time limit.
      if (Date.now() > deadline - 20000) return;
      try {
        const pages = (await extractPages(r.fileurl, r.filename)).map(cleanText);
        await sql.begin(async (tx) => {
          await tx`delete from study_pages where resource_id = ${r.id}`;
          const rows = pages.map((body, i) => ({ module_code: r.module_code, source: "moodle", resource_id: r.id, title: r.item_name, url: r.fileurl, page: i + 1, week: r.week, body }))
            .filter((x) => x.body);
          for (let i = 0; i < rows.length; i += 200) await tx`insert into study_pages ${tx(rows.slice(i, i + 200))}`;
          await tx`insert into resource_texts (resource_id, timemodified, pages, chars, attempts, error)
            values (${r.id}, ${r.timemodified}, ${pages.length}, ${pages.reduce((a, p) => a + p.length, 0)}, 1, null)
            on conflict (resource_id) do update set timemodified = excluded.timemodified, pages = excluded.pages, chars = excluded.chars, attempts = 1, error = null, updated_at = now()`;
        });
        read++;
      } catch (e) {
        failed++;
        await sql`insert into resource_texts (resource_id, timemodified, attempts, error) values (${r.id}, ${r.timemodified}, 1, ${errMsg(e)})
          on conflict (resource_id) do update set timemodified = excluded.timemodified, attempts = resource_texts.attempts + 1, error = excluded.error, updated_at = now()`;
        await log("warn", "texts", `${r.filename}: ${errMsg(e)}`);
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return { read, failed, left: total - read - failed };
}
