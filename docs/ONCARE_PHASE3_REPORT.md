# OnCare 2.0 3단계 구현·검증 보고

작성일 2026-12-05. 사용자 첨부 3단계 지시서 1~24항을 기준으로 현장 웹 신청·자가조치·기존 수리업무 연계를 구현했다. 개발환경 검증 결과이며 운영 배포 승인을 뜻하지 않는다. 최종 수치와 미검증 사항은 문서 끝의 결과표를 함께 확인한다.

## 1. 선행 확인과 보호 범위

개발 브랜치 feature/oncare2-stage1-foundation에서 기존 1~2단계 소스와 보고서·로컬78개 성공 로그를 확인했다. 작업 전 실제 Neon의 DB 이름 일치·LOCAL 표식·공통/수리 테이블20개와 001~003 적용 상태를 확인하고 관리자/수리팀 인증을 재검증했다. 기존 원본 v1 추적파일58개, 배포설정·운영 URL·원본 Excel·실사용 브라우저 localStorage와 기존 업무 데이터의 삭제/초기화는 하지 않는다.

## 2. 실제 구현 기능

- DEPARTMENT 공용 인증 재사용, 로그인 부서 자동 표시, 현장 전용 메인과 3개 주요 메뉴·부서별 실제 웹 신청 집계.
- DB 장비 코드/아이콘/순서/사용 여부, 장비별 여러 활성 텍스트 가이드, 없음/해결/미해결/조치 어려움 흐름.
- 가이드 관리자 신규·수정·중지/재개·순서·검토 확인·현장 미리보기, 변경 버전과 당시 내용 보존.
- 이름/위치/증상 필수 웹 신청, 모델/자산/설명/긴급 선택, 기존 repair_requests/history/번호 sequence/명령 재시도 재사용.
- 신청 완료 안내, 최근30일 자기 부서 웹 신청 목록, 날짜 제한 없는 미완료, 상세·실제 진행시간·공개용 처리결과, 접수 전 취소.
- 수리팀 신규 웹 건수/목록·신청자/위치/자가조치/긴급/대기시간, 담당자 지정 접수와 기존 시작·완료·취소·재처리 연계.
- 부서 ID 서버 결정·필드 허용 목록·타부서 직접 ID 차단, 내부 메모/감사 비공개, 선별 공개 진행상태, 요청 빈도 제한과 중복·경합/롤백 보호.

사진·파일·거래명세서·재고·자산 상세·알림음·자동 팝업·폴링·재알림·Push·Agent·메신저는 구현하지 않았다. 전화접수는 계속 독립 사용한다.

## 3. DB 마이그레이션

004_portal.sql은 기존 repair_requests에 public_resolution/urgent/selfcare_result를 추가하고 selfcare_guides, selfcare_guide_versions, selfcare_logs, portal_rate_windows 4개 테이블을 생성한다. 005_public_progress.sql은 progress_codes.portal_visible을 기본 false로 추가한다. 기존 적용 001~004 파일의 checksum을 변경하지 않고 확장하며 전체 테이블은24개다.

가이드는 기본 비활성, 활성 저장에는 관리자 검토 확인이 필요하다. 수정 때 새 버전 snapshot을 추가한다. 자가조치 결과는 부서/계정/장비/버전/당시안내/결과/확인일시를 보존하며 수리업무 연결은 한 번만 허용한다. RESOLVED는 repair_id를 가질 수 없다. NO_GUIDE는 실제 활성 가이드 부재를 서버가 확인한다. 이력·버전은 삭제/수정 방지 trigger로 보호한다. 신규 테이블과 조회 인덱스/FK/제약을 추가했으며 기존 업무를 복사하거나 삭제하지 않는다.

## 4. 웹 신청과 처리 연계

WEB/NORMAL/REQUESTED, 서버 요청시각, 세션의 부서/등록계정, 장애수리01, 미지정 담당자, null 접수/시작/완료로 기존 통합 테이블에 저장한다. 전화/간편완료 API의 PHONE/DIRECT·담당자 필수 검증은 유지한다. 자가조치 확인은 같은 부서/계정/장비의 미연계 결과여야 하며 RESOLVED 확인으로 신청할 수 없다. 가이드가 있다고 NO_GUIDE로 우회하면 차단한다.

신청·자가조치 연계·최초 처리이력·감사·명령 성공응답을 단일 transaction으로 저장한다. 기존 repair_commands의 계정별 command_id와 본문 해시를 재사용한다. 같은 요청 재전송은 동일 성공 결과, 다른 본문은 충돌이다. 하나의 확인 로그를 다른 명령으로 재사용해 이중 신청할 수도 없다.

