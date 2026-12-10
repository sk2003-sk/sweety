import { fileURLToPath } from 'node:url';
import express from 'express';
import { connect, setup } from './db.js';
import { createApp } from './app.js';

const db = connect();
const production = process.env.NODE_ENV === 'production';
if (production) await setup(db);
else await db.query('SELECT 1');

const app = createApp(db);
if (production) app.use(express.static(fileURLToPath(new URL('../dist/', import.meta.url))));
const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1');
const server = app.listen(port, host, () => console.log(`Sweety listening on ${host}:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.end()));
}
