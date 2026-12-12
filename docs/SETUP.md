# Setup

You do every step that involves an account, a password or a key. Secrets go only into Vercel's or GitHub's
secret fields, never into a chat, an issue or a commit.

## 1. Database (Postgres)

Use **Supabase** or **Neon** (both have free tiers). Create **two** databases: one for production, one for development/preview.

- **Supabase:** New project (region: London `eu-west-2` if offered). Project Settings → Database → Connection string → **Transaction pooler** (port 6543). Replace `[YOUR-PASSWORD]` with the database password you set. Optional: also copy the **Direct** connection string for `DATABASE_MIGRATION_URL`.
- **Neon:** New project, then use the **pooled** connection string (host contains `-pooler`). A Neon *branch* is a convenient dev database.

Free-tier notes: Supabase pauses projects after a week without activity (the daily cron keeps it active) and allows 500 MB. Voice recordings are stored in the database (max 4 MB each), so delete old ones if space runs low.

Backups: Supabase and Neon keep automatic backups on paid plans only. On free plans, export occasionally (Supabase: Database → Backups, or `pg_dump`).

Tables are created automatically on each Vercel build (`scripts/migrate.mjs`, which only adds, never drops).

## 2. Vercel

1. vercel.com → Add New → Project → import `ethanmf0/Study-Board`. Framework: Next.js (set by `vercel.json`).
2. Settings → Environment Variables. Add these for **Production** (mark secrets *Sensitive*), and separate values for **Preview/Development**:

| Variable | Value |
| --- | --- |
| `BOARD_PASSCODE` | a long passphrase you choose |
| `CRON_SECRET` | 32+ random characters (e.g. from a password manager) |
| `DATABASE_URL` | pooled connection string (production database) |
| `BOARD_URL` | your deployment URL, e.g. `https://<project>.vercel.app` |
| `MOODLE_TOKEN` | from step 3 |
| `TIMETABLE_ICS_URL` | from step 4 |

Everything else in `.env.example` has a safe default (AI and email are **off**).

3. Deploy. Open the URL, sign in with the passcode.
4. Settings → Deployment Protection: leave Vercel Authentication **off** for Production, or the cron, MCP and phone access will be blocked (the passcode protects the app).

## 3. Moodle token

On the deployed board open **/connect-moodle** and follow the steps (it uses the Moodle app's sign-in, so you log in on UCL's own page). Copy the token it shows into `MOODLE_TOKEN` in Vercel, then redeploy. Then Settings → **Sync Moodle now**.

After the first sync, Settings shows any Moodle functions UCL does not allow for this token. Those features are skipped and labelled, not faked.

## 4. Timetable

UCL timetable (Portico / Timetable) → subscribe / export calendar → copy the ICS link into `TIMETABLE_ICS_URL`. Treat it as a secret.

## 5. Claude connector (MCP)

claude.ai → Settings → Connectors → Add custom connector → URL `https://<your-board>/mcp` → sign in with your passcode. Works on desktop and mobile. Write tools (update mastery, save notes, sync) ask for confirmation in Claude.

## 6. AI lecture notes (needs your approval: costs money)

Estimated cost with the default model (`claude-opus-5-5`, batch pricing $2 per million input tokens, $10 per million output tokens):

| Item | Estimate |
| --- | --- |
| One lecture (slides + worksheet + solutions in, ~20–30k tokens of notes out) | about **$0.40–0.80** |
| One reading summary | about $0.10–0.30 |
| Default pace (2 lectures + 1 reading a day) | at most about $1.50/day if every day had work |
| Typical term month (~40 lectures across 4 modules) | about **$20–30** |
| Hard cap | `AI_MONTHLY_BUDGET_USD` (default **$15**): no new batches after it is reached |

To enable:
1. console.anthropic.com → create an API key (set a monthly spend limit there too).
2. Vercel: `ANTHROPIC_API_KEY` (Sensitive), `AI_GENERATION_ENABLED=true`, and the budget you approve in `AI_MONTHLY_BUDGET_USD`. Redeploy.
3. Optional AI marking of written answers: `AI_FEEDBACK_ENABLED=true` (a few cents per answer).

Without this, notes can still be written for free through the Claude connector (`save_lecture_note`) or in the repo (`notes/README.md`).

## 7. Daily email (needs your approval)

Nothing is sent until you set `EMAIL_ENABLED=true`. First preview it: Settings → **Preview today's email**.

Gmail option: turn on 2-step verification → Google Account → Security → **App passwords** → create one for "Study Board". In Vercel set `SMTP_USER` (your Gmail address), `SMTP_PASS` (the app password, Sensitive), `EMAIL_TO` (the address you want it at), optionally `EMAIL_TIME` (default 07:00 London). Then `EMAIL_ENABLED=true`, redeploy, Settings → **Send a test**.

Resend option: `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` on a verified domain.

## 8. Optional: hourly automation via GitHub Actions

Vercel Hobby runs each cron once a day (4 crons are configured). For hourly sync, add repository secrets (GitHub → Settings → Secrets and variables → Actions): `BOARD_URL` and `BOARD_CRON_SECRET` (same value as `CRON_SECRET`). The workflow runs only from the default branch, so merge this branch into `main` first.

## 9. Local development

```bash
cp .env.example .env.local   # fill in a DEV database URL, never production
npm install
npm run db:migrate
npm run dev
npm test
```

Integration tests need a throwaway Postgres (they drop and recreate its schema):

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/studyboard_test npm run test:integration
```