접수는 REQUESTED→ACCEPTED 한 행을 잠그고 expected_version 검증 후 담당자/접수일/이력을 저장한다. 현장 취소는 자기 부서 WEB/REQUESTED에서만 사유를 받아 CANCELLED로 변경한다. 두 직원 동시 접수, 현장 취소와 접수 경합은 한 변경만 성공한다. 업무번호·기존 신청행은 유지한다. 이후 기존2단계 시작·완료·재처리·미완료·엑셀을 사용한다.

웹 신청이 서버 초 단위로 등록되므로 기존 처리창의 datetime-local에 초 입력을 허용하여 같은 분 내 완료시각이 신청보다 앞서는 문제를 방지했다. 기존 날짜 입력은 계속 허용하며 미확인 접수·시작시간을 새로 만들지 않는다.

## 5. 현장 공개 경계

현장 조회는 department_id를 세션에서 가져오며 WEB 조건을 반드시 적용한다. 클라이언트 부서 필드 입력은 허용하지 않는다. 다른 부서 ID/명령번호 접근은404, 수리팀/관리자 및 내부 마스터 API는403이다. 부서 공유 계정은 같은 부서 신청을 접수 전에 취소할 수 있다는 한계가 있다.

현장 응답은 신청 식별/버전·신청정보·실제 상태시간·자가조치 결과·긴급·공개용 결과·공개 허용 진행명만 명시 SELECT한다. 내부 resolution/remarks/cost/assigned_user_id/created_by/전체 history/감사를 반환하지 않는다. 전화·자체업무는 같은 부서여도 공개하지 않는다. 공개용 처리결과는 별도 필드이며 내부 문장을 자동 복사하지 않는다. 재처리하면 이전 공개 결과를 비워 현재 상태와 혼동을 줄인다.

005의 portal_visible은 기존 코드를 전부 기본 비공개로 유지한다. 관리자가 선별하고 현재 사용 중인 코드의 이름만 public_detail_status에 표시한다. 중지/공개 해제/완료·취소 시 숨기며 내부 이력은 남는다. 부서가 일반 reference/progress-codes·resolution-templates·work-types API로 내부 코드를 우회 조회하는 것도 차단했다.

## 6. 가이드·UI·네트워크 오류

가이드와 신청은 DOM/textContent 기반이며 가이드는 HTML 태그 입력을 거절한다. 내용은 일반사용자가 안전하게 확인 가능한 외부 전원·케이블·표시 메시지 범위를 전제로 한다. 실제 운영 가이드는 수리팀 검토/병원 승인이 필요하다. 개발 예제는 가상 테스트 제목과 주의 문구를 사용하며 운영환경 자동 주입은 없다.

현장 모바일 화면은 큰 장비/결과 버튼, 최소 필수입력, 이전 단계 입력 유지, 필수 안내·실패 입력 보존·중복 버튼 차단을 제공한다. 저장 전 개인정보 초안은 메모리만 사용한다. sessionStorage에는 사용자별 미확인 명령 UUID만 저장하고 복구 endpoint로 서버 결과를 확인한다. 이름·증상·목록·비밀번호는 브라우저 저장소에 저장하지 않는다. 이탈 승인 시 미저장 초안은 다시 입력해야 한다. 이는 브라우저를 업무 DB로 사용하는 기능이 아니다.

자가조치 결과도 응답 유실 시 동일 결과/명령으로 재시도한다. 웹 신청의 실제 응답을 차단한 뒤 새로고침 복구 및 같은 업무 한 건 유지까지 실제 브라우저에서 시험했다. 신청 완료에는 알림 발송 문구가 없고 긴급은8750 안내와 즉시대응 비보장을 표시한다.

## 7. 기술·보안

기존 Vanilla HTML/CSS/JS, Node.js22 이상, pg8.23.1, PostgreSQL/Neon을 유지한다. 실제 검증은 번들 Node24·Edge와 격리 PGlite를 구분한다. 새 운영 의존성은 추가하지 않았다. scrypt·쿠키·CSRF·Origin·세션/계정 중지 보호를 재사용하고 쓰기 transaction 안에서도 사용자/부서/세션을 재검증한다. SQL 값은 바인딩, 필드/정렬은 allowlist다.

부서 단위 DB 빈도창으로 개발 안전값 신청30건/10분, 자가조치200건/10분을 적용한다. 성공 명령 재전송은 중복 차감하지 않는다. 운영 한도·보관기간·대규모 부하는 미확정이다. 빈도 검증은 자기 가상 부서의 임시 카운터를 복원하며 기존 업무 이력을 삭제하지 않는다. 비밀번호/DB 주소/세션 비밀은 보고서·프런트엔드에 넣지 않는다.

## 8. 실행·테스트 계정·직접 검수

[3단계 사용자 안내](ONCARE_PHASE3_USER_GUIDE.md)에 실행 명령과 http://127.0.0.1:4273 접속, 현장 A/B의 .local/phase3-test-accounts.json, 기존 수리팀/관리자의 .local/test-accounts.json 확인 방법을 정리했다. 현장과 수리팀은 별도 브라우저/프로필로 같은 URL에 접속한다.

