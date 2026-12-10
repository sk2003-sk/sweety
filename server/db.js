import pg from 'pg';
import { readFile } from 'node:fs/promises';

export function connect() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in .env first.');
  return new pg.Pool({ connectionString: process.env.DATABASE_URL });
}

export async function setup(db) {
  await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
}
