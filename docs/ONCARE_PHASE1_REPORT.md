# OnCare 2.0 1단계 구현 및 검증 보고

작성일 2026-12-04. 첨부1~17항과 사용자가 보완한18~21항, 개발 Neon 적용·필수검증 지시를 반영했다. **공통 기반은 구현·개발DB 검증 완료, 사용자 검수와 다음 승인 대기**다. 운영 배포나2단계 착수는 하지 않았다.

## 1. 적용 스택과 경계

HTML/CSS/Vanilla JavaScript, Node 내장 HTTP·Web Request/Response API, pg 8.23.1, PostgreSQL(사용자 OnCare 전용 Neon 개발 DB)다. 실제 로컬 검증 런타임은 Codex 번들 Node24이며 서버 소스는 Node22 이상을 대상으로 한다. 별도 Netlify용 handler/config는 만들었으나 Netlify 실제 배포·호스팅 검증은 미수행이다.

pg MIT는 서버 운영 의존성, PGlite0.6.1 Apache-2.0은 개발 SQL/API 검증 전용이다. 암호/세션은 Node crypto scrypt/HMAC/임의토큰이며 추가 프런트 프레임워크를 설치하지 않았다. 사용 목적/환경 영향은 [환경 설정](ONCARE_ENV_SETUP.md)에 기록했다.

## 2. 신규·변경 파일

신규 구현은 `apps/oncare-v2/`에 한정한다. migration2개, 초기코드 SQL, 서버 설정/연결·인증/인가·기초정보 서비스, LOCAL서버/Netlify adapter, 관리자·부서·수리팀 Vanilla UI, 명시 초기화CLI·검증코드·잠금파일·예시환경이다. 상세 파일목록은 이 문서 끝에 기록한다.

문서는 기존 DB/ERD/API/보안/체크리스트/변경이력/미결정 및 실행안내를 갱신했고 ENV_SETUP/DATABASE_SETUP/PHASE1_REPORT와 사용자 요구의 DEPARTMENT_CANDIDATES를 추가했다. 기존 source58개와 root Netlify/package 설정은 보존했다. `.env`, `.local` 계정암호/검증이미지, node_modules는 Git 제외다.

브랜치 `feature/oncare2-stage1-foundation`, 기준 main `497131270aef0b9a178d2138e92eefdd0879de82`. commit/GitHub push/운영배포는 하지 않았다.

## 3. 실제 DB 적용 결과

초기 .env DB 이름 불일치에서 쓰기를 차단했다. 사용자가 개발전용 DB임을 확인하고 .env를 수정한 후 연결성공·이름일치·기존public테이블0개를 확인했다. 승인된 개발DB에 001/002를 적용하여 **17개 공통 테이블**을 생성했다. 환경표식은LOCAL이다. 접속주소·계정명·암호·실제DB명은 보고서에 노출하지 않는다. 기존 SESSION_SECRET을 적용 중 임의 변경하지 않았다.

| 항목 | 최종 활성 | 검증 결과 |
|---|---:|---|
| 사용자 | 6 | 관리자1·수리팀2·부서3, 별도 QA사용자2는 중지/이력보존 |
| 부서 | 3 | 테스트 병동/테스트 외래/테스트 행정부서, QA부서2는 중지 |
| 업무구분 | 10 | 초기01~09/99, QA2는 중지 |
| 장비구분 | 12 | 초기12종, QA2는 중지 |
| 세부 진행상태 | 8 | 관리자 관리 가능 |
| 기본상태 | 5 | REQUESTED/ACCEPTED/IN_PROGRESS/COMPLETED/CANCELLED, 변경금지 |
| 장애 문구 | 11 | QA2는 중지 |
| 처리 문구 | 6 | QA2는 중지 |

사용자 총8개/활성6, 부서총5/활성3, 업무총12/활성10, 장비총14/활성12, 장애문구총13/활성11, 처리문구총8/활성6이다. 검증에서 직접 만든 추가행은 물리삭제하지 않고 사용중지했으므로 총건수와 초기활성건수를 구분한다. 실제 병원 부서·운영/Excel 데이터는 반입하지 않았다.