현장: 프린터→해결 확인(업무0)→미해결/조치 어려움 신청→신청 상세/접수 전 취소. 수리팀: 신규 웹→담당 접수→시작→공개 결과·완료. 현장: 새로고침→공개 상태/결과 확인. 관리자: 가이드 등록/검토 활성/수정/미리보기/중지, 세부 진행상태 공개 선택. 이후 기존 전화·간편완료·미완료·엑셀을 확인한다.

## 9. 미검증·추가 결정·4단계

독립 TEST HTTPS·Netlify 실제 배포, 실제 병원 단말/휴대기기/모든 브라우저 엔진·병원망·접근성 전면감사·부하/응답시간 목표, 운영 DB 최소권한 분리·백업복원·보관/파기·Windows 계정파일 ACL, 병원 외부클라우드 승인은 별도 검증/승인 대상이다. Edge 분리 컨텍스트는 독립 로그인 세션 증거이며 모든 브라우저 전종 시험은 아니다.

운영 가이드 승인 책임자, 세부 진행명/공개 결과 작성 기준, 신청자 이름·자유입력 보관기간, 야간/휴일·긴급 대응, 공유 부서 계정 취소 정책, 가이드 확인 유효기간/수정 후 재확인, 빈도 한도, 운영 개시·시범부서·역할 책임을 확정해야 한다. 운영정책을 임의 확정하거나 알림 기능을 선행 구현하지 않았다. 4단계는 사용자 검수와 명시 승인 전 시작하지 않는다.

## 10. 최종 검증·파일 목록

아래에는 실제 실행 결과를 기록한다. 정적 점검·격리 SQL·실제 Neon·실제 브라우저 증거를 구분하며 미실행을 통과로 집계하지 않는다.

### 실제 실행 결과

| 구분 | 최종 결과 | 범위 |
|---|---|---|
| 로컬 전체 | 139 PASS / 0 FAIL / 0 SKIP | 기존1~2단계78개와3단계·공개 경계, 상위 묶음 포함 |
| Neon 필수 | 50개 항목 PASS / 실패0 | API/SQL, 선행2개와상위1개포함 Node53 PASS |
| Neon 화면 | 5개 조작 PASS / 실패0 | PC·모바일·독립로그인, 선행/상위포함 Node8 PASS |
| Neon 공개 경계 | API/SQL2+실제 관리자UI1 PASS | 상위묶음포함 Node4 PASS |
| 최종 의존성 조회 | No known vulnerabilities found | pnpm audit --prod --audit-level high, 보안인증을 뜻하지 않음 |

상세 T01~T50과 화면 근거는 [검증 체크리스트](ONCARE_TEST_CHECKLIST.md)에 기록했다. T41/T42는 실제 PC/모바일 조작을 별도 검증했고 T50 전체회귀는 로컬 전체실행을 근거로 한다. 모든 기능을 서로 다른 시험 출력의 단순합으로 늘리지 않는다. 자동시험의 독립 브라우저는 Edge 분리 컨텍스트이며 모든 엔진·실기기 시험은 아니다.

실제 POST 응답 유실 후 새로고침 서버복구·단일업무, 가이드해결업무0건·미해결/어려움 연계, 타부서 ID/명령404와 역할403, 내부메모/공개결과 분리, 동시접수 및 취소/접수 중한변경만성공, 버전snapshot/이력 불변, 세션만료/중지·429·DB실패 롤백을 확인했다. 기존전화/사후완료/미완료/엑셀도 회귀 통과다.

이번3단계의 최종 기능시험에서 실패/미실행은0이다. 개발 중 보완한 사항은 새웹의 초단위 시각 처리, 자기 명령 복구, 자가조치 결과 재시도 키 유지, 공개 진행정보 기본off/내부마스터 우회차단이다. 앞선2단계 실패 이력은 기존 보고서에 그대로 보존한다.

개발 DB에는 가상 부서A/B·계정, 프린터용지/출력·PC전원·모니터 연결 예제와 사용중지 검증 가이드·장비/진행코드 및 가상 업무/자가조치 이력이 남는다. 기존 자료를 초기화/삭제하지 않았다. 가상 예제는 실제 운영 가이드가 아니며 앱 시작·운영 배포에서 자동 생성하지 않는다. 작업 완료 후 원본/비밀노출/연결 최종검사 결과를 아래에 기록한다.

### 신규 및 변경 파일

신규12개: migrations/004_portal.sql, migrations/005_public_progress.sql, src/portal.mjs, public/portal.js, tests/phase3-scenarios.mjs, tests/phase3.test.mjs, tests/phase3-browser.mjs, tests/phase3-browser.test.mjs, tests/phase3-visibility.mjs, tests/phase3-visibility.test.mjs, scripts/verify-phase3.mjs, scripts/verify-phase3-visibility.mjs.

