import { NextRequest } from "next/server";
import { studyList, studyTopic, studyTest, studySearch } from "@/lib/study";
import { pendingTexts } from "@/lib/sync/text-sync";
import { handle, ok, bad } from "@/lib/api";

export const dynamic = "force-dynamic";

// GET /api/study                              every subtopic with practice progress
// GET /api/study?id=12                        one study page: guide, questions, slides, notes
// GET /api/study?test=SOCS0030&topic=&n=10    a mixed test
// GET /api/study?search=words&module=         search course files and notes
export const GET = handle(async (req: NextRequest) => {
  const p = req.nextUrl.searchParams;
  if (p.get("id")) return (await studyTopic(Number(p.get("id")) || 0).then((t) => (t ? ok(t) : bad("No such subtopic", 404))));
  if (p.get("test")) return ok(await studyTest(p.get("test")!, p.get("topic") || null, Number(p.get("n")) || 10));
  if (p.get("search")?.trim()) return ok(await studySearch(p.get("search")!.trim(), p.get("module") || null));
  return ok({ ...(await studyList()), unread: process.env.MOODLE_TOKEN?.trim() ? await pendingTexts() : 0 });
});
