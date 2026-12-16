# OnCare 2.0 1단계 DB 및 초기 계정 준비

작성일 2026-12-04. OnCare 전용 개발/TEST DB만 대상으로 하며 기존 운영 DB·데이터에 실행하지 않는다. 실제 수행 결과는 [1단계 보고서](ONCARE_PHASE1_REPORT.md)에 구분해 기록한다.

## 1. 대상 확인과 마이그레이션

먼저 `.env`의 DATABASE_URL과 DB_DATABASE_NAME, APP_ENV를 확인한다. DB_DATABASE_NAME은 URL의 실제 DB명과 같아야 한다. 실행 CLI는 `--confirm-environment LOCAL` 또는 TEST를 요구하며 PRODUCTION은 거절한다.

```powershell
cd <프로젝트루트>/apps/oncare-v2
pnpm migrate --confirm-environment LOCAL
```

001_foundation.sql은 사용자/권한/부서/세션·실패제한·코드/문구/설정·감사만 생성하고, 002_initial_codes.sql은 사용자 지시의10업무/12장비/8세부/5기본상태·증상11/처리6문구 및 잠긴 시간대/조회주기를 등록한다. 실제 부서·계정·수리/구매/재고 데이터는 만들지 않는다.

schema_migrations의 파일 checksum·transaction advisory lock·app_environment 표식으로 재실행·파일변조·환경혼동을 검사한다. 같은 파일은 재적용하지 않으며 초기코드 ON CONFLICT DO NOTHING으로 기존 수정값을 덮어쓰지 않는다. SQL은 배포/서버 시작에서 자동 실행하지 않는다. 최초 대상은 사용자 확인이 필요하며 DB 이름 확인만으로 Neon 프로젝트의 동일성을 추정하지 않는다.

## 2. 최초 관리자 또는 가상6계정

두 방식 중 하나를 빈 계정 DB에서 선택한다. 자동 생성이나 소스의 공통 기본암호는 없다.

### A 실제 사용할 최초 개발 관리자

BOOTSTRAP_LOGIN_ID/BOOTSTRAP_DISPLAY_NAME/BOOTSTRAP_PASSWORD를 사용자 프로세스 환경에만 설정하고 아래 명령을 실행한다. 비밀번호는 터미널의 마스킹 입력 등 안전한 방법으로 넣고 실행 후 환경에서 지운다. 실제 값 예시는 문서에 넣지 않는다.

```powershell
pnpm bootstrap-admin --confirm-environment LOCAL
```

사용자가 이미 존재하면 bootstrap은 거절한다. 로그인 후 암호를 변경해야 하며, 서버에는 scrypt 해시만 저장한다. 이후 계정 초기화는 관리 UI를 사용한다. 분실/비상복구 절차는 별도 승인 없이 DB를 직접 덮어쓰는 방식으로 제공하지 않는다.

### B 개발 검증용 관리자1·수리팀2·부서3

```powershell
pnpm seed:test --confirm-environment LOCAL --allow-test-seed
```

테스트 병동/테스트 외래/테스트 행정부서와 test.admin/test.tech1/test.tech2/test.ward/test.clinic/test.office를 만든다. 개인별 임시 암호는 실행 때 무작위 생성하고 `.local/test-accounts.json`에만 저장한다. 콘솔·Git·public에는 출력/저장하지 않는다. 이는 개발용 최초접속 파일로 평문 임시 암호를 포함하므로 사용자만 접근하도록 Windows ACL/보관을 관리하고 운영에서 사용하지 않는다.

첫 로그인에서 암호를 변경한다. 검증 스크립트가 개발 계정 암호를 변경하면 같은 로컬 파일을 갱신해 실제 로그인 암호와 맞춘다. 기존 파일을 임의 덮어쓰거나 새 계정과 섞지 않는다. 테스트 seed는 기존 가상계정을 보존하고 다른 계정이 섞인 DB에는 새로 주입하지 않는다.

## 3. 스키마·계정 권한

모든 코드/부서/사용자는 고유코드·FK·사용여부·표시순서/버전·작성/수정시각을 관리한다. 과거 참조를 보존하도록 물리삭제 API가 없고 기본상태 의미 변경/감사변조·삭제를 trigger로 거절한다. 앱 경로에서 관리자 마지막1명의 중지/권한해제를 transaction mutex로 막는다.

DB owner는 trigger/권한을 바꿀 수 있으므로 절대 불변 보장을 뜻하지 않는다. 후속 호스팅 전 마이그레이션 owner와 최소권한 API 계정의 역할 분리를 설정·검증한다. 계정 비활성·비밀번호 초기화·권한/부서 변경은 기존 세션을 회수한다.

## 4. 검증과 보존

단일 PGlite 엔진 시험, 실제 Neon 연결/pg transaction, 실제 브라우저를 구분한다. 실제 Neon 통합검증은 사용자 승인된 개발 DB에서만 명시 실행하고 검증용 코드/계정을 물리삭제하지 않는다. 기존 localStorage·Excel·v1은 이관/초기화하지 않는다.

DB 백업·복원·운영 계정/MFA·보존기간·별도 TEST 호스팅은 이번 단계의 미검증/추가 설정 항목으로 남긴다. DB 접속정보를 보고서나 API 오류에 넣지 않는다.


## 2026-12-14 — 승인된 7단계 실제 적용 완료
2026-12-14 사용자 승인에 따라 7단계 009·API·화면을 실제 구현하고 개발 Neon·격리·브라우저 검증을 완료했다. 운영 도입과 실무 사용자 검수는 별도다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 중단 상태를 유지한다. 실제 DB63테이블/001~009, 기존51테이블3,403행 보존, 과거 입고 자동 반영0. 327개 자동시험 및 실제 Neon15개 검증(독립 연결 경합8종) 통과. 실제 기초재고/전환일은 미정, 신규 입고 연계는 관리자 명시 활성화가 필요하다. [실제 구현 보고](ONCARE_PHASE7_IMPLEMENTATION_REPORT.md), [사용자 검수](ONCARE_PHASE7_USER_GUIDE.md).


### 7단계 로컬 명령
앱 폴더에서 npm run migrate -- --confirm-environment LOCAL (현재009는 재실행시 적용0). 변경 전후 node --env-file-if-exists=.env scripts/exact-backup.mjs --confirm-environment LOCAL 로 읽기 전용 백업과 메모리 격리 복구를 확인한다. .local/backups는 비공개 로컬 보관만 허용한다. 실제 DB 복원·초기화 명령은 제공하지 않는다.
