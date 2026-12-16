# OnCare 2.0 — 6.5단계 하위 경로 서비스 분리 설계

2026-12-07 / 사용자 지시 반영 / 설계만 작성, 미구현·미배포.

## 1. 적용 순서와 운영 구성

6단계 거래명세서·입고·불량/교환 기능을 우선 완료하고 검수한 뒤, 별도 소스 변경 승인으로 6.5단계를 시작한다. 6단계 실제 마이그레이션·본 구현은 후속 사용자 승인으로 수행했다. 이 문서는6.5의 별도 소스 변경 승인으로 해석하지 않는다. 7단계 재고 기능은 별도 승인 대상이다.

ilsancha.site, 기존 GitHub 저장소, 기존 Netlify 사이트와 공통 백엔드 및 Neon PostgreSQL을 유지한다. 서비스별 DB·별도 Netlify 사이트·서브도메인을 새로 만들지 않는다. 개발/TEST와 운영은 물리적 접속 대상·계정·키를 분리하고 기존 환경 식별 검증을 유지한다. 기존 개발 DB 유지가 운영과 개발의 동일 DB 사용을 뜻하지 않는다. 운영 DB 생성·변경과 배포는 이번 범위 밖이다.

## 2. URL과 화면

|주소|대상·동작|
|---|---|
|/ichacare911/help|현장 부서 로그인 및 현장 홈|
|/ichacare911/help/requests 등|우리 부서 신청목록·상세 등 현장 내부 경로|
|/ichacare911/manager|전산팀 개인 로그인 및 업무 홈|
|/ichacare911/manager/work 등|전산팀 업무 경로|
|/ichacare911 및 /ichacare911/|GET/HEAD에 한해 /ichacare911/help로 302 전환 제안|
|/api/v1/*|기존 공통 API 유지. HTML fallback으로 보내지 않음|

기존 URL의 현장 연결은 문의·신청 진입에 적합하다. 최초에는 되돌리기 쉬운 302와 캐시 금지를 사용하고 검수 후 영구 전환 여부를 결정한다. 다른 앱·도메인 루트·/cars는 변경하지 않는다. 이전 링크의 상세 query/hash는 조사 후 허용된 ID만 매핑하며 임의 외부 next URL로 전달하지 않는다. POST 요청을 로그인 HTML로 리디렉션하지 않는다.

|현장 HELP|전산팀 MANAGER|
|---|---|
|부서 공용 로그인|TECHNICIAN·ADMIN 개인 로그인|
|장비별 신청·자가조치·긴급 예외|접수·담당 지정·처리·완료·완료업무 간편등록|
|우리 부서 웹 신청·공개 처리결과|신규 알림·통합 업무일지·엑셀|
|모바일 우선, PC 대응|장비·설치/이동/교체/회수·외부수리|
|내부메모·비용·타부서 정보 제외|6단계 구매/입고/불량/교환, 향후 재고·통계|

관리자 설정은 MANAGER 안에서 ADMIN만 표시·허용한다. 향후 재고/통계 메뉴를 지금 구현·활성화하지 않는다. 기존 공개 결과 범위를 확대하지 않는다. 두 화면은 색상·타이포·공통 컴포넌트는 공유하되 메뉴·진입 JS·로그인 안내를 분리한다. 공통 로그인 선택 화면을 필수 경유시키지 않는다.

## 3. 실제 구현과의 차이

현재 config.mjs는 origin만 APP_BASE_URL로 받으며 하위 경로를 넣으면 거절한다. auth.mjs의 세션에는 서비스 용도 구분이 없고 HTTPS 쿠키는 공통 __Host-oncare2-session이다. api.mjs는 /api/v1/*를 처리한다. 저장소 루트 netlify.toml은 outputs/web, v2 설정은 public 및 Functions를 사용하는 별도 테스트 사이트 전제다. 이번 작업은 이 설정을 변경하지 않았다. 아래 사항은 모두 승인 후 구현·검증 대상이다.

## 4. 세션과 서버 인가

서비스 식별자는 HELP와 MANAGER로 고정한다. 계정 저장소·비밀번호 정책·공통 API는 유지하되 세션 행에 서비스 용도(audience)를 서버가 기록한다. 세션 컬럼 추가 또는 매핑 테이블은 6단계 완료 스키마를 기준으로 별도 SQL 영향 보고 후 승인받는다. 기존 업무 데이터 변경·삭제 없이 확장한다.

- 로그인 진입점 후보: POST /api/v1/auth/help/login, /api/v1/auth/manager/login. HELP는 활성 DEPARTMENT와 활성 부서만, MANAGER는 활성 TECHNICIAN/ADMIN만 허용한다. 역할 불일치는 세션을 만들지 않고 일반 로그인 실패로 응답한다. body의 role·department_id·audience는 신뢰하지 않는다.
- HTTPS 쿠키는 __Host-oncare2-help-session과 __Host-oncare2-manager-session으로 분리하고 각각 HttpOnly·Secure·SameSite=Strict·Path=/·Domain 없음으로 제안한다. LOCAL은 별도 이름과 기존 loopback 예외를 유지한다. __Host 쿠키에 하위 Path를 설정하지 않는다. CSRF 쿠키/서명도 서비스별 이름·문맥으로 분리한다.
- 현장 API는 HELP 쿠키만, 직원/관리 API는 MANAGER 쿠키만 검사한다. 두 쿠키가 함께 있어도 다른 쿠키로 fallback하거나 합쳐 권한을 부여하지 않는다. 공통 me/비밀번호/로그아웃은 help와 manager별 서버 고정 경로 또는 명시된 서버 라우트 문맥을 사용한다. Referer나 화면 경로를 권한 근거로 사용하지 않는다.
- 세션 audience + 현재 활성 사용자 역할 + 부서 + credential_version + 만료/회수 여부를 매번 검증한다. 경로별 허용목록을 두고 새 API는 기본 거절한다. 최초 암호 변경 제한도 유지한다.
- 미인증은 401, 인증된 현장 계정의 구매·재고·장비·알림·엑셀·내부관리 요청은 403, 타부서 객체는 기존 404 정책을 유지한다. 파일·다운로드·목록·개수·검색 API도 같은 통제를 적용한다.
- 일반 로그아웃은 해당 서비스 세션만 회수하고 쿠키를 지운다. 계정 중지·역할 변경·비밀번호 변경/초기화·전체 종료는 해당 사용자의 모든 서비스 세션을 회수한다. 로그인 시 새 토큰을 발급하며 기존 공통 세션은 새 서비스 권한으로 자동 승격하지 않는다. 전환 시 재로그인 안내 및 기존 공통 세션 만료/회수 계획을 승인받는다.
- CSRF는 서비스별 검증·정확한 Origin 검사와 함께 적용한다. 동일 origin이라는 이유로 HELP에서 임의 MANAGER 요청을 허용하지 않는다. 역할별 서버 검증이 최종 경계다.

두 쿠키를 Path=/로 둬도 서버가 이름과 audience를 구분한다. Cookie Path나 메뉴 숨김은 보안 경계가 아니다. 동일 origin의 스크립트는 서로 요청할 수 있으므로 XSS가 있으면 다른 서비스에도 영향을 줄 수 있다. CSP·출력 인코딩·의존성 관리·비밀 없는 공통 정적 자산을 유지한다. 도메인의 /cars 등 다른 앱도 같은 origin 위험 검토 대상이다. 이는 이번 하위 경로 방식을 거절하는 조건이 아니라 향후 독립 origin 검토 시 남길 제약이다. [MDN 쿠키 문서](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)

## 5. Netlify 라우팅·정적 파일

아래는 적용하지 않은 규칙 설계다. 실제 publish 산출물과 Functions 주소를 확인한 뒤 하나의 설정 원천에서 생성한다. 기존 _redirects 존재 여부와 자동 생성 규칙까지 배포 산출물로 확인한다.

|우선순위|규칙 의도|처리|
|---|---|---|
|1|/api/v1/*|기존 Function 경로 유지, JSON 401/403/404. HTML rewrite 금지|
|2|기존 /ichacare911 및 /ichacare911/|정확히 일치하는 GET/HEAD만 302 → /ichacare911/help; 기존 파일보다 우선할 필요 검증|
|3|공통 정적 자산 /ichacare911/assets/*|실제 JS/CSS/font/worker 제공, 누락 자산은 404|
|4|/ichacare911/help 및 허용된 내부 화면|200 rewrite → 배포 산출물 /ichacare911/help/index.html|
|5|/ichacare911/manager 및 허용된 내부 화면|200 rewrite → 배포 산출물 /ichacare911/manager/index.html|
|6|나머지|기존 사이트의 정상 경로/404 유지. 전역 /* fallback 추가 금지|

화면별 알려진 route 목록 또는 엄격한 라우터를 사용한다. 무조건적인 help/*·manager/* fallback으로 누락 JS를 HTML 200으로 응답하지 않는다. 알 수 없는 화면은 404 안내다. Netlify의 slash 정규화와 내부 rewrite가 다를 수 있어 slash 유무·쿼리·직접 진입·새로고침·뒤로가기를 실측한다. 세부 규칙이 포괄 규칙에 앞서도록 구성하며 _redirects와 toml에 중복 규칙을 두지 않는다. [Netlify 공식 라우팅](https://docs.netlify.com/manage/routing/redirects/overview/), [옵션/우선순위](https://docs.netlify.com/manage/routing/redirects/redirect-options/)

JS/CSS/이미지/PDF worker·CMap·font는 화면 깊이에 영향받지 않도록 중앙 base path로 생성한다. APP_BASE_URL은 origin으로 유지하고 서비스 base path와 API base를 별도 설정으로 제안한다. /help만으로 상대 fetch하지 않고 공통 /api/v1을 사용한다. Functions와 기존 루트 build를 한 사이트에 결합하는 빌드 계획을 검토하되 현 설정을 지금 교체하지 않는다. DB별 환경변수는 서버 전용이며 프런트 번들에 포함하지 않는다.

로그인/업무 HTML·API·거래 파일은 no-store, CSP 등 기존 헤더를 유지한다. 정적 shell 접근 자체를 업무 접근 허용으로 보지 않는다. 미인증 화면에는 데이터가 없고 API가 최종 차단한다. v1 원본은 로컬/버전 이력으로 보존하되 과거 업무화면을 인증 없는 숨은 우회 주소로 다시 배포하지 않는다.

## 6. 알림·동일 브라우저·향후 전환

알림 polling·음향·OS 알림은 MANAGER 세션이 있는 관리화면에서만 실행한다. HELP 로그인/체류로 전산팀 유휴시간을 연장하지 않는다. 알림 claim·Web Locks·BroadcastChannel·브라우저 식별자는 환경/서비스/사용자 문맥으로 분리하여 같은 브라우저의 부서 로그인과 직원 로그인이 덮어쓰지 않게 한다. 로그아웃/중지 시 해당 timer와 미저장 메모리를 정리하고 거래·비밀번호·세션을 localStorage에 저장하지 않는다.

향후 서브도메인 전환은 SERVICE_ORIGIN·base path·API URL·허용 Origin·쿠키 설정을 중앙화해 대응한다. 쿠키 Domain=.ilsancha.site로 공유하지 않고 각 origin에서 재로그인한다. 교차 origin API가 필요하면 정확한 Origin allowlist·credentials·CSRF·프리플라이트를 별도로 검토하고 wildcard CORS를 사용하지 않는다. 이번에는 DNS·서브도메인·CORS를 변경하지 않는다.

## 7. 6.5단계 수행 순서와 검수

1. 6단계 완료·검수 기준점과 현재 데이터/기능 백업·회귀 결과 확보. 서비스 분리 소스 및 필요한 비파괴 세션 SQL의 별도 승인.
2. 도움/관리 shell·로그인·중앙 URL 설정·서버 audience/권한 분리 구현. 기존 수리·장비·구매 모듈은 공통 API 재사용.
3. 개발/TEST에서 단위·API·브라우저 및 빌드 산출물 라우팅 검증. 운영 사이트에는 배포하지 않음.
4. 실무 검수 후 운영 전환/기존 URL 리디렉션·세션 재로그인·복구 절차의 별도 승인. 데이터 쓰기 발생 후 정적파일만 되돌리는 롤백 금지.

|검수 항목|완료 기준|현재|
|---|---|---|
|기존 URL|두 URL의 302/help 연결·루프 없음, query 안전 처리|미구현|
|직접 진입|help/manager 및 상세 새로고침·slash·뒤로가기 정상|미구현|
|정적/API|누락 자산404·미인증API JSON401·다른 앱 경로 보존|미검증|
|로그인|부서는 HELP만, 개인 직원/관리자는 MANAGER만; 중지/오류/실패 제한|미구현|
|동시 로그인|동일 브라우저의 두 서비스 토큰/CSRF/로그아웃 상호 간섭 없음|미구현|
|우회|직접 URL·API·ID·역할·audience·파일 주소 조작으로 권한 상승 불가|미구현|
|회수|계정 중지/비밀번호·역할 변경 후 기존 세션 모두 차단|미검증|
|업무|0~6단계 전체 회귀, 부서 결과 노출 범위·구매/재고 차단|미검증|
|알림|MANAGER만 수신·중복/유휴 정책 유지, 실제 OS/스피커 구분|미검증|
|PC/모바일|각 진입·로그인·신청/관리 반복 업무, 키보드·반응형|미검증|
|운영 보호|개발/운영 DB·키 분리, 데이터/원본 보존·백업복구|이번은 문서 변경만|

운영 Netlify redirect/Functions의 실제 응답·캐시·요금/플랜은 현재 미검증이다. 문서 검토를 배포 검증 통과로 표시하지 않는다.
