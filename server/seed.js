import bcrypt from 'bcryptjs';
import { connect } from './db.js';
import { reportRanges, today } from './domain.js';

const db = connect();
const email = 'demo@sweety.example';
const password = 'SweetyDemo2026!';
const date = today();
const ranges = reportRanges(date);
const samples = [
  [date, 1, 104], [date, 2, 136], [date, 3, 121],
  [ranges.monthToDate[0], 2, 127], [ranges.monthToDate[0], 4, 117],
  [ranges.monthly[0], 1, 98], [ranges.monthly[0], 3, 146],
  [ranges.monthly[1], 2, 130], [ranges.monthly[1], 4, 116],
];
const client = await db.connect();
try {
  await client.query('BEGIN');
  const { rows: [user] } = await client.query(
    `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash
     RETURNING id`, ['Sashank', email, await bcrypt.hash(password, 12)],
  );
  for (const sample of samples) {
    await client.query(
      `INSERT INTO readings (user_id, reading_date, slot, value) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, reading_date, slot) DO NOTHING`, [user.id, ...sample],
    );
  }
  await client.query('COMMIT');
  console.log(`Demo account: ${email} / ${password}`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await db.end();
}
