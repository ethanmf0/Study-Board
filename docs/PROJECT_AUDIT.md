# Project audit: 8aaroo/study-board (reference implementation)

Audited: 12 December 2026, commit `f809494` of https://github.com/8aaroo/study-board (101 files, ~2,000 lines of TypeScript/TSX plus 4 helper scripts).
The original repository was cloned read-only into a scratch directory. Nothing was pushed to it.

## 1. What the original is

A small **Next.js 15 (App Router) + React 19** app deployed on **Vercel**, with:

- **No database.** Every page load calls Moodle live. Personal state (ticked to-dos, "revised" marks, voice notes) lives in the browser's `localStorage`, so it is per-device and lost when the browser data is cleared.
- **Notes stored in git.** Lecture notes are Markdown in `notes/<id>.md`, converted by `scripts/notes2json.py` to `data/revision/<id>.json`, merged at build time by `scripts/merge-revision.mjs` into `data/revision.json`, and bundled into the deployment. New notes need a commit and a redeploy.
- **Automation outside the app.** The "daily email" and "writes notes every morning" features are **not code in the repository**. `SETUP_PROMPT.md` step 7 tells Claude Code (web) to create a *Claude scheduled task* that fires into a cloud session each morning. That session fetches `/api/board`, writes the email with the **Gmail connector**, writes notes for up to 2 lectures, then commits and pushes. Vercel redeploys on push.
- **Single shared secret.** `BOARD_PASSCODE` derives everything (HMAC-SHA256): the session cookie, a static API key (`sbk_…`) and signed OAuth tokens for the MCP connector. Changing the passcode revokes everything.

## 2. Feature inventory

