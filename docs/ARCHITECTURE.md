# Architecture

## Overview

```
                 ┌──────────── Vercel (Next.js 15, App Router) ─────────────┐
 Browser/phone ──┤ middleware.ts  passcode cookie · sbk_ API key · CRON_SECRET│
 (PWA)           │ app/page.tsx + components/*  (Today, Week, Assessments,   │
                 │   Progress, Lectures, Revise, Topics, Readings, Marks, More)│
 Claude (MCP) ───┤ app/mcp  (OAuth 2.1 + PKCE, read + write tools)           │
                 │ app/api/*  JSON API used by the UI and automations         │
 Vercel Cron ────┤ app/api/cron/tick → lib/automation.ts runTick()           │
 GitHub Actions ─┘                                                            │
                 └───────┬───────────────┬──────────────────┬───────────────┘
                         │               │                  │
                  PostgreSQL       UCL Moodle WS       SMTP (Gmail)
                  (Supabase/Neon)  + timetable ICS     (daily email)
                                   + Google Sheets API (topic sheet, service account)
```

The app is one Next.js deployment. All state lives in Postgres. Without `DATABASE_URL` it falls back to the original's
stateless "live" mode (Moodle read on every page load, progress in the browser), so nothing breaks before setup.

## Modules (code map)

| Area | Files |
| --- | --- |
| Auth | `middleware.ts`, `lib/auth.ts` (HMAC from `BOARD_PASSCODE`: cookie, `sbk_` API key, signed OAuth tokens), `lib/oauth.ts`, `app/oauth/*` |
| Database | `db/migrations/*.sql`, `scripts/migrate.mjs` (runs in `vercel-build`), `lib/db.ts` |
| Moodle | `lib/moodle.ts` (typed WS client, timeouts, error codes), `lib/sync/moodle-sync.ts`, `lib/sync/classify.ts` |
| Timetable | `lib/ics.ts`, `lib/sync/timetable-sync.ts` |
| Topic sheet | `lib/sheet.ts` (service-account sign-in, tab parsing), `lib/sync/sheet-sync.ts`, `app/api/subtopics`, `components/Heatmap.tsx` |
| Progress charts | `app/api/progress`, `components/Progress.tsx` |
| Board data | `lib/board-db.ts` (DB mode), `lib/board.ts` (live mode + shared types), `lib/sample.ts` (labelled sample data) |
| Notes | `lib/notes/parse.ts` (format + quality gate), `lib/notes/save.ts`, `lib/revision.ts` (repo notes + DB notes) |
| Note standard | `lib/ai/prompts.ts` (served to Claude by the `note_instructions` MCP tool) |
| Learning | `lib/mastery.ts` (levels, attempts, suggestions, recommendations), `lib/planner.ts` (pure), `lib/plan-db.ts` |
| Email | `lib/email.ts` |
| Automation | `lib/automation.ts`, `app/api/cron/tick`, `vercel.json`, `.github/workflows/tick.yml` |
| MCP | `app/mcp/route.ts`, `lib/mcp-tools.ts` |
| Logging | `lib/log.ts` (`redact()` removes tokens, keys, passcodes and bearer values before console or DB) |

## Data model (db/migrations/001_init.sql)

- `modules` (only SOCS0030, MATH0045, POLS0007, SOCS0024), `sections`, `resources` (one row per Moodle file or link; `moodle_key = cm:<cmid>:<filename>`; `first_seen`, `last_seen`, `changed_at`, `removed_at`; category lecture/worksheet/solution/reading/assessment/admin/recording/other; teaching week).
- `lectures`: inventory built from resources (`<MODULE>-lecture-N`, `-week-N` or `-item-<slug>`), with generation status pending/queued/done/failed/skipped, the batch id, attempts, and `source_changed_at` when the slides change after the notes were written.
- `revision_notes`: parsed note JSON + original Markdown + source (ai-batch, mcp, repo, manual) + model.
- `topics` (topic → subtopic → objective) with `status`, `theory_mastery`, `problem_mastery`; `mastery_events` (every change, with source); `attempts` (quiz/question/flashcard/worksheet answers); `weaknesses` (weakness bank, de-duplicated with counts).
- `assessments`: `source` moodle|manual, `due_status` confirmed|manual|estimated, `previous_due_at` and `due_changed_at` (change detection), `weighting` (null = unknown), `overrides` (fields you edited are never overwritten by sync), status, mark, `mark_source`, feedback.
- `readings` (status to_read/reading/done/skipped, AI or manual summary), `grades`, `announcements`, `timetable_events`, `commitments`, `office_hours`, `plan_tasks` (per day; `auto_key` for generated tasks). (`voice_notes` and `ai_jobs` exist in the schema but are unused.)
- `subtopics` (003): the student's 1-5 self-ratings mirrored from the Google Sheet; each sync replaces a module's rows with the sheet's (an empty tab never wipes them). `subtopic_history` records every level change.
- Operations: `sync_runs` (stats, changes, errors), `email_log`, `app_log`, `settings`.

