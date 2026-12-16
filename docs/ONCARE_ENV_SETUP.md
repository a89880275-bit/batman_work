# OnCare 2.0 1단계 환경 설정

작성일 2026-12-04. 대상은 `apps/oncare-v2`이며 기존 루트 앱/Netlify는 변경하지 않는다. 실행은 Node.js22 이상과 pnpm을 기준으로 한다.

## 1. 환경과 위치

LOCAL은 개발 PC의 http://127.0.0.1:4273, TEST는 별도 HTTPS 호스팅/별도 DB, PRODUCTION은 기존 운영과 분리한 후 승인할 환경이다. 이번에는 운영 배포를 하지 않는다. 실제 Neon 개발 연결과 메모리 PGlite 테스트를 구분해 보고한다.

프로젝트 루트는 `C:/Users/user/.codex/visualizations/2026/10/28/01a1811f-401d-73d1-90ab-9315c63079a6/oncare-doc-source`다. v2의 `.env`와 `.local/`는 Git 제외, `public/` 밖이다. 비밀값을 채팅·문서·스크린샷에 보내지 않는다.

## 2. 설정 항목

| 이름 | 의미 | 관리 |
|---|---|---|
| APP_ENV | LOCAL / TEST / PRODUCTION | DB의 app_environment와 일치해야 함 |
| APP_BASE_URL | 해당 앱의 정확한 origin | 경로/자격증명/쿼리 없음, LOCAL loopback 외 HTTPS |
| DATABASE_URL | 해당 환경 전용 PostgreSQL 연결 문자열 | 서버 전용 비밀, Git/브라우저에 노출 금지 |
| DB_DATABASE_NAME | 연결 URL의 마지막 `/` 뒤 DB 이름을 별도 확인 | 마이그레이션 대상 오입력 방지, 프로젝트 이름이 아님 |
| SESSION_SECRET | 32바이트 이상 임의 비밀 | 별도 LOCAL .env에 생성, 환경별 분리·값 출력 안 함 |
| SESSION_TIMEOUT | 유휴 만료 초 | 개발 제안1800, 병원 운영 확정값 아님 |
| SESSION_ABSOLUTE_TIMEOUT | 절대 만료 초 | 개발 제안28800, 유휴보다 짧을 수 없음 |
| AUTH_MAX_FAILURES / AUTH_LOCK_SECONDS | 실패 제한/잠금 초 | 개발 제안5회/900초, 운영 전 확인 |
| PORT | LOCAL 포트 | 기본4273, loopback만 바인딩 |

비밀번호12~128자·scrypt 비용은 현재 안전한 개발 기준이며 인가 범위·MFA·보관·공유PC 정책은 D02/D17에서 확정한다. 기본 재알림/장기 미완료는 null로 두어 운영 정책을 임의 확정하지 않는다. 30초 폴링은 코드만 잠긴 기준값이며 실제 신규업무 알림은4단계다.

## 3. Neon 설정

사용자가 만든 OnCare 전용 **개발** 프로젝트의 Connection string을 `.env`의 DATABASE_URL에 넣는다. DB_DATABASE_NAME은 프로젝트 표시명이 아니라 그 연결 문자열에 지정된 DB 이름이다. 두 값이 다르면 CLI가 SQL을 적용하지 않는다. URL이 올바른 전용 개발 DB인지 사용자가 확인한 후 수정한다. 기존 SESSION_SECRET은 유지한다.

원격 연결은 인증서 검증 TLS를 강제한다. SSL 검증을 끄는 우회는 제공하지 않는다. 사설 CA 정책이 필요한 경우 별도 검토한다. API는 비밀/호스트/DB 이름을 반환하지 않는다. Netlify의 실제 environment scope·리전·팀·플랜은 별도 확인이 필요하다.

## 4. 실행

```powershell
cd <프로젝트루트>/apps/oncare-v2
pnpm install --frozen-lockfile
pnpm migrate --confirm-environment LOCAL
```

다음은 [DB 준비](ONCARE_DATABASE_SETUP.md)의 최초 관리자 또는 가상 계정 생성 중 하나를 선택한다. 그 뒤 `pnpm start`로 실행하고 http://127.0.0.1:4273 에 접속한다. 스크립트는 자동 마이그레이션/계정생성을 하지 않는다. DB 미연결이면 로그인 불가 오류를 표시하며 localStorage에 대체 데이터를 만들지 않는다.

TEST는 별도 DB·별도 SESSION_SECRET·HTTPS origin·독립 사이트를 사용한다. LOCAL .env를 그대로 TEST/운영에 복사하지 않는다. 환경 표식만으로 인프라 접근이 완전히 분리되지는 않으므로 실제 호스트/프로젝트/권한을 관리자가 확인한다. PRODUCTION CLI migration/seed는1단계에서 금지한다.

## 5. 추가 라이브러리와 영향

- pg 8.23.1, MIT: 서버 PostgreSQL 드라이버. 프런트에 포함하지 않고 certificate 검증·연결 제한을 적용한다.
- @electric-sql/pglite 0.6.1, Apache-2.0: 개발 의존성, 격리된 PostgreSQL WASM SQL/API 검증용. 운영 API fallback·실제 Neon 연결 증거가 아니다.
- 암호/세션/HTTP는 Node 내장 crypto/http를 사용한다. 테스트 러너도 node:test다.
- 실제 Edge 검증은 Codex 번들 Playwright를 선택적으로 사용했다. 운영 의존성이나 사용자 브라우저 확장 설치가 아니다.

정확한 전이 의존성·버전은 v2의 package.json과 pnpm-lock.yaml에 기록한다. 기존 루트 package.json/lock/배포는 변경하지 않는다. 별도 테스트 Netlify에는 v2 폴더를 base로 쓰는 구성을 제공했지만 실제 배포는 미수행이다.


## 2026-12-14 — 승인된 7단계 실제 적용 완료
2026-12-14 사용자 승인에 따라 7단계 009·API·화면을 실제 구현하고 개발 Neon·격리·브라우저 검증을 완료했다. 운영 도입과 실무 사용자 검수는 별도다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 중단 상태를 유지한다. 실제 DB63테이블/001~009, 기존51테이블3,403행 보존, 과거 입고 자동 반영0. 327개 자동시험 및 실제 Neon15개 검증(독립 연결 경합8종) 통과. 실제 기초재고/전환일은 미정, 신규 입고 연계는 관리자 명시 활성화가 필요하다. [실제 구현 보고](ONCARE_PHASE7_IMPLEMENTATION_REPORT.md), [사용자 검수](ONCARE_PHASE7_USER_GUIDE.md).


### 7단계 환경
기존 DATABASE_URL, DB_DATABASE_NAME, SESSION_SECRET을 유지했다. 새 비밀 환경변수는 없다. LOCAL 개발 DB001~009 적용 후 npm start, http://127.0.0.1:4273/#inventory . 신규 입고 연계는 환경변수가 아니라 관리자 재고 화면의 명시적 활성화로 관리한다.
