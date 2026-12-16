# OnCare 2.0 2단계 구현·검증 보고

작성일 2026-12-04. 사용자 첨부 2단계 개발지시서 1~26항 기준. 본 문서의 최종 검증표와 미검증 항목을 함께 확인한다. 운영 배포·GitHub push·3단계 착수는 포함하지 않는다.

## 구현 범위

수리팀과 관리자용 전화접수, 완료업무 간편등록, 전체/미완료/완료 공통 목록, 업무 상세/수정, 담당자 변경, 처리 시작·완료·취소·재처리, 장애/처리 문구, 처리이력, 서버 검색·페이지·정렬, 6종 기초집계, 조건별 XLSX 다운로드를 구현했다. 부서 계정의 모든 수리업무 API 및 엑셀 접근은 차단한다.

현장 신청·자가조치 신청 연계·실시간 알림·구매·재고·토너·개별 자산/외주 전용 대장·AI는 구현하지 않았다. 원본 앱과 운영 URL은 변경하지 않는다.

## 기존 자료 재확인과 매핑

실제 원본 `C:/Users/user/Downloads/한울정보넷 26년12월 업무일지  .xlsx`를 read_only/data_only로 다시 읽었다. 1201·1202·1203의 A3:H3 헤더와 각 4~45행 숫자번호 42행을 재확인했다. 해시는 기존 분석의 `f59e6edaef85872fc87ff0b5dd3bc408aaa0ca18d0692bc009d8394c95fac7b5`와 같다. 원본을 저장/수정하거나 행을 DB로 이관하지 않았다. 설치·토너 시트는 후속 범위다.

| 원본 | 신규 항목 | 적용 |
|---|---|---|
| A No. | repair_no / 출력 No. | 업무번호는 DB sequence, 출력 순번은 조회결과 순서 |
| B 장애 접수일 | requested_at | 실제 일시를 입력, 원본의 공란·연도는 추정하지 않음 |
| C 완료 / 미완료 | status | 5개 기본상태, 공란 원본을 자동 완료 처리하지 않음 |
| D 부서명 | department_id | 기초 부서 FK, 이름·위치 혼합 원본은 담당자 검수 후 이관 |
| E 모델명 | model_name | 제조사·장비구분·자산번호와 분리 |
| F 접수[의뢰]내역 | symptom | 업무 당시 텍스트 보존 |
| G 처리내역 | resolution | 완료 시 필수, 문구 마스터 수정과 독립 |
| H 비고 | remarks | 자유입력 개인정보 최소화 안내 |

## DB와 처리 방식

`003_repairs.sql`은 기존 001/002 checksum을 유지하면서 repair_requests, repair_history, repair_commands 3개 테이블과 업무번호 sequence·FK·인덱스·보호 trigger를 추가한다. 기존 데이터 삭제나 초기화는 없다. 개발 장기 미완료 기준은 기존 값이 null일 때에만 7일로 설정한다. 이미 지정한 값은 유지한다.

repair_requests 한 행을 유지하고 상태와 version을 갱신한다. 상태 변경/주요정보/담당자/처리내용/세부상태/취소·재처리 사유는 추가전용 repair_history에 snapshot·diff·작업자·서버시각으로 기록한다. 변경과 이력·감사·성공응답 보존은 단일 트랜잭션이다. DB 오류 시 전체 롤백한다.

업무번호는 PostgreSQL sequence로 발급하므로 동시 등록에 고유하다. 번호는 결번을 허용하며 재사용하지 않는다. 변경 시 행 잠금과 expected_version을 검사한다. UUID command_id와 본문 해시를 계정별 보존하고 같은 요청의 재시도는 같은 성공응답을 돌려준다. 같은 키에 다른 본문은 409다. 이중 클릭·응답 유실이 새 업무를 생성하지 않는다. 업무·이력·명령의 물리삭제와 이력·명령 수정은 DB trigger로 차단한다.

## 업무·화면

NORMAL의 최초 상태는 ACCEPTED이며 PHONE/DIRECT를 선택할 수 있다. QUICK_COMPLETE는 최초 COMPLETED이며 실제 발생/완료일과 시스템 등록일을 구분한다. 알 수 없는 접수·시작일은 null이다. WEB/REQUESTED는 스키마에 미래 확장을 위해 남기되 이번 작성 API에서는 WEB을 받지 않는다.

