import pg from 'pg';
import { unavailable } from './errors.mjs';
export function createDatabase(config) {
  let pool;
  function getPool() {
    if (!config.databaseUrl) throw unavailable();
    if (!pool) {
      const url = new URL(config.databaseUrl);
      if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw unavailable();
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      // 원격 DB는 인증서 검증을 강제합니다. URL sslmode가 이를 덮어쓰지 않도록 분리합니다.
      for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) url.searchParams.delete(key);
      pool = new pg.Pool({ connectionString: url.toString(), max: 5, connectionTimeoutMillis: 5000,
        query_timeout: 10000, idleTimeoutMillis: 10000,
        ssl: loopback && config.appEnv === 'LOCAL' ? false : { rejectUnauthorized: true } });
      pool.on('error', () => { /* 연결 상세와 자격증명은 로그에 남기지 않습니다. */ });
    }
    return pool;
  }
  return {
    query: (sql, params = []) => getPool().query(sql, params),
    async transaction(fn) {
      const client = await getPool().connect();
      const tx = { query: (sql, params = []) => client.query(sql, params), exec: sql => client.query(sql) };
      try { await client.query('BEGIN'); const result = await fn(tx); await client.query('COMMIT'); return result; }
      catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
      finally { client.release(); }
    },
    close: () => pool?.end()
  };
}
