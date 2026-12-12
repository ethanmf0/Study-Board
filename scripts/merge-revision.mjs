// Merge data/revision/*.json (one file per lecture) into data/revision.json at build time.
import { readdirSync, readFileSync, writeFileSync } from "fs";
const dir = new URL("../data/revision/", import.meta.url);
const weeks = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => {
  const w = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
  for (const k of ["id", "course", "week", "title", "summary", "flashcards", "quiz"]) if (!(k in w)) throw new Error(`${f}: missing ${k}`);
  w.quiz.forEach((q, i) => { if (!(q.answer >= 0 && q.answer < q.options.length)) throw new Error(`${f}: bad quiz answer ${i}`); });
  return w;
});
writeFileSync(new URL("../data/revision.json", import.meta.url), JSON.stringify(weeks));
console.log(`revision: ${weeks.length} lectures merged`);
