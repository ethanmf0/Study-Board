# Implementation progress

Last updated: 12 December 2026. Branch: `claude/compassionate-ptolemy-i9p7zb`.

## Phases

| Phase | Status |
| --- | --- |
| 1. Audit original (read-only clone), remove previous owner's data and notes | Done (`docs/PROJECT_AUDIT.md`) |
| 2. Import foundation, personalise modules and student profile | Done |
| 3. Database schema + migrations | Done (`db/migrations/001_init.sql`) |
| 4. Moodle sync with change detection, timetable sync | Done, tested against a fixture Moodle server. **Not yet run against UCL** (needs your token) |
| 5. Lecture library (by module/week/type, preview, download, new/changed badges) | Done |
| 6. Lecture notes: written free by Claude via the connector (`note_instructions` → `save_lecture_note`), quality gate, topics | Done. Paid API pipeline removed at your request |
| 7. Topics, mastery (overall/theory/problem), weakness bank, suggestions, recommendations | Done |
| 8. Revise: flashcards with ratings, quiz recording, one-question-at-a-time practice with self-marking | Done |
| 9. Readings with status and summaries (written by Claude via the connector) | Done |
| 10. Assessments (confirmed / manual / estimated, overrides, change history), marks (official vs your estimates) | Done |
| 11. Daily planner (complete / postpone / drop / add / re-plan) | Done |
| 12. Daily email (preview, test, scheduled) | Done, **off** until you confirm address and provider |
| 13. Voice notes | Removed at your request |
| 14. MCP: 18 read tools + 9 authenticated write tools | Done |
| 14b. Supabase lockdown (RLS on, anon/authenticated revoked) | Done (migration 002) |
| 15. Automation: idempotent tick, Vercel crons, optional GitHub Actions | Done |
| 16. Tests: 23 unit, 4 integration (Postgres + fixture Moodle); mobile screenshots checked | Done |
| 17. Deployment | **Waiting for you** (Vercel project, database, secrets: `docs/SETUP.md`) |

## Current numbers

- Moodle: not connected (no token yet). Modules retrieved: 0 of 4. Lectures identified: 0. Lectures processed: 0. Backlog: unknown until the first sync.
- Paid services: none. Email: off until you add the Gmail app password. Hosting: not deployed.

## Known limitations

- UCL's permitted Moodle functions are unknown until a real token is used; missing ones are reported, not faked. Marks per item need `gradereport_user_get_grade_items`.
- Exam dates and weightings appear only if Moodle publishes them (assignment/quiz/calendar) or you enter them; nothing is estimated automatically. "Estimated" is only ever a status you choose.
- Vercel Hobby crons fire once a day each and somewhere within the scheduled hour; use the GitHub Actions workflow for hourly sync.
- Notes depend on slide text: `read_lecture_file` extracts text, so diagram-only slides lose detail. Every AI solution is labelled as not official.
- Single user by design (one passcode).