수정: src/application.mjs(라우팅), src/repairs.mjs(공통 명령/이력 재사용·웹접수·공개결과), src/store.mjs(공개코드/참조권한), public/app.js(역할화면/관리/초입력), public/repairs.js(신규웹·접수·공개용결과), public/style.css, public/index.html, README.md, tests/browser.test.mjs, tests/phase2-browser.mjs. package/lock·기존인증/DB연결·001~003·기존Netlify배포설정은 변경하지 않았다.

기존문서9개(DB/ERD/API/UI/흐름/보안/검증/변경이력/미결정)를 갱신하고 PHASE3_REPORT와 PHASE3_USER_GUIDE를 추가했다. 앱 전체 유지 파일 목록은 비밀값/의존성/로컬증거를 제외하여 아래에 기록한다.
- `apps/oncare-v2/.env.example`
- `apps/oncare-v2/.gitignore`
- `apps/oncare-v2/migrations/001_foundation.sql`
- `apps/oncare-v2/migrations/002_initial_codes.sql`
- `apps/oncare-v2/migrations/003_repairs.sql`
- `apps/oncare-v2/migrations/004_portal.sql`
- `apps/oncare-v2/migrations/005_public_progress.sql`
- `apps/oncare-v2/netlify/functions/api.mjs`
- `apps/oncare-v2/netlify.toml`
- `apps/oncare-v2/package.json`
- `apps/oncare-v2/pnpm-lock.yaml`
- `apps/oncare-v2/public/app.js`
- `apps/oncare-v2/public/assets/ilsan-cha-logo.svg`
- `apps/oncare-v2/public/index.html`
- `apps/oncare-v2/public/portal.js`
- `apps/oncare-v2/public/repairs.js`
- `apps/oncare-v2/public/style.css`
- `apps/oncare-v2/README.md`
- `apps/oncare-v2/scripts/bootstrap-admin.mjs`
- `apps/oncare-v2/scripts/check-db.mjs`
- `apps/oncare-v2/scripts/guard.mjs`
- `apps/oncare-v2/scripts/migrate.mjs`
- `apps/oncare-v2/scripts/seed-phase2.mjs`
- `apps/oncare-v2/scripts/seed-test.mjs`
- `apps/oncare-v2/scripts/verify-live.mjs`
- `apps/oncare-v2/scripts/verify-phase2.mjs`
- `apps/oncare-v2/scripts/verify-phase3-visibility.mjs`
- `apps/oncare-v2/scripts/verify-phase3.mjs`
- `apps/oncare-v2/src/application.mjs`
- `apps/oncare-v2/src/auth.mjs`
- `apps/oncare-v2/src/bootstrap.mjs`
- `apps/oncare-v2/src/config.mjs`
- `apps/oncare-v2/src/database.mjs`
- `apps/oncare-v2/src/errors.mjs`
- `apps/oncare-v2/src/migrations.mjs`
- `apps/oncare-v2/src/portal.mjs`
- `apps/oncare-v2/src/repair-export.mjs`
- `apps/oncare-v2/src/repairs.mjs`
- `apps/oncare-v2/src/security.mjs`
- `apps/oncare-v2/src/server.mjs`
- `apps/oncare-v2/src/store.mjs`
- `apps/oncare-v2/src/validation.mjs`
- `apps/oncare-v2/tests/browser.test.mjs`
- `apps/oncare-v2/tests/foundation.test.mjs`
- `apps/oncare-v2/tests/helpers.mjs`
- `apps/oncare-v2/tests/phase2-browser.mjs`
- `apps/oncare-v2/tests/phase2-browser.test.mjs`
- `apps/oncare-v2/tests/phase2-scenarios.mjs`
- `apps/oncare-v2/tests/phase2.test.mjs`
- `apps/oncare-v2/tests/phase3-browser.mjs`
- `apps/oncare-v2/tests/phase3-browser.test.mjs`
- `apps/oncare-v2/tests/phase3-scenarios.mjs`
- `apps/oncare-v2/tests/phase3-visibility.mjs`
- `apps/oncare-v2/tests/phase3-visibility.test.mjs`
- `apps/oncare-v2/tests/phase3.test.mjs`
- `apps/oncare-v2/tests/security.test.mjs`

### 최종 보호 확인

.env의 DB 이름/URL/실제 연결 대상 일치, LOCAL 표식, 마이그레이션001~005·테이블24개, 원본추적58개 변경0·원본Excel hash동일, 비밀값노출0·문법오류0·문서링크오류0을 확인했다. 최종 로컬 HTTP 화면200·현장목록200·부서의수리팀API403을 확인했다. Git제외 로컬증거는 phase3-final-checks.json에 기록한다.
