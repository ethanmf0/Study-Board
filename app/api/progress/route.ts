import { db } from "@/lib/db";
import { handle, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

// Aggregates for the Progress tab. Read-only; all numbers come straight from the database.
export const GET = handle(async () => {
  const sql = db();
  const [lectures, mastery, activity, weeks, grades, plan] = await Promise.all([
    sql`select l.module_code as module, count(*)::int as total,
          count(*) filter (where exists (select 1 from revision_notes n where n.id = l.id))::int as with_notes
        from lectures l where l.status <> 'skipped' group by 1 order by 1`,
    sql`select module_code as module, status as level, count(*)::int as n from topics where kind <> 'objective' group by 1, 2`,
    sql`select to_char((at at time zone 'Europe/London')::date, 'YYYY-MM-DD') as day, count(*)::int as total,
          count(*) filter (where correct)::int as correct, count(*) filter (where correct is not null)::int as marked
        from attempts where at > now() - interval '28 days' group by 1 order by 1`,
    sql`select to_char(date_trunc('week', due_at at time zone 'Europe/London'), 'YYYY-MM-DD') as week, count(*)::int as n,
          count(*) filter (where kind in ('exam','test'))::int as exams
        from assessments where removed_at is null and due_at >= date_trunc('week', now()) and due_at < now() + interval '10 weeks'
        group by 1 order by 1`,
    sql`select module_code as module, item_name as item, grade, percent::float as percent, weight, graded_at
        from grades where not is_course_total and percent is not null order by graded_at nulls last, id`,
    sql`select to_char(day, 'YYYY-MM-DD') as day, count(*) filter (where status = 'done')::int as done, count(*)::int as total,
          coalesce(sum(minutes) filter (where status = 'done'), 0)::int as minutes
        from plan_tasks where day > current_date - 28 group by 1 order by 1`,
  ]);
  return ok({ lectures, mastery, activity, weeks, grades, plan });
});
