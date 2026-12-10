import express from 'express';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { RequestError, reportRanges, slots, today, validateDate, validateReading } from './domain.js';

const sessionAge = 7 * 24 * 60 * 60;
const digest = (token) => createHash('sha256').update(token).digest('hex');
const readingFields = 'id, reading_date::text AS date, slot, value';

function tokenHash(req) {
  const match = /(?:^|;\s*)sweety_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '');
  return match ? digest(match[1]) : null;
}

function credentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body?.password;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new RequestError(400, 'Please enter a valid email address.');
  }
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
    throw new RequestError(400, 'Use a password with at least 8 characters and at most 72 UTF-8 bytes.');
  }
  return { email, password };
}

function readingId(req) {
  const id = Number(req.params.id);
  if (!/^\d+$/.test(req.params.id) || !Number.isInteger(id) || id < 1 || id > 2147483647) {
    throw new RequestError(404, 'Reading not found.');
  }
  return id;
}

async function saveReading(db, userId, fields, id) {
  const [date, slot, value] = fields;
  try {
    const result = id === undefined
      ? await db.query(`INSERT INTO readings (user_id, reading_date, slot, value)
          VALUES ($1, $2, $3, $4) RETURNING ${readingFields}`, [userId, date, slot, value])
      : await db.query(`UPDATE readings SET reading_date = $2, slot = $3, value = $4
          WHERE user_id = $1 AND id = $5 RETURNING ${readingFields}`, [userId, date, slot, value, id]);
    if (!result.rows[0]) throw new RequestError(404, 'Reading not found.');
    return result.rows[0];
  } catch (error) {
    if (error.code !== '23505' || error.constraint !== 'one_reading_per_slot') throw error;
    const { rows: [day] } = await db.query(
      'SELECT count(*)::int AS count FROM readings WHERE user_id = $1 AND reading_date = $2 AND id IS DISTINCT FROM $3',
      [userId, date, id ?? null],
    );
    const duplicate = `You already have an ${slots[slot - 1]} reading for this date.`.replace('an Morning', 'a Morning');
    throw new RequestError(409, day.count === slots.length
      ? `You can add only 4 readings per day. ${duplicate}`
      : duplicate);
  }
}

export function createApp(db, { currentDate = today, secureCookies = process.env.NODE_ENV === 'production' } = {}) {
  const app = express();
  const api = express.Router();
  const cookie = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/api' };
  app.disable('x-powered-by');
  app.use('/api', express.json({ limit: '16kb' }), api);
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  api.get('/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ status: 'ok' });
  });

  api.post('/auth/register', async (req, res) => {
    const { email, password } = credentials(req.body);
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 100) throw new RequestError(400, 'Please enter a name of up to 100 characters.');
    const passwordHash = await bcrypt.hash(password, 12);
    const { rows: [user] } = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id, name, email',
      [name, email, passwordHash],
    );
    if (!user) throw new RequestError(409, 'An account already exists for that email.');
    res.status(201).json(user);
  });

  api.post('/auth/login', async (req, res) => {
    const { email, password } = credentials(req.body);
    const { rows: [user] } = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      throw new RequestError(401, 'Email or password is incorrect.');
    }
    const token = randomBytes(32).toString('hex');
    await db.query('DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1', [tokenHash(req)]);
    await db.query('INSERT INTO sessions VALUES ($1, $2, now() + make_interval(secs => $3))', [
      digest(token), user.id, sessionAge,
    ]);
    res.cookie('sweety_session', token, { ...cookie, maxAge: sessionAge * 1000 });
    res.json({ id: user.id, name: user.name, email: user.email });
  });

  api.post('/auth/logout', async (req, res) => {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(req)]);
    res.clearCookie('sweety_session', cookie).status(204).end();
  });

  api.use(async (req, _res, next) => {
    const { rows: [user] } = await db.query(
      `SELECT users.id, name, email FROM users JOIN sessions ON users.id = sessions.user_id
       WHERE token_hash = $1 AND expires_at > now()`, [tokenHash(req)],
    );
    if (!user) throw new RequestError(401, 'Please log in to continue.');
    req.user = user;
    next();
  });

  api.get('/auth/me', (req, res) => res.json(req.user));

  api.get('/readings', async (req, res) => {
    const date = req.query.date === undefined ? null : validateDate(req.query.date, currentDate());
    const { rows } = await db.query(
      `SELECT ${readingFields} FROM readings WHERE user_id = $1 AND ($2::date IS NULL OR reading_date = $2)
       ORDER BY reading_date DESC, slot`, [req.user.id, date],
    );
    res.json(rows);
  });

  api.post('/readings', async (req, res) => {
    const reading = await saveReading(db, req.user.id, validateReading(req.body, currentDate()));
    res.status(201).json(reading);
  });

  api.put('/readings/:id', async (req, res) => {
    const reading = await saveReading(db, req.user.id, validateReading(req.body, currentDate()), readingId(req));
    res.json(reading);
  });

  api.delete('/readings/:id', async (req, res) => {
    const { rowCount } = await db.query('DELETE FROM readings WHERE user_id = $1 AND id = $2', [req.user.id, readingId(req)]);
    if (!rowCount) throw new RequestError(404, 'Reading not found.');
    res.status(204).end();
  });

  api.get('/reports', async (req, res) => {
    const now = currentDate();
    const date = validateDate(req.query.date ?? now, now);
    const ranges = reportRanges(date);
    const periods = Object.entries(ranges).map(([key, [start, end]]) => ({ key, start, end }));
    const { rows } = await db.query(
      `SELECT period.key, period.start::text, period.end::text, count(r.id)::int AS count,
        min(r.value) AS lowest, max(r.value) AS highest, round(avg(r.value), 1)::float8 AS average,
        COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'date', r.reading_date, 'slot', r.slot, 'value', r.value)
          ORDER BY r.slot) FILTER (WHERE r.id IS NOT NULL AND period.key = 'daily'), '[]') AS readings
       FROM jsonb_to_recordset($2::jsonb) AS period(key text, start date, "end" date)
       LEFT JOIN readings r ON r.user_id = $1 AND r.reading_date BETWEEN period.start AND period.end
       GROUP BY period.key, period.start, period.end`, [req.user.id, JSON.stringify(periods)],
    );
    res.json(Object.fromEntries(rows.map(({ key, readings, ...summary }) => [
      key, key === 'daily' ? { ...summary, readings } : summary,
    ])));
  });

  api.use((_req, _res, next) => next(new RequestError(404, 'API route not found.')));
  app.use((error, _req, res, _next) => {
    if (error instanceof RequestError) return res.status(error.status).json({ message: error.message });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Request body must be valid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request body is too large.' });
    console.error(error);
    res.status(500).json({ message: 'Something went wrong. Please try again.' });
  });

  return app;
}
