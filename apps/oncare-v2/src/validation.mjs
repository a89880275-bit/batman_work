import { invalid } from './errors.mjs';
export const ROLES = ['DEPARTMENT', 'TECHNICIAN', 'ADMIN', 'MANAGER_VIEWER'];
export const DEPARTMENT_KINDS = ['WARD', 'OUTPATIENT', 'CLINICAL_SUPPORT', 'ADMINISTRATION', 'OTHER'];
export function text(value, max, { required = false } = {}) {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value)) throw invalid();
  const result = value.trim();
  if (required && !result) throw invalid('필수 항목을 입력해 주세요.');
  return result;
}
export function loginId(value) {
  const id = text(value, 64, { required: true }).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(id)) throw invalid('아이디는 영문·숫자와 . _ -로 3~64자입니다.');
  return id;
}
export function password(value) {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128 || !value.trim()) throw invalid('비밀번호는 12~128자로 입력해 주세요.');
  return value;
}
export function code(value) {
  const result = text(value, 48, { required: true }).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(result)) throw invalid('코드 형식을 확인해 주세요.');
  return result;
}
export function uuid(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw invalid();
  return value;
}
export function bool(value) { if (typeof value !== 'boolean') throw invalid(); return value; }
export function order(value) { if (!Number.isInteger(value) || value < 0 || value > 100000) throw invalid(); return value; }
export function version(value) { if (!Number.isInteger(value) || value < 1) throw invalid('최신 정보를 다시 조회해 주세요.'); return value; }
export function enumValue(value, choices) { if (!choices.includes(value)) throw invalid(); return value; }
export function fields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !allowed.includes(k))) throw invalid('허용되지 않은 입력 항목입니다.');
}
export function pageParams(url) {
  const raw = url.searchParams.get('page') ?? '1', page = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(page) || page < 1 || page > 10000) throw invalid();
  const q = text(url.searchParams.get('q') || '', 80);
  return { page, q, limit: 50, offset: (page - 1) * 50 };
}
