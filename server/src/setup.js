import { createPool, migrate, seed } from './database.js';

const demo = process.argv.includes('--demo');
if (demo && process.env.NODE_ENV !== 'development') {
  throw new Error('Demo reset requires NODE_ENV=development');
}
const pool = createPool(process.env.DATABASE_URL);
try {
  await migrate(pool);
  await seed(pool, demo);
  console.log(demo ? 'Workshop reset to 59 attendees.' : 'Database ready.');
} finally {
  await pool.end();
}
