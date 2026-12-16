import { randomBytes, scrypt, timingSafeEqual, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from './errors.mjs';
const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const token = () => randomBytes(32).toString('base64url');
export function digest(value, secret) { return createHmac('sha256', secret).update(value).digest('hex'); }
export function equal(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const aa = Buffer.from(a), bb = Buffer.from(b);
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}
export async function hashPassword(value) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(value, salt, 64, options);
  return `scrypt$32768$8$1$${salt}$${key.toString('hex')}`;
}
export async function verifyPassword(value, hash) {
  const parts = String(hash || '').split('$');
  if (parts.length !== 6 || parts.slice(0, 4).join('$') !== 'scrypt$32768$8$1' ||
      !/^[a-f0-9]{32}$/.test(parts[4]) || !/^[a-f0-9]{128}$/.test(parts[5])) return false;
  return equal((await derive(value, parts[4], 64, options)).toString('hex'), parts[5]);
}
export function cookies(header = '') {
  const result = {};
  for (const item of header.split(';')) {
    const at = item.indexOf('='); if (at < 0) continue;
    const key = item.slice(0, at).trim();
    if (Object.hasOwn(result, key)) continue;
    try { result[key] = decodeURIComponent(item.slice(at + 1).trim()); } catch {}
  }
  return result;
}
export function cookie(name, value, config, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${config.secure ? '; Secure' : ''}`;
}
export function newCsrf(config, now = Date.now()) {
  const value = `${token()}.${Math.floor(now / 1000) + 3600}`;
  return `${value}.${digest(`csrf:${value}`, config.secret)}`;
}
export function checkCsrf(request, config, jar, now = Date.now()) {
  if (request.headers.get('origin') !== config.origin) throw new AppError(403, 'ORIGIN_REJECTED', '요청 출처를 확인해 주세요.');
  const value = request.headers.get('x-csrf-token') || '';
  const parts = value.split('.');
  if (!equal(value, jar[config.csrfCookieName]) || parts.length !== 3 || !/^\d+$/.test(parts[1]) ||
      Number(parts[1]) <= now / 1000 || !equal(parts[2], digest(`csrf:${parts[0]}.${parts[1]}`, config.secret))) {
    throw new AppError(403, 'CSRF_REJECTED', '화면을 새로고침한 뒤 다시 시도해 주세요.');
  }
}