접수→처리 중→완료, 접수→완료, 접수/처리 중→취소, 완료→처리 중만 지원한다. 취소·재처리·담당자 변경 사유는 필수다. 완료·취소는 직접 편집을 제한하며 완료 정정 전용 규칙은 미확정이다. 완료/취소에서 현재 세부 진행코드는 해제하지만 이력은 유지한다. 과거 담당자 계정이나 코드가 중지되어도 과거 FK·이력은 유지한다.

목록은 PC 테이블과 내부 가로 스크롤, 모바일 등록·조회, 필수표시·문구추가·부서검색·최근부서·연속등록·중복버튼 차단·오류입력 유지·미저장 확인을 제공한다. 처리이력 메뉴도 같은 목록을 재사용한다. 업무번호 선택 또는 더블클릭으로 상세와 이력을 연다.

미완료 전용 목록은 기본 날짜 제한 없이 신청/접수/처리 중을 조회한다. 전월 업무도 한 행·한 번호로 남고 KST 날짜차를 경과일로 표시한다. 과거 기준일 조회는 해당 종료시각 이전에 시스템이 기록한 마지막 이력 snapshot을 사용한다. 사후 입력을 과거에 존재했던 것으로 만들지 않으며 당시 마스터 표시명 복원은 범위에 포함하지 않는다.

통계는 업무 고유행 기준이다. 당일/당월 발생은 requested_at, 당일/당월 완료는 현재 COMPLETED의 completed_at, 취소 제외다. 재처리 중에는 이전 완료실적에서 빠지고 재완료일에 다시 포함하는 현재 유효상태 방식이다. 마감 실적 고정 정책은 담당자 확인이 필요하다. 일별 목록은 당일 발생·당일 유효 완료·이전 미완료 합집합으로 중복 제거한다.

## 엑셀 출력

기존 A~H 순서를 유지하고 업무번호·업무구분·장비·담당자·완료일·경로를 뒤에 추가한다. 검색조건 전체 결과를 출력하며 화면 pagination으로 자르지 않는다. 10,000건 초과는 명시 오류로 조건 축소를 요청한다. 헤더/테두리·열너비·줄바꿈·고정헤더·인쇄 반복행·가로 A4를 설정한다. 긴 셀은 Excel에서 행높이를 조정해야 전체가 보일 수 있다.

모든 사용자 자유입력 값은 OOXML inlineStr이며 수식 요소로 만들지 않는다. XML escape와 제어문자 제거를 적용한다. 기존 소스의 의존성 없는 XLSX 구조를 별도 서버 모듈로 확장하여 신규 라이브러리를 추가하지 않았다. 파일 구조/스타일/헤더·전체건수·수식 없는 결과를 별도 읽기 검증한다. 실제 병원 Excel 버전에서의 출력 최종 검수는 사용자 확인 대상이다.

## 보안·운영 경계

기존 scrypt·HttpOnly/SameSite·CSRF·Origin·세션/계정 재검증을 그대로 적용한다. SQL 값은 바인딩하고 정렬/동적 컬럼은 서버 allowlist만 쓴다. UI는 textContent/DOM 생성으로 자유입력 HTML을 실행하지 않는다. mutation 트랜잭션 안에서도 현재 직원유형·계정·세션을 재확인한다. 상세 변경문은 권한 있는 업무이력에만 보존하고 일반 로그에 본문·비밀값을 출력하지 않는다.

현재 별도 리뉴얼 브랜치의 apps/oncare-v2 및 docs만 변경한다. root 배포설정·기존 업무데이터·실사용 브라우저 localStorage·원본 Excel·환경변수 비밀값을 수정하지 않는다. 개발 가상업무는 명시 검증에서만 생성하며 앱 시작/운영환경에는 자동 주입하지 않는다.

## 실행과 사용자 검수

[사용자 안내](ONCARE_PHASE2_USER_GUIDE.md)에 실행 명령, http://127.0.0.1:4273 접속, 개발계정 파일, 직접 검수 13단계를 정리했다. 현재 계정 비밀번호 값은 보고서에 넣지 않는다. 실행 환경은 Node 22 이상, 실제 검증 런타임은 번들 Node 24·pg 8.23.1·Edge이며 PostgreSQL/Neon과 격리 PGlite를 구분한다.

## 추가 확인과 3단계

