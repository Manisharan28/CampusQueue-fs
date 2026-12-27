# Campus Event Registration and Waitlist System

Build a working React → Express → PostgreSQL registration flow first. Then make seat allocation safe under contention, followed by cancellation, automatic promotion, and organizer access.

## Tech stack and local setup

Use JavaScript throughout the application and tests. Run Node.js and PostgreSQL directly on the development machine. Docker is deferred.

| Area | Tools and conventions |
| --- | --- |
| Frontend (`client/`) | React with Vite's JavaScript template, JSX components (`.jsx`), and Tailwind CSS |
| Backend (`server/`) | Node.js and Express with JavaScript ES modules (`.js`), Zod for runtime request validation, and `express-session` for sessions |
| Database (`db/`) | PostgreSQL, parameterized SQL through `pg`, versioned SQL migrations and seeds |
| Testing | Vitest for JavaScript tests, Supertest for Express endpoints, React Testing Library for UI behavior |

## Scope and assumptions

- Start with one seeded 60-seat workshop and one organizer. Keep the API event-specific so more events can be added later.
- For the local demo, provide seeded accounts and a development-only sign-in page backed by server-side sessions. Use separate browser profiles for independent sessions. Disable demo sign-in outside local development. Campus sign-in is a separate deployment decision.
- Derive the current user from the session. Never accept a student ID or organizer role from the registration form.

## 1. Deliver the first registration

1. Document how to install Node.js with npm and local PostgreSQL, create separate development and test databases, and run migrations and seeds. Include a server `.env.example` with `DATABASE_URL`, `TEST_DATABASE_URL`, and `SESSION_SECRET`. Provide `npm run dev` scripts for `client/` and `server/` and proxy API requests through Vite.
2. Create the initial tables.

   | Table | Fields and rules |
   | --- | --- |
   | `users` | Primary key `id`, display name, unique email |
   | `events` | Primary key `id`, title, start time with time zone, venue, positive integer capacity, `organizer_id` referencing users |
   | `registrations` | Generated identity primary key `id`, foreign keys `event_id` and `student_id`, status restricted to `confirmed` or `waitlisted`, creation timestamp |

3. Seed the workshop, organizer, and two students. Add session middleware and local sign-in.
4. Implement `GET /events/:id` with event details, remaining seats, and the current user's registration status or null. Exclude attendee identities.
5. Implement `POST /events/:id/registrations` for the available-seat case. Return 201 with the saved status. Until stage 2, reject full events and limit this milestone to a single-user demo.
6. Display the workshop, seat count, and Register button in React. Disable the button during submission, display recoverable errors, and refetch on success.

**Exit check** — Register once, verify the PostgreSQL row, and reload the page. The same student sees Confirmed and 59 seats remaining.

## 2. Assign the last seat safely

1. Add a unique constraint on `(event_id, student_id)` and an index on `(event_id, status, id)` for confirmed counts and queue selection. Check for duplicate demo data before migrating.
2. Use one checked-out `pg` client per transaction at PostgreSQL's default Read Committed isolation level. All registration and cancellation paths must lock the same event before changing registrations.
3. Execute the following sequence on that client.

   - Begin the transaction and run `SELECT capacity FROM events WHERE id = $1 FOR UPDATE`. Roll back and return 404 if missing.
   - In a **separate statement after acquiring the lock**, count confirmed rows for this event. This lets a waiting request see the preceding transaction's committed changes.
   - Insert one row as confirmed if the count is below capacity, otherwise as waitlisted. Assign the identity value during this insert. Use ascending registration ID as FIFO order within the event, including when timestamps tie.
   - Commit before sending 201 with the assigned status. Roll back on error, map violations of the registration uniqueness constraint to 409, and always release the client.
4. Show Join waitlist at zero seats. Always display the status returned by the server, even when the page previously showed an open seat. Refresh event state after a duplicate response.

**Exit check** — Seed 59 confirmed registrations. Send simultaneous requests from two different students over independent connections. Assert one confirmed response, one waitlisted response, and exactly 60 confirmed rows. Race two requests from the same student and assert one 201, one 409, and one row.

## 3. Support cancellation, promotion, and organizer access

1. Add `DELETE /events/:id/registrations/me`. Begin a transaction, lock the event as in stage 2, and delete only the session user's row with `RETURNING status`.
2. If the deleted row was confirmed, select the earliest waitlisted row for this event with `ORDER BY id LIMIT 1 FOR UPDATE` and update it to confirmed if present. Commit both changes together. A waitlist cancellation skips promotion. Return 204 for success or an already absent registration on an existing event. Rejoining creates a fresh queue entry.
3. Add `GET /events/:id/attendees`. Require an authenticated session in Express, load the event, and compare its organizer ID with the session user ID before querying the roster. Return 401 for no session, 404 for a missing event, and 403 for a different user. Return confirmed attendees' names and emails only.
4. Show Cancel registration or Leave waitlist according to status. Add the organizer roster view and refresh event data on window focus and manual refresh so a promoted student can see the change.

**Exit check** — Queue two students, cancel one confirmed seat, and verify only the first student advances. Verify a waitlist departure, repeated cancellation, and cancellation with an empty queue. Call the roster endpoint directly as a student and as the organizer.

## Verification and interview demo

- Run API integration tests against an isolated PostgreSQL database with a connection pool large enough for concurrent requests. Use independent sessions and repeat the last-seat race. Verify persisted counts and identities after each run.
- Race cancellation against a new registration with an existing queue. Verify the earliest waiter wins and capacity is respected. Force a promotion failure in a test and verify the cancellation rolls back.
- Test the React pending, error, confirmed, waitlisted, and cancellation states. Verify the organizer of a different event cannot read the workshop roster.
- Provide a repeatable demo seed for a dedicated local database with 59 attendees and two unregistered students. Open two profiles, sign in separately, and register from both. Cancel from the winning profile, refresh the other, and verify the promoted student on the organizer roster. Use the concurrent API test to demonstrate overlapping requests reliably.

The event lock serializes seat changes for one workshop while allowing unrelated events to proceed independently. The unique constraint prevents duplicate entries. Keeping cancellation and promotion in one transaction prevents a newcomer from taking a seat owed to the queue.
