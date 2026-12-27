import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { createPool, migrate, seed } from './database.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || url === process.env.DATABASE_URL) {
  throw new Error('Set TEST_DATABASE_URL to a separate dedicated test database');
}
if (!new URL(url).pathname.endsWith('_test')) {
  throw new Error('The dedicated test database name must end in _test');
}
const pool = createPool(url);
const app = createApp(pool, { secret: 'integration-test-secret', demoLogin: true });
const registerPath = '/api/events/1/registrations';
const eventPath = '/api/events/1';

async function login(id) {
  const agent = request.agent(app);
  await agent.post('/api/session').send({ userId: id }).expect(200);
  return agent;
}
async function counts() {
  const { rows: [row] } = await pool.query(`
    SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
      count(*) FILTER (WHERE status = 'waitlisted')::int AS waiting
    FROM registrations WHERE event_id = 1`);
  return row;
}

beforeAll(async () => { await migrate(pool); await seed(pool); });
beforeEach(async () => {
  await seed(pool, true);
  await pool.query('UPDATE events SET capacity = 60 WHERE id = 1');
});
afterAll(() => pool.end());

describe('registration transactions', () => {
  it('assigns the final seat exactly once over repeated races', async () => {
    const [alex, sam] = await Promise.all([login(2), login(3)]);
    for (let i = 0; i < 5; i++) {
      await seed(pool, true);
      const responses = await Promise.all([alex.post(registerPath), sam.post(registerPath)]);
      expect(responses.map(r => r.status)).toEqual([201, 201]);
      expect(responses.map(r => r.body.status).sort()).toEqual(['confirmed', 'waitlisted']);
      expect(await counts()).toEqual({ confirmed: 60, waiting: 1 });
    }
  });
  it('rejects duplicate registrations during a race', async () => {
    const student = await login(2);
    const responses = await Promise.all([student.post(registerPath), student.post(registerPath)]);
    expect(responses.map(r => r.status).sort()).toEqual([201, 409]);
    expect(await counts()).toEqual({ confirmed: 60, waiting: 0 });
  });
  it('promotes the earliest student, even when another registration overlaps', async () => {
    const [alex, sam, jordan, taylor] = await Promise.all([login(2), login(3), login(4), login(5)]);
    await alex.post(registerPath).expect(201);
    await sam.post(registerPath).expect(201);
    await jordan.post(registerPath).expect(201);
    await Promise.all([alex.delete(registerPath + '/me').expect(204), taylor.post(registerPath).expect(201)]);
    expect((await sam.get(eventPath)).body.status).toBe('confirmed');
    expect((await jordan.get(eventPath)).body.status).toBe('waitlisted');
    await jordan.delete(registerPath + '/me').expect(204);
    await jordan.delete(registerPath + '/me').expect(204);
    expect(await counts()).toEqual({ confirmed: 60, waiting: 1 });
    await sam.delete(registerPath + '/me').expect(204);
    expect((await taylor.get(eventPath)).body.status).toBe('confirmed');
    await taylor.delete(registerPath + '/me').expect(204);
    expect(await counts()).toEqual({ confirmed: 59, waiting: 0 });
  });
  it('rolls back cancellation if promotion fails', async () => {
    const [alex, sam] = await Promise.all([login(2), login(3)]);
    await alex.post(registerPath).expect(201);
    await sam.post(registerPath).expect(201);
    await pool.query(`CREATE OR REPLACE FUNCTION test_fail_promotion() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced promotion failure'; END; $$;
      CREATE TRIGGER test_fail_promotion BEFORE UPDATE ON registrations FOR EACH ROW EXECUTE FUNCTION test_fail_promotion();`);
    try {
      await alex.delete(registerPath + '/me').expect(500);
      expect((await alex.get(eventPath)).body.status).toBe('confirmed');
      expect((await sam.get(eventPath)).body.status).toBe('waitlisted');
      expect(await counts()).toEqual({ confirmed: 60, waiting: 1 });
    } finally {
      await pool.query('DROP TRIGGER test_fail_promotion ON registrations; DROP FUNCTION test_fail_promotion()');
    }
  });
  it('enforces session and event-specific organizer authorization', async () => {
    const [organizer, student] = await Promise.all([login(1), login(2)]);
    await request(app).get(eventPath + '/attendees').expect(401);
    await request(app).post(registerPath).expect(401);
    await student.get(eventPath + '/attendees').expect(403);
    const response = await organizer.get(eventPath + '/attendees').expect(200);
    expect(response.body).toHaveLength(59);
    expect(Object.keys(response.body[0]).sort()).toEqual(['email', 'name']);
    const { rows: [other] } = await pool.query("INSERT INTO events (title, starts_at, venue, capacity, organizer_id) VALUES ('Other', now(), 'Lab', 10, 2) RETURNING id");
    try {
      await organizer.get(`/api/events/${other.id}/attendees`).expect(403);
      await student.get(`/api/events/${other.id}/attendees`).expect(200);
    } finally {
      await pool.query('DELETE FROM events WHERE id = $1', [other.id]);
    }
  });
});
