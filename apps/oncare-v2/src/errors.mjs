export class AppError extends Error {
  constructor(status, code, message) { super(message); this.name = 'AppError'; this.status = status; this.code = code; }
}
export const invalid = (message = '입력값을 확인해 주세요.') => new AppError(422, 'INVALID_INPUT', message);
export const denied = () => new AppError(403, 'FORBIDDEN', '접근 권한이 없습니다.');
export const unavailable = () => new AppError(503, 'SERVICE_UNAVAILABLE', 'DB 또는 서버 설정을 확인해야 합니다. 관리자에게 문의해 주세요.');
export function assert(condition, error) { if (!condition) throw error; }