## 4. 로그인·권한·세션 결과

3유형 실제 DB 로그인, 임시암호 최초변경, scrypt해시, 실패제한/잠금, 유휴/절대만료, 로그아웃, 계정/부서 중지·권한/부서변경·암호초기화·강제종료의 세션차단을 구현했다. 브라우저 저장소에 인증/업무데이터를 저장하지 않는다.

관리자에만 사용자/권한·부서·코드·문구·설정·감사API와 화면을 허용한다. 부서의 공통부서 조회는 자기 부서만 반환한다. 마지막 관리자 중지/권한상실 방지는 transaction mutex 안에서 검사한다. 계정과 코드의 물리삭제 API가 없다.

## 5. 관리 화면과 공통 UI

관리자 사용자 목록·등록/수정·역할/부서/사용여부·초기화·세션회수, 부서검색/등록/수정·구분/순서/비고, 업무/장비/세부코드·문구관리·사용중지, 시스템 설정·감사로그를 구현했다. 고정 기본5상태도 조회할 수 있다. 모든 수정은 version 충돌을 검사한다.

부서는 로그인 부서를 표시하는 간결한 상단형, 수리팀/관리자는 기존 CI·네이비/화이트의 사이드바형이다. PC/모바일·로딩/오류·빈목록·포커스·저장결과를 제공한다. 현장신청·수리업무·구매·재고·통계는 개발예정으로 비활성이고 가상 실적을 표시하지 않는다.

## 6. 기존 localStorage와 자료

기존 JSON 구조·사진base64·토너/알림·시연 데이터 주입은 소스 기준으로 문서화했다. 실제 사용자 브라우저의 값은 열람/삭제/초기화하지 않았고 자동 이관하지 않았다. v2는 다른 포트와 별도API/DB로 동작하며 localStorage를 업무/계정 저장소로 쓰지 않는다. 실제 Excel은 읽기 전용이며 부서 후보를 [별도 문서](ONCARE_DEPARTMENT_CANDIDATES.md)에 이름/내선 제외·검수 미확정으로 정리했다.

## 7. 실제 실행한 테스트 결과

- 최종 로컬 자동시험: **31 PASS / 0 FAIL / 0 SKIP**. PGlite PostgreSQL 엔진 SQL·API·보안·실제 Edge UI를 포함한다. 테스트러너 상위 묶음도 집계된 수치다.
- 실제 Neon 필수시험: **25개 시나리오 PASS / 0 FAIL / 0 SKIP**. Node러너에는 상위묶음 포함26 PASS로 표시된다. 별도의 집계를 섞어 기능 수를 늘리지 않는다.
- 실제 Neon에서 연결/장애응답·migration재실행·중복seed·3유형로그인·메뉴·오류암호/제한·로그아웃/권한·계정중지/초기화·부서/사용자/코드/문구·코드중지·다른브라우저·새로고침/재접속·PC/모바일·원본보호·비밀미노출을 확인했다.
- pg 운영 의존성의 pnpm audit --prod --audit-level high: No known vulnerabilities found. 전체 보안 인증이나 새 취약점 부재 보장은 아니다.
- 이전 실패 이력: 로그인 실패 쿼리42P08을 명시 cast로 수정, 최초Neon시험의 업무코드 helper 허용필드 오류와 중지장비 문구정리 경로를 보완했다. 최초 실패를 숨기지 않으며 최종 전체 재검증 결과를 위에 기록했다.

