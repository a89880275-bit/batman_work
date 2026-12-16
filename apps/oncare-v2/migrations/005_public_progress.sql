-- 기존 진행코드는 기본 비공개로 유지합니다. 관리자가 검토한 코드만 현장에 공개합니다.
ALTER TABLE progress_codes ADD COLUMN portal_visible boolean NOT NULL DEFAULT false;
