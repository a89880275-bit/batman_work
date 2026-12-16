import {networkList} from './help-network.mjs';
import { invalid } from './errors.mjs';
export function loadConfig(env = process.env) {
  const appEnv = env.APP_ENV || 'LOCAL';
  if (!['LOCAL', 'TEST', 'PRODUCTION'].includes(appEnv)) throw invalid('APP_ENV 설정이 올바르지 않습니다.');
  let base;
  try { base = new URL(env.APP_BASE_URL || 'http://127.0.0.1:4273'); } catch { throw invalid('APP_BASE_URL 형식을 확인해 주세요.'); }
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (base.username || base.password || base.pathname !== '/' || base.search || base.hash ||
      !['http:', 'https:'].includes(base.protocol) || (base.protocol !== 'https:' && !(appEnv === 'LOCAL' && localHost))) {
    throw invalid('APP_BASE_URL은 승인된 HTTPS origin이어야 합니다. LOCAL loopback만 HTTP를 허용합니다.');
  }
  function integer(key, fallback, min, max) {
    const n = Number(env[key] ?? fallback);
    if (!Number.isInteger(n) || n < min || n > max) throw invalid(`${key} 설정 범위를 확인해 주세요.`);
    return n;
  }
  const secret = env.SESSION_SECRET || '';
  if (secret && Buffer.byteLength(secret) < 32) throw invalid('SESSION_SECRET은 32바이트 이상이어야 합니다.');
  const idleSeconds = integer('SESSION_TIMEOUT', 1800, 60, 86400);
  const absoluteSeconds = integer('SESSION_ABSOLUTE_TIMEOUT', 28800, 60, 604800);
  if (idleSeconds > absoluteSeconds) throw invalid('유휴 만료는 절대 만료보다 길 수 없습니다.');
  networkList(env.HELP_ALLOWED_NETWORKS || '');
  return Object.freeze({helpEnabled:env.HELP_ANONYMOUS_ENABLED==='true',helpAllowedNetworks:env.HELP_ALLOWED_NETWORKS||'',helpPcMetadata:env.HELP_PC_METADATA_ENABLED==='true', appEnv, origin: base.origin, secure: base.protocol === 'https:', secret,
    externalDeptDirectoryEnabled: env.EXTERNAL_DEPT_DIRECTORY_ENABLED === 'true',
    databaseUrl: env.DATABASE_URL || '', idleSeconds, absoluteSeconds,
    maxFailures: integer('AUTH_MAX_FAILURES', 5, 2, 30), lockSeconds: integer('AUTH_LOCK_SECONDS', 900, 60, 86400),
    cookieName: base.protocol === 'https:' ? '__Host-oncare2-session' : 'oncare2-local-session',
    csrfCookieName: base.protocol === 'https:' ? '__Host-oncare2-csrf' : 'oncare2-local-csrf',
    emrTokenSeconds: integer('EMR_TOKEN_TTL',60,10,120), emrSessionSeconds: integer('EMR_SESSION_TTL',3600,60,28800),
    port: integer('PORT', 4273, 1024, 65535) });
}
