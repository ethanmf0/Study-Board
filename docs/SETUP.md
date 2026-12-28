# Setup

You do every step that involves an account, a password or a key. Secrets go only into Vercel's or GitHub's
secret fields, never into a chat, an issue or a commit.

## 1. Database (Postgres)

Use **Supabase** or **Neon** (both have free tiers). Create **two** databases: one for production, one for development/preview.

- **Supabase:** New project (region: London `eu-west-2` if offered). Connect → Direct → **Session pooler** (host `aws-…pooler.supabase.com`, port **5432**). Not the transaction pooler (6543): it stalls with this app's database driver. Replace `[YOUR-PASSWORD]` with the database password you set. Optional: also copy the **Direct** connection string for `DATABASE_MIGRATION_URL`.
- **Neon:** New project, then use the **pooled** connection string (host contains `-pooler`). A Neon *branch* is a convenient dev database.

Free-tier notes: Supabase pauses projects after a week without activity (the daily cron keeps it active) and allows 500 MB, far more than this app needs (lecture files stay on Moodle).

Security: migration `002_lock_down_public_api.sql` turns on row-level security for every table and removes the `anon`/`authenticated` roles' access, so Supabase's auto-generated API can't read your data. The app connects directly and is unaffected. Supabase's dashboard should then show no "RLS disabled" warnings.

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
| `GOOGLE_SERVICE_ACCOUNT_JSON`, `SUBTOPIC_SHEET_ID` | from step 4b (optional) |

Everything else in `.env.example` has a safe default (email is **off**).

3. Deploy. Open the URL, sign in with the passcode.
4. Settings → Deployment Protection: leave Vercel Authentication **off** for Production, or the cron, MCP and phone access will be blocked (the passcode protects the app).

## 3. Moodle token

On the deployed board open **/connect-moodle** and follow the steps (it uses the Moodle app's sign-in, so you log in on UCL's own page). Copy the token it shows into `MOODLE_TOKEN` in Vercel, then redeploy. Then Settings → **Sync Moodle now**.

After the first sync, Settings shows any Moodle functions UCL does not allow for this token. Those features are skipped and labelled, not faked.

## 4. Timetable

UCL timetable (Portico / Timetable) → subscribe / export calendar → copy the ICS link into `TIMETABLE_ICS_URL`. Treat it as a secret.

## 4b. Topic sheet (subtopic heatmaps)

The Progress and Topics tabs show one tile map per module, built from your Google Sheet
("SubTopic Attainment": one tab per module with Main Topic, Subtopic, Mastery Level 1-5, Mastery Status,
Last Reviewed, Evidence). The sheet stays the source of truth: the board reads it on every automation
run (about hourly with the GitHub Action, otherwise 4 times a day) and on **Settings → Sync sheet now**.
It is read with a Google service account, which is free and keeps the sheet private.

1. Go to console.cloud.google.com and sign in with the Google account that owns the sheet.
2. Top bar project picker → **New project** → name `study-board` → **Create**. Make sure it is selected.
3. Menu → **APIs & Services → Library** → search `Google Sheets API` → **Enable**.
4. Menu → **IAM & Admin → Service Accounts** → **Create service account** → name `study-board-sheet`
   → **Create and continue** → skip the roles → **Done**.
5. Click the new account → **Keys** tab → **Add key → Create new key → JSON → Create**. A `.json` file downloads.
6. Vercel → project → Settings → Environment Variables, add two (Production):

   | Key | Value |
   | --- | --- |
   | `GOOGLE_SERVICE_ACCOUNT_JSON` | the entire contents of the downloaded `.json` file (open it in a text editor, select all, copy) |
   | `SUBTOPIC_SHEET_ID` | the sheet's URL |

7. In the Google Sheet → **Share** → paste the service account's email (`client_email` in the JSON,
   also shown in Settings → Topic sheet) → role **Viewer** → untick *Notify* → **Share**.
8. Redeploy, then Settings → **Sync sheet now**.

The JSON key is a secret: never commit it or paste it into a chat. Delete the downloaded file once it is in
Vercel. It can only read files shared with that email. Tabs are matched to modules by their code
(`MATHS0045` counts as MATH0045); rows without a subtopic are treated as section headers. Every level change
is recorded in `subtopic_history`. Ratings are yours: the board never changes them.

## 5. Claude connector (MCP)

claude.ai → Settings → Connectors → Add custom connector → URL `https://<your-board>/mcp` → sign in with your passcode. Works on desktop and mobile. Write tools (update mastery, save notes, sync) ask for confirmation in Claude.


## 6. Lecture notes (free, through Claude)

Everything here is free: no Anthropic API key, no per-use charges. Notes are written by Claude using the
Study Board connector, which is covered by your Claude plan.

In any Claude chat (web, desktop or phone) with the connector added, ask for example:
"Write notes for my next two pending lectures." Claude reads `note_instructions`, picks lectures from
`lecture_inventory`, reads the slides/worksheets/solutions with `read_lecture_file`, and saves with
`save_lecture_note`. The board checks the quality (length, 15–25 flashcards, 5–8 questions, 8–10 quiz items)
and updates your topic tracker. Same for readings with `save_reading_summary`.

Optional: a Claude scheduled task can do this every morning automatically, still on your plan.

## 7. Daily email (free)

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

## Link your Google Docs notes (optional)

Uses the same service account as the topic sheet.

1. Open https://console.cloud.google.com/apis/library/docs.googleapis.com, check that the project shown at the top is the one you made for the topic sheet, and press **Enable**.
2. On the board, open **Settings** and find **Your Google Docs notes**. Copy the email shown there.
3. Open each notes doc in Google Docs, press **Share**, paste the email, choose **Viewer**, and press **Send**.
4. Paste each doc's link into its module's box in Settings and press **Save and read notes**.
