# 7단계 실제 구현 및 검증 완료 보고

2026-12-14. 2026-12-14 사용자 승인에 따라 7단계 009·API·화면을 실제 구현하고 개발 Neon·격리·브라우저 검증을 완료했다. 운영 도입과 실무 사용자 검수는 별도다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 중단 상태를 유지한다.

## 1. 실제 구현

품목·위치별 현재고, 불변 재고원장, 수동 입고/출고, 원출고 연결 정상·불량/사용품 반납, 반납 취소, 위치 이동 및 쌍 취소, 관리자 실사 승인·조정·폐기, 기간 수불부, 안전재고/부족 조회, 개별 장비 보관 이력, 변경이력, 현재고·원장·수불부 Excel을 구현했다. 기초재고 직접 입력/XLSX 미리보기→목록 해시 검토 승인→적용을 제공한다.

기존 품목/부서/업무코드·개별 장비 UUID·구매/입고/불량·교환·설치대기 기능을 재사용했다. 정상 검수와 재고 반영, 입고 취소와 역거래를 같은 트랜잭션에 묶었다. 개별 장비 자산/제조번호는 필수가 아니며 내부 UUID로 연결한다. 불량·폐토너는 정상 재고에서 제외한다. 토너는 표준 품목의 수동 수불로만 처리한다.

신규 입고 연계는 관리자가 명시적으로 활성화한 이후 생성된 입고만 대상으로 한다. 활성화 이전 생성된 확정·미확정 입고는 자동 반영하지 않는다. 검증 중의 활성화는 원복했고 현재 실제 신규 입고 연계 설정은 미활성이다. 기존 12개 품목의 추적 플래그도 변경하지 않았다.

## 2. DB 적용·보존·복구

- 개발 DB 이름/실제 연결명/LOCAL 환경과 기존 마이그레이션 체크섬을 확인했다. 009_inventory.sql 1개 적용, 재실행 적용 0개.

- 51→63개 테이블: 재고 신규 12개. 기존 테이블 데이터/코드 삭제·초기화 없음. 기존 입고 함수와 장비/품목/입고 가드는 확장했다.

- 적용 직후 기존 51개 테이블 3,403행의 원문 해시 전부 일치. 가상 자료 검증 후에도 원본 3,403행을 개별 대조해 전부 보존했다. 과거 입고 재고 반영 0건.

- 적용 전 정밀 백업: 51개 테이블·3,403행·FK 132개·시퀀스 12개 격리 복구 일치. 강제 SQL 실패 시 새 테이블 및 기존 함수 변경 전체 롤백 확인.

- 적용/검증 후 정밀 백업: 63개 테이블·3829행·FK 177개·시퀀스 14개. 숫자·JSON 원문/SQL NULL·행 해시·FK·시퀀스 모두 일치.

- 추가 행은 마이그레이션 기록과 P7 검증전용 가상 자료·시험 이력이다. 실패한 검증 시도의 가상 자료도 삭제하지 않았다. P7V_/P7VB_ 코드와 “P7 검증전용 가상” 이름/비고로 구분한다.

- 검증용 추가 계정 9개 모두 중지(활성 0). 기존 계정의 비밀번호/권한/세션을 초기화하지 않았다.

## 3. 시험 결과

|영역|결과|

|---|---|

|전체 자동시험·Edge PC/모바일 회귀|327건 통과, 실패 0, 건너뜀 0|

|실제 Neon API·SQL·브라우저·보존 묶음|15개 검증 통과|

|독립 PostgreSQL 동시성|8개 경합 시나리오, 각 최소 2개 backend 연결 확인|

|동시성 대상|입고 상한·교환 권리·출고 부족·반납 한도·이동·이동 취소·실사 버전·개별 장비 입고 취소|

|실제 브라우저|수동 입출고/반납/이동, Excel, XLSX 승인, PC/모바일, 실제 Neon 저장·새로고침·독립 API 재조회|

|원장/잔액/장비 대사|차이 0|

|기존 v1 파일|58개 해시 불변|

|비밀값 검사|공개 소스·문서 104개에서 실제 설정 비밀값 노출 0|

검증 도중 발견한 새로고침 화면 복원과 백업의 비주키 identity 열 복구 처리를 보완하고 관련 시험을 추가했다. 검토창 시험은 새 양식이 나타난 뒤 확인 체크를 하도록 비동기 대기를 수정했다. 이전 실패 로그는 남겼으며 위 수치는 최종 통과 실행을 기준으로 한다. PGlite 직렬 모사를 실제 PostgreSQL 동시성 증거로 사용하지 않았다.