| Feature | Status in original | Where |
| --- | --- | --- |
| Passcode login, fail-closed in production | **Working** | `middleware.ts`, `app/api/login`, `lib/auth.ts` |
| Moodle client (mobile web service token, REST) | **Working** | `lib/moodle.ts` |
| Connect Moodle page (gets a token through the Moodle app's SSO launch flow, tests it, never stores it) | **Working** (manual copy into Vercel) | `components/ConnectMoodle.tsx`, `app/api/test-token` |
| Deadlines (assignments + calendar action events), start-by date (10 days before, moved to a study day), office-hours booking dates (14 and 7 days before) | **Working** | `lib/board.ts` |
| Timetable from private ICS feed, day and 14-day views, class type colouring | **Working** | `lib/ics.ts`, `components/Calendar.tsx` |
| "Readings" | **Partial**: any resource/url/page/book/folder changed in the last 14 days. No reading list, no authors, no status. | `lib/board.ts` |
| Marks | **Partial**: course totals from `gradereport_overview_get_course_grades` only; unweighted average; no item marks, no feedback | `lib/board.ts`, `Board.tsx` |
| Lecture library (all PDF/PPTX/DOCX per module and section, open/download through a server proxy so the token never reaches the browser, "download all") | **Working** | `lib/slides.ts`, `app/api/slides`, `app/api/file`, `components/Lectures.tsx` |
| Text extraction of PDF/PPTX/DOCX | **Working** (text only; diagrams lost) | `lib/slides.ts` (`unpdf`, `fflate`) |
| Revise tab: full notes (Markdown), summary, key ideas, flashcards, seminar questions with model answers, MCQ quiz, "listen" (speech synthesis), "revised" tick | **Working**, but quiz results and progress are not saved anywhere | `components/Revise.tsx`, `lib/revision.ts` |
| Markdown renderer | **Working**, no maths rendering (formulas are plain Unicode) | `components/Markdown.tsx` |
| Voice notes | **Partial**: browser speech-to-text only, stored in `localStorage`, no audio kept, not linked to modules | `components/VoiceNote.tsx` |
| MCP server (Streamable HTTP, JSON-RPC, OAuth 2.1 with PKCE and dynamic client registration, stateless signed tokens) | **Working**, read-only | `app/mcp/route.ts`, `app/oauth/*`, `lib/mcp-tools.ts` |
| MCP tools | `today_plan`, `deadlines`, `timetable`, `readings`, `marks`, `student_profile`, `revision`, `lecture_files`, `read_lecture_file` | `lib/mcp-tools.ts` |
| Script API for automation (`/api/board`, `/api/read`, `/api/file?part=N`) | **Working** | `app/api/*` |
| Settings page (connector URL, API key) | **Working** | `app/settings` |
| PWA manifest, noindex, no-referrer, frame-deny headers | **Working** | `app/manifest.ts`, `next.config.mjs` |
| Daily study plan email | **Not in code**: done by a Claude scheduled task with the Gmail connector | `SETUP_PROMPT.md` |
| Daily lecture-note generation | **Not in code**: done by the same scheduled task (Claude Code session writes Markdown, commits, pushes) | `SETUP_PROMPT.md`, `notes/README.md` |
| Topic/mastery tracking, weakness bank, assessments with weightings, reading summaries, persistent revision history, study planner with postpone, personal commitments | **Absent** | – |
| Sync status, change detection, sync log | **Absent** (everything is live; no "what changed") | – |
| Tests | **Absent** | – |

Features found that were not in the prompt's list: the "Listen" button (text-to-speech of a lecture summary), "Download all files of a module", the "Explain it back (1 minute)" voice prompt on each lecture, the PWA install, and the `scripts/fetch_slides.py` / `condense.py` helpers for reading large slide decks in a Claude session. All are kept.

## 3. External dependencies

| Dependency | Used for | Notes |
| --- | --- | --- |
| UCL Moodle web services (`/webservice/rest/server.php`) | All university data | Token is a **Moodle mobile app** token (`moodle_mobile_app` service). UCL does not let students create tokens at `/user/managetoken.php` for arbitrary services, so the SSO "launch" flow is the dependable route. |
| UCL timetable ICS feed | Classes | Private URL; treat as a secret. |
| Vercel | Hosting | Framework preset forced to Next.js. |
| Claude (claude.ai) scheduled tasks + Gmail connector | Email + note generation | Runs on the user's Claude plan, not on Vercel. |
| npm: `next`, `react`, `unpdf`, `fflate` | – | – |

## 4. Moodle functions used by the original

`core_webservice_get_site_info`, `core_enrol_get_users_courses`, `mod_assign_get_assignments`, `core_calendar_get_action_events_by_timesort`, `core_course_get_contents`, `gradereport_overview_get_course_grades`, plus `webservice/pluginfile.php` downloads with the token.

All of these are in Moodle's standard `moodle_mobile_app` service. Which functions **UCL actually enables** can only be confirmed with a real token: `core_webservice_get_site_info` returns the list of functions the token may call. This version records that list on every sync and shows any missing functions on the Settings page and the board banner (see `docs/ARCHITECTURE.md`, Moodle sync) instead of assuming.

## 5. Hosting, database and scheduling requirements

- Hosting: any Node host. Vercel Hobby works. Function time limit matters for reading large files (original sets `maxDuration = 60`).
- Database: none in the original. **This is the main gap** for the new requirements (mastery, history, summaries, planner, voice recordings, sync change detection must persist across devices and deployments).
- Scheduling: none on Vercel. The original's automation depends on a Claude Code cloud session staying available and on the user's Claude usage limits. Vercel Cron **cannot** run Claude Code or a Claude scheduled task; it can only call an HTTP endpoint in the app.

## 6. Authentication mechanisms

1. Browser: passcode form → `sb_auth` HttpOnly cookie (HMAC of the passcode), 180 days.
2. Scripts: `Authorization: Bearer sbk_<hmac>` (derived API key shown on Settings).
3. MCP: OAuth 2.1 authorisation code + PKCE (S256), dynamic client registration; client ids, codes, access (1 h) and refresh (90 d) tokens are all HMAC-signed JSON, so no database is needed.
4. Moodle token: server-side only; file links go through `/api/file`, which adds the token server-side.

Weak points found:
- Login has an 800 ms delay but no lockout; a long random passcode is required.
- `/api/file` accepts any `pluginfile.php` URL on the Moodle host (fine: the token can only read what the student can read).
- `X-Frame-Options: DENY` blocks embedding the board's own PDF preview in an `<iframe>`; my version uses `SAMEORIGIN` for that reason.
- OAuth refresh tokens cannot be revoked individually (only by changing the passcode). Acceptable for a single user; documented.

## 7. Known limitations of the original

1. No persistence beyond `localStorage` and git.
2. "Readings" are really "recently changed resources".
3. Marks are course totals only.
4. No maths rendering.
5. Text extraction loses diagrams and equations in images; the original's workaround was for the Claude session to render PDFs with `pdftoppm` and look at the pages.
6. Daily automation depends on a long-lived Claude Code session and usage limits; failures are only visible if someone reads the email.
7. Everything is live, so the board is slow when Moodle is slow, and nothing records what changed.
8. Hard-coded friend-specific values (board URL in `scripts/fetch_slides.py`, profile, notes). All removed in this repository.

## 8. Decisions taken from this audit

Recorded fully in `docs/ARCHITECTURE.md`. In short:

- Keep the Next.js app, the auth model, the Moodle client, the file proxy, the OAuth/MCP server and the notes format. Extend rather than rewrite.
- Add **PostgreSQL** (any provider; Supabase or Neon recommended) as the system of record for synced Moodle data and all personal progress. The app still runs without a database in a reduced, read-only "live" mode, like the original.
- Add a **sync engine** with change detection, run by **Vercel Cron** (and on demand).
- Add an **in-app AI pipeline** using the **Anthropic Message Batches API** so note generation runs on Vercel without a Claude Code session. It is **off by default** and needs your approval and an API key. The original Claude scheduled-task route stays available as a no-API-cost alternative.
- Add **email via SMTP (Gmail app password) or Resend**, off until you approve it.