Nothing is hard-deleted by sync: files and assessments that disappear from Moodle get `removed_at`.

## Moodle sync (lib/sync/moodle-sync.ts)

1. `core_webservice_get_site_info`: identity and the list of functions the token may call. Missing functions are recorded and shown; their part of the sync is skipped, never faked.
2. `core_enrol_get_users_courses`: only courses whose shortname/fullname contains one of the four module codes (latest instance if several).
3. `core_course_get_contents`: sections, files and links → `resources`, `readings`; change detection by file size and timestamp; lecture inventory rebuilt.
4. `mod_assign_get_assignments` + `mod_assign_get_submission_status`: deadlines, submission state, released marks and feedback.
5. `mod_quiz_get_quizzes_by_courses`, `core_calendar_get_action_events_by_timesort`, `core_calendar_get_calendar_events` (only course events whose names say exam/test/assessment/deadline…).
6. `gradereport_overview_get_course_grades`, `gradereport_user_get_grade_items`: marks stored only when released.
7. `mod_forum_get_forums_by_courses` + `mod_forum_get_forum_discussions`: announcements.

Every run writes a `sync_runs` row with a change list (new lecture, file updated, removed, deadline changed, mark released, new assessment, announcement), shown in Settings and in the daily email.

## Automation (no Claude session needed)

`runTick()` is idempotent; each step runs only when due:

| Step | When |
| --- | --- |
| moodle | `MOODLE_TOKEN` set and last success ≥ `SYNC_INTERVAL_HOURS` (6) ago, and no attempt in the last hour |
| timetable | ICS set, same interval |
| sheet | `GOOGLE_SERVICE_ACCOUNT_JSON` and `SUBTOPIC_SHEET_ID` set, last read ≥ ~1 hour ago |
| plan | after 04:00 London: generate today's plan (keeps your own tasks and ticks) |
| email | `EMAIL_ENABLED=true`, recipient set, after `EMAIL_TIME`, once a day |

Callers: four daily Vercel crons (`vercel.json`, Hobby allows one run per day per cron, timing within the hour) and an optional hourly GitHub Actions workflow. Either alone works; both together are harmless.

## Lecture notes (free)

There are no paid API calls. Notes and reading summaries are written by Claude through the MCP connector
(on the student's Claude plan): `note_instructions` gives the personalised standard (`lib/ai/prompts.ts`),
`lecture_inventory` the backlog, `read_lecture_file` the slide text, and `save_lecture_note` validates
(`lib/notes/parse.ts`) and stores the note, creates topics and marks the lecture done. Practice answers are
self-marked on the board after the student commits an answer; detailed feedback on working is available by asking
Claude through the connector.

## Security

- Every page and `/api/*` route requires the passcode cookie or the `sbk_` API key; `/api/cron/*` also accepts `CRON_SECRET`. Production refuses to serve if `BOARD_PASSCODE` is unset.
- MCP uses OAuth 2.1 with PKCE; write tools are marked `readOnlyHint: false` so Claude asks before using them.
- The Moodle token never reaches the browser: files are proxied by `/api/file`.
- Secrets live only in Vercel / GitHub secrets. `lib/log.ts` redacts tokens before logging; `/api/status` reports only whether each secret is set.
- Headers: `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, `X-Frame-Options: SAMEORIGIN` (same-origin PDF preview only), `nosniff`.
- Database: connection string only in Vercel. On Supabase, migration 002 enables row-level security on every table (no policies) and revokes `anon`/`authenticated`, so the auto-generated Supabase API exposes nothing.

## Tests

- `npm test`: unit tests (classification, week/lecture parsing, grouping, note parser and quality gate, planner and London time, mastery suggestions, ICS, redaction, module mapping).
- `TEST_DATABASE_URL=… npm run test:integration`: a fake Moodle web service (clearly labelled fixtures) + a throwaway Postgres; checks module filtering, classification, missing-function handling, change detection, overrides, soft removal, note saving → topics, mastery never auto-changing, plan idempotency and MCP tools.

## Study pages

`Study` has one page per subtopic from the topic sheet: a short explanation, practice questions, the matching slide pages and the matching parts of the student's own notes.

- **File text**: `lib/sync/text-sync.ts` reads each Moodle PDF, PPTX and DOCX (up to 30 MB) into `study_pages`, one row per page. It runs at the end of every automation tick and whenever Study is opened with files still unread. Changed files are read again.
- **Notes**: `lib/sync/notes-sync.ts` copies one Google Doc per module, split by tab and heading. Links are set in Settings. The docs must be shared with the service account as Viewer, and the Google Docs API must be on in the same Google Cloud project as the topic sheet.
- **Matching** is Postgres full-text search on the subtopic's name and description, favouring the same teaching week and lecture slides (`lib/study.ts`).
- **Questions** live in `practice_questions` and explanations in `subtopic_guides`. They are loaded with the SQL function `import_practice(text)`, whose format is described in `db/migrations/004_study.sql`. Do not commit them: this repository is public.
- **Answers** are stored in `attempts` with `item_ref = 'bank:<question id>'`. They never change the student's own ratings.