마감 월 실적 변동/고정, 대리 수정·완료 세부 권한, 완료 후 정정과 재처리 구분, 실제 장기 미완료 기준, 데이터/명령·이력 보관기간과 백업복원, 운영망·성능 목표, 독립 TEST HTTPS 및 Netlify 실배포, 병원 보안 승인은 별도 확인이 필요하다. 개발 검증을 운영준비 완료로 보고하지 않는다. 사용자 직접 검수 및 명시 승인 전 3단계를 시작하지 않는다.

## 최종 검증 결과와 파일 목록

개발 구현·검증을 완료했다. 다음 결과는 개발환경의 확인 범위이며 운영준비 완료를 의미하지 않는다.

### 최종 실행 결과

- 개발 Neon: DB 이름 일치·LOCAL 표식 확인, 003 적용/재실행 통과. 전체 테이블 20개(1단계17+2단계3), 001/002 checksum 보존.
- 로컬 전체 회귀: Node 집계 78 PASS / 0 FAIL / 0 SKIP(상위 묶음 포함). SQL/API·1단계 보안·Edge PC/모바일을 포함한다. 마지막 출력/표시 보완의 관련 재검증은 별도 로그에 기록한다.
- Neon 필수 T01~T40: 40 PASS / 0 FAIL. 실제 2인 동시등록·동시수정409·중복완료409·같은명령 재시도·실패 롤백·세션 유휴만료·부서 접근차단을 포함한다.
- Neon 실제 화면 재검증: 독립 실행 5개 조작시나리오 PASS, 선행 DB/로그인/기초정보·마이그레이션 재실행2개 PASS. 이 실행의 Node 출력은 상위 묶음 포함8 PASS/0 FAIL/0 SKIP이다. 앞의40개를 같은 실행에서 다시 돌렸다고 합산하지 않는다.
- 실제 UI에서 부서검색·문구선택/수정/연속추가·전화/사후완료·필수/역전시각 오류입력 유지·담당변경·시작·완료·재처리·새로고침·독립 세션·미저장 확인·모바일/XSS 안전·XLSX 다운로드를 확인했다.
- 최종 실제 XLSX: 검색 전체31건(페이지20 초과), 원본 A~H 헤더 일치, 총14열, 날짜형(d)/yyyy-mm-dd hh:mm·줄바꿈·테두리·고정행 확인. 수식모양 자유입력31건은 수식셀0개다. Artifact Tool 읽기 전용 PNG 렌더도 확인했다.
- 최종 일별51건/월별50건(해당 시험시점)은 서버 전체 조회건수와 일치했다. 일별15열의 당일발생/당일완료/이전미완료 구분, 월별14열의 제목, 날짜형·수식셀0개를 독립 확인했다.
- 운영 의존성 pnpm audit --prod --audit-level high: No known vulnerabilities found. 전면 보안 인증을 뜻하지 않는다.
- 원본 추적소스58개 변경0, 원본Excel SHA 동일, 실제 비밀값 소스/문서 노출0, 문법오류0·문서링크오류0을 확인했다. .env/.local/node_modules는 Git 제외다. commit/push/운영배포는 없다.

검증 보완 이력: 최초 브라우저 선택상자의 명확한 접근성 이름을 추가했다. 만료 시험의 session: HMAC 접두어를 고쳤다. 출력용21건을 한번에 준비하던 테스트가 개발 풀(max5) 대기에 걸려 출력 준비는 순차로 바꾸고 필수 동시성은 별도2인으로 시험했다. Neon 실제 저장은 여러 DB 왕복으로 수초가 걸려 브라우저 대기 기준을 보완했다. 과거 완료업무가 첫페이지에 없을 때 검색해 확인하도록 시험을 고쳤다. 저장결과 안내 영역도 유지한다. 최초 실패는 최종 결과와 구분하며, 21명 이상 부하 성능을 통과했다고 보고하지 않는다.

개발 DB에는 명시적으로 생성한 가상 업무와 재검증 이력이 남아 있다. 실제 병원 데이터는 이관하지 않았다. 전화/처리/완료/전월/취소/재처리/사후등록과 별도 [2단계 가상 예제] 부품대기·외부수리대기·전달대기를 포함한다. 테스트 데이터는 삭제·초기화하지 않았으며 업무 시작 시 자동 생성되지 않는다. scripts/seed-phase2.mjs는 LOCAL/TEST 확인과 --allow-test-seed 명시 실행만 허용하고 로컬 계획파일의 같은 명령키로 재실행 중복을 막는다.

