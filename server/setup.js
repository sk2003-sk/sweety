import { connect, setup } from './db.js';

const db = connect();
try {
  await setup(db);
  console.log('Sweety database is ready.');
} finally {
  await db.end();
}
