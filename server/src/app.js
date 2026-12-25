import express from 'express';
import session from 'express-session';
import { z } from 'zod';
import { transaction } from './database.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const eventIdSchema = z.coerce.number().int().positive().max(2147483647);
const loginSchema = z.object({ userId: z.number().int().min(1).max(5) }).strict();

async function lockEvent(client, id) {
  const { rows: [event] } = await client.query('SELECT capacity FROM events WHERE id = $1 FOR UPDATE', [id]);
  if (!event) throw new HttpError(404, 'Event not found');
  return event;
}

export function createApp(pool, { secret, demoLogin = false, secureCookies = false } = {}) {
  if (!secret) throw new Error('SESSION_SECRET is required');
  const app = express();
  app.use(express.json());
  app.use(session({
    secret, resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 8 * 60 * 60 * 1000 }
  }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  const api = express.Router();
  app.use('/api', api);
  const requireUser = (req, res, next) => {
    if (!req.session.userId) return next(new HttpError(401, 'Sign in to continue'));
    next();
  };
  api.param('id', (req, res, next, value) => {
    const parsed = eventIdSchema.safeParse(value);
    if (!parsed.success) return next(new HttpError(400, 'Invalid event ID'));
    req.eventId = parsed.data;
    next();
  });
  api.get('/session', async (req, res) => {
    const { rows } = await pool.query('SELECT id, name, email FROM users WHERE id = $1', [req.session.userId ?? null]);
    res.json({ user: rows[0] ?? null, demoLogin });
  });
  if (demoLogin) {
    api.get('/demo/users', async (req, res) => {
      const { rows } = await pool.query('SELECT id, name, email FROM users WHERE id BETWEEN 1 AND 5 ORDER BY id');
      res.json(rows);
    });
    api.post('/session', async (req, res) => {
      const { userId } = loginSchema.parse(req.body);
      const { rows: [user] } = await pool.query('SELECT id, name, email FROM users WHERE id = $1', [userId]);
      if (!user) throw new HttpError(404, 'Demo account missing');
      await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
      req.session.userId = user.id;
      await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
      res.json({ user });
    });
  }
  api.delete('/session', (req, res, next) => {
    req.session.destroy(error => {
      if (error) return next(error);
      res.clearCookie('connect.sid');
      res.sendStatus(204);
    });
  });
  api.get('/events/:id', async (req, res) => {
    const { rows: [event] } = await pool.query(`
      SELECT e.id, e.title, e.starts_at, e.venue, e.capacity,
        e.capacity - (SELECT count(*)::int FROM registrations WHERE event_id = e.id AND status = 'confirmed') AS remaining,
        (SELECT count(*)::int FROM registrations WHERE event_id = e.id AND status = 'waitlisted') AS waiting,
        (SELECT status FROM registrations WHERE event_id = e.id AND student_id = $2) AS status,
        COALESCE(e.organizer_id = $2, false) AS is_organizer
      FROM events e WHERE e.id = $1`, [req.eventId, req.session.userId ?? null]);
    if (!event) throw new HttpError(404, 'Event not found');
    res.json(event);
  });
  api.post('/events/:id/registrations', requireUser, async (req, res) => {
    const registration = await transaction(pool, async client => {
      const event = await lockEvent(client, req.eventId);
      const { rows: [{ count }] } = await client.query(
        "SELECT count(*)::int AS count FROM registrations WHERE event_id = $1 AND status = 'confirmed'", [req.eventId]);
      const { rows: [row] } = await client.query(
        'INSERT INTO registrations (event_id, student_id, status) VALUES ($1, $2, $3) RETURNING id, status',
        [req.eventId, req.session.userId, count < event.capacity ? 'confirmed' : 'waitlisted']);
      return row;
    });
    res.status(201).json(registration);
  });
  api.delete('/events/:id/registrations/me', requireUser, async (req, res) => {
    await transaction(pool, async client => {
      await lockEvent(client, req.eventId);
      const { rows: [removed] } = await client.query(
        'DELETE FROM registrations WHERE event_id = $1 AND student_id = $2 RETURNING status', [req.eventId, req.session.userId]);
      if (removed?.status === 'confirmed') {
        await client.query(`
          UPDATE registrations SET status = 'confirmed' WHERE id = (
            SELECT id FROM registrations WHERE event_id = $1 AND status = 'waitlisted'
            ORDER BY id LIMIT 1 FOR UPDATE
          )`, [req.eventId]);
      }
    });
    res.sendStatus(204);
  });
  api.get('/events/:id/attendees', requireUser, async (req, res) => {
    const { rows: [event] } = await pool.query('SELECT organizer_id FROM events WHERE id = $1', [req.eventId]);
    if (!event) throw new HttpError(404, 'Event not found');
    if (event.organizer_id !== req.session.userId) throw new HttpError(403, 'Only the event organizer can view attendees');
    const { rows } = await pool.query(`
      SELECT u.name, u.email FROM registrations r JOIN users u ON u.id = r.student_id
      WHERE r.event_id = $1 AND r.status = 'confirmed' ORDER BY r.id`, [req.eventId]);
    res.json(rows);
  });
  app.use((req, res) => res.status(404).json({ error: 'Route not found' }));
  app.use((error, req, res, next) => {
    if (error instanceof z.ZodError) return res.status(400).json({ error: 'Invalid request' });
    if (error.code === '23505' && error.constraint === 'registrations_event_student_unique') {
      return res.status(409).json({ error: 'You are already registered for this event' });
    }
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : error.message });
  });
  return app;
}
