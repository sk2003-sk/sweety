# Sweety

Sweety is a personal blood glucose journal built with React, Express, and PostgreSQL. Each account can log one whole-number value in mg/dL for each of four daily slots. The overview shows daily, month-to-date, and previous-month reports. Reading history supports editing and deleting readings.

## Install and set up PostgreSQL

Requirements are Node.js 22.12 or newer, npm, and PostgreSQL 17 or Docker with Compose.

```sh
npm ci
cp .env.example .env
docker compose up -d postgres
docker compose exec postgres pg_isready -U sweety -d sweety
npm run db:setup
npm run seed
```

Wait for `pg_isready` to say the database is accepting connections before running the setup command. With an existing PostgreSQL installation, create an empty database owned by your local database user and update `DATABASE_URL` in `.env`. Express defaults to port 3001. Vite forwards `/api` to the Express port configured in the same environment file.

The seed uses fictional readings for today, the current month, and the previous month. Sign in with **demo@sweety.example** and **SweetyDemo2026!**. Rerunning the seed restores the demo password and fills missing sample slots while preserving existing readings in occupied slots.

## Run the app

Start the API in one terminal.

```sh
npm run server
```

Start the React client in a second terminal and open the local URL it prints.

```sh
npm run client
```

## Deploy with Supabase and Render

1. In the Supabase project, open **Connect** and choose **Session pooler**. Copy the PostgreSQL URI, replace the password placeholder with the URL-encoded database password, and add `?sslmode=verify-full` if the URI has no query string.
2. Create a Render Blueprint from the GitHub repository. The included `render.yaml` creates one web service. Enter the Supabase URI as the private `DATABASE_URL` when Render prompts for it.
3. Open the Render HTTPS URL once the service is live. Express serves the built frontend and `/api` from that same origin. The production server initializes the tables and enables Secure session cookies.
4. To load the fictional demo readings, set the same database URI in your local, gitignored `.env` and run `NODE_EXTRA_CA_CERTS=server/supabase-ca.crt npm run seed` once.

The Render Blueprint includes the public Supabase CA certificate so Node can verify the pooler certificate and hostname. The Supabase Data API can remain disabled. Sweety connects through PostgreSQL, and the schema enables row-level security for the app tables. Use the database owner credential for the included schema setup. Keep the database URI in private environment settings.

## Run tests

```sh
npm test
```

The tests run through Express over loopback and use a fresh in-memory PostgreSQL instance via PGlite by default. They cover bcrypt hashing, auth and logout, reading validation, concurrency and slot limits, account isolation, edits and deletes, and report boundaries and rounding.

You can also run the same tests against a **disposable** PostgreSQL database. The suite creates test accounts and readings there.

```sh
DATABASE_URL=postgresql://user:password@127.0.0.1:5432/sweety_test npm test
```

## API

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register` | Register with name, email, and password |
| POST | `/api/auth/login` | Create an HTTP-only session cookie |
| POST | `/api/auth/logout` | Revoke the session |
| GET | `/api/auth/me` | Return the signed-in user |
| GET, POST | `/api/readings` | List the user's readings or add a reading |
| PUT, DELETE | `/api/readings/:id` | Update or delete a reading owned by the user |
| GET | `/api/reports?date=YYYY-MM-DD` | Return all three reports for the selected date |

Readings use `{ "date": "YYYY-MM-DD", "slot": 1, "value": 105 }`. Slots 1 through 4 are Morning (fasting), After breakfast, After lunch, and After dinner. The reading list also supports an optional `date` query parameter.

## Screenshots

- [Daily overview](screenshots/daily-overview.png)
- [Previous-month report](screenshots/previous-month.png)
- [Reading form with validation](screenshots/reading-validation.png)

## Notes

- Date values are calendar dates without times. The API uses the server's local calendar to decide whether a date is in the future. The browser date selector uses its own local calendar. The demo assumes both are in the same time zone.
- The monthly report is the entire calendar month immediately before the selected date's month. Averages use one decimal place.
- A PostgreSQL unique constraint and the four valid slot IDs enforce the daily maximum even when requests arrive at the same time. The API reports both the full day and the conflicting slot when all four are occupied.
- With more time I would add per-account time zones, sign-in rate limiting, password reset, and browser tests for the reading form.
