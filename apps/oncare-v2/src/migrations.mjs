import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
export async function migrate(db, appEnv, directory = new URL('../migrations/', import.meta.url)) {
  if (!['LOCAL', 'TEST'].includes(appEnv)) throw new Error('Production migration is not enabled in phase 1.');
  const files = (await readdir(directory)).filter(f => /^\d{3}_[a-z_]+\.sql$/.test(f)).sort();
  return db.transaction(async tx => {
    await tx.query('SELECT pg_advisory_xact_lock(22401201)');
    await tx.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, checksum char(64) NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS app_environment (singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), name text NOT NULL CHECK(name IN ('LOCAL','TEST','PRODUCTION')));`);
    await tx.query('INSERT INTO app_environment(singleton,name) VALUES (true,$1) ON CONFLICT DO NOTHING', [appEnv]);
    const environment = (await tx.query('SELECT name FROM app_environment WHERE singleton=true')).rows[0];
    if (environment.name !== appEnv) throw new Error('Database environment mismatch.');
    const applied = [];
    for (const file of files) {
      const sql = await readFile(new URL(file, directory), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const existing = (await tx.query('SELECT checksum FROM schema_migrations WHERE version=$1', [file])).rows[0];
      if (existing) { if (existing.checksum !== checksum) throw new Error('Applied migration checksum mismatch.'); continue; }
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations(version,checksum) VALUES ($1,$2)', [file, checksum]);
      applied.push(file);
    }
    return applied;
  });
}