## 4. 신규·변경 소스

신규:
- apps/oncare-v2/migrations/009_inventory.sql
- apps/oncare-v2/public/inventory.js
- apps/oncare-v2/scripts/exact-backup.mjs
- apps/oncare-v2/src/inventory-api.mjs
- apps/oncare-v2/src/inventory-counts.mjs
- apps/oncare-v2/src/inventory-excel.mjs
- apps/oncare-v2/src/inventory-receipts.mjs
- apps/oncare-v2/src/inventory.mjs
- apps/oncare-v2/tests/phase7-assets.test.mjs
- apps/oncare-v2/tests/phase7-backup.test.mjs
- apps/oncare-v2/tests/phase7-browser.test.mjs
- apps/oncare-v2/tests/phase7.test.mjs

변경:
- apps/oncare-v2/public/app.js
- apps/oncare-v2/public/purchases.js
- apps/oncare-v2/public/style.css
- apps/oncare-v2/scripts/backup-tools.mjs
- apps/oncare-v2/src/application.mjs
- apps/oncare-v2/src/purchases.mjs
- apps/oncare-v2/src/server.mjs
- apps/oncare-v2/tests/phase5-scenarios.mjs
- apps/oncare-v2/tests/phase6-reports.test.mjs

설계/DB/ERD/API/보안/로드맵/사용자 검수/시험/환경·복구 문서도 실제 상태로 갱신했다. 현재 브랜치는 feature/oncare2-stage1-foundation이며 기존부터 apps/docs는 미추적 상태다. 커밋·push·배포는 수행하지 않았다.

## 5. 실행·사용자 검수

프로젝트: C:/Users/user/.codex/visualizations/2026/10/28/01a1811f-401d-73d1-90ab-9315c63079a6/oncare-doc-source/apps/oncare-v2

PowerShell에서 위 폴더로 이동 후 npm start. 접속: http://127.0.0.1:4273/#inventory . 기존 관리자/수리팀 계정을 사용한다. 비밀번호는 이 문서에 기재하지 않는다.

관리자는 품목 관리에서 추적을 명시적으로 켜고 위치를 등록한다. 실제 기준일/기초재고는 아직 미정이므로 임의 입력하지 않는다. 가상 품목으로 정상 10 입고→3 출고→1 정상 반납→2 이동→실사 승인→원장·현재고·장비·Excel을 대조한다. 상세 절차: [사용자 검수 안내](ONCARE_PHASE7_USER_GUIDE.md).

반복 가능한 개발 백업/격리 복구 명령: node --env-file-if-exists=.env scripts/exact-backup.mjs --confirm-environment LOCAL . 백업은 .local/backups에만 보관되며 실제 DB 복원/초기화를 하지 않는다.

## 6. 미검증·제한과 다음 단계

- 실물 기초재고·전환 기준일·실제 병원 자료의 정확성, 실제 담당자 검수는 미확정/미실행이다. 기존 입고 일괄 전환은 별도 승인이 필요하다.

- 실제 Neon에서 핵심 수불·동시성·브라우저를 검증했다. XLSX 기초재고 전체 검수/승인 흐름과 비정상 파일은 격리 브라우저/자동시험에서 확인했으며 실제 병원 파일은 사용하지 않았다.

- 2,000행 최대 업로드의 실무 응답시간·대량 장비 처리·부하 상한은 미검증이다. 거래당 장비 500개, 원장/Excel 조회 10,000행, 변경이력 최근 1,000건 한도가 있다. 대량 자료는 사전 검토·분할이 필요하다.

- 확정 후 원장은 수정/삭제할 수 없다. 후속 출고/반납이나 장비 후속 이력이 있으면 먼저 정리해야 취소할 수 있다. 설치/대여 장비는 회수 확인 후 정상 반납한다.

- 6.5 서비스 경로 분리는 아직 설계 상태다. 실제 스피커/Windows 알림 실기기·Netlify 운영 배포·운영 보안/PITR 훈련은 이번 범위에서 실행하지 않았다.

- 수리 완료/설치/토너 지급 자동 차감, 8단계, 9단계, 운영 DB 변경·운영 배포·GitHub push를 하지 않았다. 사용자 검수 후 별도 지시를 기다린다.

## 7. 로컬 증거

apps/oncare-v2/.local/phase7-implementation/neon-migration.json, migration-verify.json, final-audit.json, neon-validation-final.json, release-tests.log. 백업 복구 최신 결과는 apps/oncare-v2/.local/backups/latest-checks.json. private 백업/이전 설정값은 외부 공유하지 않는다.
