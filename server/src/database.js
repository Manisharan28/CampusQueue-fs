import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';

export function createPool(connectionString) {
  if (!connectionString) throw new Error('Database connection URL is required');
  return new pg.Pool({ connectionString, max: 12 });
}

export async function transaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function migrate(pool) {
  const directory = new URL('../../db/migrations/', import.meta.url);
  const files = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
  await transaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(918234)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    for (const name of files) {
      const { rowCount } = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
      if (rowCount) continue;
      await client.query(await readFile(new URL(name, directory), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
  });
}

export async function seed(pool, demo = false) {
  await transaction(pool, async client => {
    await client.query(await readFile(new URL('../../db/seeds/base.sql', import.meta.url), 'utf8'));
    if (demo) await client.query(await readFile(new URL('../../db/seeds/demo.sql', import.meta.url), 'utf8'));
  });
}
