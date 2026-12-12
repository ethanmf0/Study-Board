import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { recordAttempt, type AttemptIn } from "@/lib/mastery";
import { handle, ok, bad, body } from "@/lib/api";

export const dynamic = "force-dynamic";

// POST one attempt (quiz answer, self-marked question, flashcard rating). GET ?lecture= history.
export const POST = handle(async (req: NextRequest) => {
  const a = await body<AttemptIn>(req);
  if (!a.itemType || !a.itemRef) return bad("itemType and itemRef are required");
  return ok({ id: await recordAttempt(a) }, 201);
});

export const GET = handle(async (req: NextRequest) => {
  const lecture = req.nextUrl.searchParams.get("lecture");
  const sql = db();
  if (lecture) return ok(await sql`select * from attempts where lecture_id = ${lecture} order by at desc limit 200`);
  return ok(await sql`select lecture_id, item_type, count(*)::int as n, count(*) filter (where correct)::int as correct,
      count(*) filter (where correct is not null)::int as marked, max(at) as last
    from attempts group by lecture_id, item_type order by max(at) desc limit 200`);
});
