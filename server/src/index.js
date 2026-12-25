import { createApp } from './app.js';
import { createPool } from './database.js';

const pool = createPool(process.env.DATABASE_URL);
const app = createApp(pool, {
  secret: process.env.SESSION_SECRET,
  demoLogin: process.env.NODE_ENV === 'development',
  secureCookies: process.env.NODE_ENV === 'production'
});
await pool.query('SELECT 1');
const port = Number(process.env.PORT || 3001);
app.listen(port, '127.0.0.1', () => console.log(`API listening on http://localhost:${port}`));