검증코드는 tests/*.test.mjs와 scripts/verify-live.mjs다. 실제 DB 검증용 원본/이력은 삭제하지 않았다. 세부25항목은 [체크리스트](ONCARE_TEST_CHECKLIST.md)의1단계 결과를 따른다.

## 8. 미검증 및 추가 설정

독립TEST Neon/HTTPS호스팅·실제Netlify Functions 배포·운영망 단말·브라우저 전종·성능목표/부하·DB최소권한 역할분리·MFA·병원 운영클라우드승인·보관정책/백업복원은 미검증이다. 실제 개발검증을 운영준비 완료라고 보고하지 않는다.

실제 .env는 개발연결에 설정되어 있고 DB 이름일치/환경LOCAL을 재확인했다. TEST/PRODUCTION은 별도 DB/자격증명/SESSION_SECRET/origin과 승인 절차가 필요하다. 운영 DB 생성/변경·운영 배포는 없었다. [미결정 사항](ONCARE_PENDING_DECISIONS.md)의1단계/운영 관련 항목은 계속 관리한다.

## 9. 실행 및 사용자 직접 테스트

Node.js22 이상·pnpm 설치 후 다음을 실행한다.

```powershell
cd C:\Users\user\.codex\visualizations\2026\10\28\01a1811f-401d-73d1-90ab-9315c63079a6\oncare-doc-source\apps\oncare-v2
pnpm start
```

접속URL http://127.0.0.1:4273 . 개발DB·초기화는 이번에 적용했으므로 일반 확인에 seed를 반복할 필요가 없다. 이미 서버가 실행 중이면 중복 실행하지 않는다. 종료는 실행 터미널에서 Ctrl+C다.

개발계정 test.admin/test.tech1/test.tech2/test.ward/test.clinic/test.office의 현재 암호는 `.local/test-accounts.json`에서 사용자만 확인한다. 실제 검증이 초기암호를 바꾼 계정은 파일도 함께 갱신했다. 미사용 부서계정은 최초변경이 요구될 수 있다. 암호값은 보고서/채팅에 표시하지 않는다.

관리자로 로그인→부서/코드 조회·가상항목 등록/수정/중지→사용자등록/초기화/세션종료→감사로그를 확인한다. 별도 브라우저로 수리팀·부서 로그인을 확인하고 관리자 메뉴 접근이 차단되는지 본다. 업무메뉴는 개발예정임을 확인한다. 실제 병원/환자정보를 개발DB에 넣지 않는다.

## 10. 2단계 준비 판정

공통 기반과 실제 개발DB 검증은 완료했고2단계 수리업무일지 개발의 기술 기반은 마련됐다. **사용자 직접 검수와 명시적 다음 지시 전에는2단계를 시작하지 않는다.** 운영승인·TEST환경 분리와 보안/백업 미정은 별도 해결 대상이다.

## 11. 신규 구현 파일 목록

- `apps/oncare-v2/.env.example`
- `apps/oncare-v2/.gitignore`
- `apps/oncare-v2/netlify.toml`
- `apps/oncare-v2/package.json`
- `apps/oncare-v2/pnpm-lock.yaml`
- `apps/oncare-v2/README.md`
- `apps/oncare-v2/migrations/001_foundation.sql`
- `apps/oncare-v2/migrations/002_initial_codes.sql`
- `apps/oncare-v2/netlify/functions/api.mjs`
- `apps/oncare-v2/public/app.js`
- `apps/oncare-v2/public/index.html`
- `apps/oncare-v2/public/style.css`
- `apps/oncare-v2/public/assets/ilsan-cha-logo.svg`
- `apps/oncare-v2/scripts/bootstrap-admin.mjs`
- `apps/oncare-v2/scripts/check-db.mjs`
- `apps/oncare-v2/scripts/guard.mjs`
- `apps/oncare-v2/scripts/migrate.mjs`
- `apps/oncare-v2/scripts/seed-test.mjs`
- `apps/oncare-v2/scripts/verify-live.mjs`
- `apps/oncare-v2/src/application.mjs`
- `apps/oncare-v2/src/auth.mjs`
- `apps/oncare-v2/src/bootstrap.mjs`
- `apps/oncare-v2/src/config.mjs`
- `apps/oncare-v2/src/database.mjs`
- `apps/oncare-v2/src/errors.mjs`
- `apps/oncare-v2/src/migrations.mjs`
- `apps/oncare-v2/src/security.mjs`
- `apps/oncare-v2/src/server.mjs`
- `apps/oncare-v2/src/store.mjs`
- `apps/oncare-v2/src/validation.mjs`
- `apps/oncare-v2/tests/browser.test.mjs`
- `apps/oncare-v2/tests/foundation.test.mjs`
- `apps/oncare-v2/tests/helpers.mjs`
- `apps/oncare-v2/tests/security.test.mjs`
