import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import pg from 'pg';
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  await db.query("SELECT pg_advisory_lock(721513009)");
  await db.query("CREATE TABLE IF NOT EXISTS schema_migration (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
  const dir = new URL('../db/migrations/',import.meta.url);
  const names = (await readdir(dir)).filter(n => /^\d{4}_[a-z_]+\.sql$/.test(n)).sort();
  for (const name of names) {
    const sql = await readFile(new URL(name,dir),'utf8');
    const hash = createHash('sha256').update(sql).digest('hex');
    const previous = (await db.query('SELECT sha256 FROM schema_migration WHERE name=$1',[name])).rows[0];
    if (previous) {
      if (previous.sha256 !== hash) throw new Error('Applied migration changed: '+name);
      console.log('Already applied:',name); continue;
    }
    await db.query('BEGIN');
    try {
      await db.query(sql);
      await db.query('INSERT INTO schema_migration(name,sha256) VALUES ($1,$2)',[name,hash]);
      await db.query('COMMIT'); console.log('Applied:',name);
    } catch (error) { await db.query('ROLLBACK'); throw error; }
  }
} finally {
  await db.query('SELECT pg_advisory_unlock(721513009)').catch(()=>{});
  await db.end();
}
