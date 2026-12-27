# Campus Event Registration and Waitlist System

A JavaScript PERN application for a 60-seat workshop. Students reserve seats, join a FIFO waitlist, or cancel. The event organizer can view confirmed attendees.

## Local setup

Install Node.js 22+ (with npm) and PostgreSQL. Start PostgreSQL and create two dedicated databases using pgAdmin or `psql`.

```sql
CREATE DATABASE campus;
CREATE DATABASE campus_test;
```

From this project's root in PowerShell:

```powershell
npm install
Copy-Item server/.env.example server/.env
```

Edit `server/.env` with your actual PostgreSQL connection URLs and a random session secret. URL-encode special characters in passwords. Keep `NODE_ENV=development` for local account selection.

```powershell
npm run db:setup
npm run dev
```

Visit http://localhost:5173. The API listens on port 3001 and Vite proxies `/api` requests. Use the account chooser to sign in as a student or Morgan, the organizer. The development session store is in memory, so restarting the API signs everyone out while registrations remain in PostgreSQL.

## Demonstrate the last-seat race

On the dedicated development database only, run `npm run db:demo` to reset the workshop to 59 confirmed attendees. This replaces the workshop's registrations. Sign in as Alex in one browser profile and Sam in another, and register from both. One receives a confirmed seat, the other joins the waitlist. Cancel the confirmed student's registration, then refresh the waitlisted student's page to see the automatic promotion.

Use an additional profile signed in as Morgan to verify the attendee list.

## Verify

```powershell
npm test
npm run build
```

API integration tests require a separate, disposable PostgreSQL database whose name ends in `_test`. Tests automatically migrate and seed it, reset workshop registrations, repeat concurrent requests, and check FIFO promotion, duplicate prevention, rollback, and authorization. The React tests cover registration states and disabled submission.

## API

All endpoints are prefixed with `/api`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | /session | Current user |
| GET | /demo/users | Development-only account list |
| POST | /session | Development-only sign-in with userId |
| DELETE | /session | Sign out |
| GET | /events/:id | Public event details and current registration status |
| POST | /events/:id/registrations | Confirm a seat or join the waitlist |
| DELETE | /events/:id/registrations/me | Cancel and promote the earliest waiter if applicable |
| GET | /events/:id/attendees | Organizer-only confirmed roster |

## Database concurrency

Every registration and cancellation acquires the event row with `SELECT ... FOR UPDATE` inside a Read Committed transaction. Registration counts are queried after the lock is acquired, and cancellation promotes the first waitlisted entry by ascending identity ID in the same transaction. A unique constraint on event and student rejects duplicate registrations even under concurrent requests.

The local account chooser is for development. A deployment would require a real authentication mechanism and persistent session store.