시범운영·운영 전 미검증: 독립 TEST HTTPS/Netlify 배포, 병원 단말·실기기·브라우저 전종, 요청 인원·부하와 응답시간 목표, 최소권한 DB 역할/백업복원·보관정책·병원 보안승인, 실제 Excel 버전 인쇄. 현재 개발환경의 왕복지연과 저장 성능은 운영환경 결정 시 다시 측정해야 한다.

실행 중 로컬 서버는 http://127.0.0.1:4273 이며 현재 소스로 재시작했다. 수리팀 test.tech1/test.tech2 또는 관리자 test.admin으로 [사용자 안내](ONCARE_PHASE2_USER_GUIDE.md)를 따라 확인한다. 계정 비밀번호는 앱의 .local/test-accounts.json에서만 확인한다. 다음 단계의 기술 기반은 갖추었으나 사용자 검수와 명시 승인 전에는3단계를 시작하지 않는다.

### 신규 및 수정 소스

신규: migrations/003_repairs.sql, src/repairs.mjs, src/repair-export.mjs, public/repairs.js, scripts/verify-phase2.mjs, scripts/seed-phase2.mjs, tests/phase2-scenarios.mjs, tests/phase2.test.mjs, tests/phase2-browser.mjs, tests/phase2-browser.test.mjs.

수정: src/application.mjs(API 연결), public/app.js(메뉴·공통 입력 접근성), public/style.css(수리 목록·반응형), public/index.html(제목), README.md(실행안내), tests/foundation.test.mjs/tests/browser.test.mjs(새 단계 회귀 기준). 기존001/002/package.json/pnpm-lock/인증·기초정보 서비스/원래Netlify 설정은 변경하지 않았다.

문서수정: DATABASE_DESIGN, ERD, API_SPEC, UI_DESIGN, WORKFLOW, TEST_CHECKLIST, CHANGELOG, PENDING_DECISIONS. 신규문서: PHASE2_REPORT, PHASE2_USER_GUIDE. 아래는 앱 전체 유지 파일의 목록이며 비밀값/실행생성물/의존성을 제외한다.
- `apps/oncare-v2/.env.example`
- `apps/oncare-v2/.gitignore`
- `apps/oncare-v2/netlify.toml`
- `apps/oncare-v2/package.json`
- `apps/oncare-v2/pnpm-lock.yaml`
- `apps/oncare-v2/README.md`
- `apps/oncare-v2/migrations/001_foundation.sql`
- `apps/oncare-v2/migrations/002_initial_codes.sql`
- `apps/oncare-v2/migrations/003_repairs.sql`
- `apps/oncare-v2/netlify/functions/api.mjs`
- `apps/oncare-v2/public/app.js`
- `apps/oncare-v2/public/index.html`
- `apps/oncare-v2/public/repairs.js`
- `apps/oncare-v2/public/style.css`
- `apps/oncare-v2/public/assets/ilsan-cha-logo.svg`
- `apps/oncare-v2/scripts/bootstrap-admin.mjs`
- `apps/oncare-v2/scripts/check-db.mjs`
- `apps/oncare-v2/scripts/guard.mjs`
- `apps/oncare-v2/scripts/migrate.mjs`
- `apps/oncare-v2/scripts/seed-phase2.mjs`
- `apps/oncare-v2/scripts/seed-test.mjs`
- `apps/oncare-v2/scripts/verify-live.mjs`
- `apps/oncare-v2/scripts/verify-phase2.mjs`
- `apps/oncare-v2/src/application.mjs`
- `apps/oncare-v2/src/auth.mjs`
- `apps/oncare-v2/src/bootstrap.mjs`
- `apps/oncare-v2/src/config.mjs`
- `apps/oncare-v2/src/database.mjs`
- `apps/oncare-v2/src/errors.mjs`
- `apps/oncare-v2/src/migrations.mjs`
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
- `apps/oncare-v2/tests/security.test.mjs`

### 최종 보완 재검증

마지막 순번·일별구분·월별제목·날짜형 XLSX와 저장버튼 이중클릭 보완에 영향을 받는 시험을 다시 실행하여 47 PASS / 0 FAIL / 0 SKIP(40개 API+5개 브라우저 조작+상위 묶음2)을 확인했다. 이는 앞의 전체78개에 더해 별도 기능 개수를 늘리는 집계가 아니다. .local/phase2-local-test.log, phase2-final-targeted-test.log, phase2-neon-browser-test.log, phase2-final-checks.json과 가상 출력/화면은 Git 제외 로컬 증거다.