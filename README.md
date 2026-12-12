# Study Board

A private, mobile-friendly dashboard for UCL Moodle: deadlines with "start by" dates, seminars from the timetable feed, new readings, marks, office-hours reminders and voice notes.

## Settings (Vercel → Project → Settings → Environment Variables)

| Name | What |
| --- | --- |
| `MOODLE_TOKEN` | Moodle mobile web service key (moodle.ucl.ac.uk/user/managetoken.php) |
| `TIMETABLE_ICS_URL` | Private timetable calendar (.ics) link |
| `BOARD_PASSCODE` | Passcode to open the board |
| `STUDY_DAYS` | Optional, default `Tue,Thu,Sun` |
| `MOODLE_BASE_URL` | Optional, default `https://moodle.ucl.ac.uk` |

Secrets are only ever set in Vercel. Never commit them.

Without `MOODLE_TOKEN` the board shows sample data. Without `BOARD_PASSCODE` a production deploy refuses to serve.

`GET /api/board` returns the same data as JSON (passcode cookie required).

## Local

```
npm install
npm run dev
```
