import { connect } from './db.js';
import { createApp } from './app.js';

const db = connect();
await db.query('SELECT 1');
const port = Number(process.env.PORT ?? 3001);
const server = createApp(db).listen(port, '127.0.0.1', () => console.log(`Sweety API listening on http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.end()));
}
