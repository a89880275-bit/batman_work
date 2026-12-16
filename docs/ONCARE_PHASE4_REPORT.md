# OnCare 2.0 4단계 구현·검증 보고

2026-12-05 / 사용자 첨부4단계 지시서1~27항 기준. 통합 업무관리와 웹 알림을 개발환경에서 구현했다. 운영 배포·GitHub push·5단계 착수는 하지 않는다. 기능 자동검증과 실제OS/병원환경의 미검증을 구분한다.

## 구현과 기존 보호

3단계 소스·139개 성공로그·001~005·LOCAL DB이름일치/24테이블을 확인하고 별도 리뉴얼 브랜치를 유지했다. 기존원본58파일·root Netlify/main·Excel·실사용 브라우저 자료·기존업무 삭제/초기화는 하지 않는다.

notification_events/recipients/preferences/settings/presentations/browser_leases/rate_limits 7개를006으로 추가하여 총31테이블이다. 기존마이그레이션은 수정하지 않았다. 신규웹 저장과 이벤트/수신자·업무이력/감사·명령응답은 한 transaction이다. 이벤트 실패 전체롤백, 브라우저실패는 업무불변을 확인한다.

기본30초 증분poll, 최대3개 팝업·소리 활성화/테스트/음량/음소거, Notification API·명시권한버튼·민감정보 없는 시스템메시지, 상단배지/센터·개별/전체읽음/숨김,5분/10분/3회 재알림, 개인/관리자설정, 연결/지연/끊김/복구/backoff·로그아웃/만료중단을 구현했다.

NEW_WEB_REQUEST는 WEB만, 전화/간편완료/자가해결은 제외한다. 접수·취소·완료에서 관련 재알림을 종료한다. 개인지정/변경은 해당 담당자들에게 전달하며 기존번호·version·담당자변경 사유/이력을 유지한다. 내 담당·처리중·신규웹·긴급우선과 기존 검색/엑셀을 유지했다. 기존 사용자 입력폼을 알림조회가 다시 렌더링하지 않는다.

상세모듈·고유키·커밋순서·리더/커서인계·브라우저대체·운영제한은 [알림 설계](ONCARE_NOTIFICATION_DESIGN.md), 실행·계정·직접시험 순서는 [사용자 안내](ONCARE_PHASE4_USER_GUIDE.md)를 따른다. 새 운영의존성/외부 알림파일은 추가하지 않았으며 자체 Web Audio 신호를 사용한다.

## 검증 구분과 미검증

API54항목의 저장/권한/원자성/중복/재알림/다중사용자와 별도 실제브라우저8개 흐름을 구분한다. 기본30초는 브라우저 테스트시계,5/10분 재알림은 서버내부 LOCAL/TEST·지정 가상업무 시계로 검증한다. 실제5분을 기다렸다고 보고하지 않는다. 1~3단계 전체회귀와 마지막 변경관련 재검증 결과는 아래에 기록한다.

**시스템 알림의 실제OS 토스트 육안 표시와 스피커 청취는 미검증**이다. 브라우저 Notification 생성자 수락·비민감payload와 AudioContext/oscillator 호출/설정은 확인한다. 권한거부·자동재생거절은 제어된 오류분기도 검증한다. 이를 병원OS의 모든 실제정책 확인으로 표시하지 않는다. 필수T12는OS표시 범위에서 미검증/부분검증으로 관리한다. 소리T06~T09·권한T10~T11도 실제청취/OS거부정책은 별도다.

운영망/실기기/모든브라우저·방해금지·독립TEST HTTPS/Netlify배포·실제운영부하/p95목표·DB최소권한·백업복원·보관/파기·외부클라우드/야간/휴일 정책은 미완료다. 보관90일은 조회범위이며 물리삭제는 없다. 실제계정 요금제·청구대시보드는 확인하지 않았으므로 실청구액을 추정 완료로 표시하지 않는다.

## 사용량·비용 영향 분석

일반적인 대표탭1개·30초·정상응답·수동조작없음을 가정한 poll 상한은 사용자당2회/분이다. 응답완료 뒤30초이므로 실제상태/지연에 따라 감소하며, 수동조회·화면복귀·센터/읽음/claim은 추가다. Web Locks 지원 다중탭의 정상주기는 대표탭으로 묶인다. fallback/초기연결은 요청이 더 생길 수 있다.

| 접속 직원 | 1분poll 상한 | 8시간×22일 | 24시간×30일 |
|---:|---:|---:|---:|
| 1명 | 2 | 21,120 | 86,400 |
| 3명 | 6 | 63,360 | 259,200 |
| 5명 | 10 | 105,600 | 432,000 |

실제 Neon과 동기식 API의1/3/5계정 동시조회·무신규 SQL호출/시간·전화등록과5poll 병행을 별도로 측정한다. 이는 로컬서버/단일프로세스와 개발Neon의 표본이며 Netlify생산부하·지역별p95가 아니다. 조회를 묶고 불필요한 환경설정 write를 없애 DB왕복을 줄였다. 측정값은 마지막 실행 결과를 따른다.

Netlify의 현재 Credit 기반 공식문서는 web request를10,000건당2 credits, Functions를GB-hour 기반으로 설명한다. 사용자의 실제플랜이 Credit인지 legacy인지와 memory/다른프로젝트 사용량은 미확인이다. 예시5명×8시간×22일의 poll105,600건은 request항목만21.12 credits이며 다른트래픽·대역폭·compute는 별도다. [Netlify requests](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/), [Functions 과금](https://docs.netlify.com/build/functions/usage-and-billing/).

Functions compute는 `호출수×평균실행초×메모리GB÷3600`으로 계산하고 해당계정 단가를 적용해야 한다. 예를 들어1GB/105,600회에서0.25초를 가정하면7.33 GB-hour,3초면88 GB-hour다. 개발PC↔Neon 지연을 실제Netlify평균으로 대입하거나 이 예를 청구액으로 확정하지 않는다. 실제배포는 수행하지 않았으며 관측도구의duration·credit확인이 필요하다.

Neon 공식문서는 기본5분 유휴 후 scale-to-zero와 `CU×활성시간=CU-hours`를 설명한다. **30초poll은 유휴정지를 방해하여 compute 활성시간을 늘릴 수 있다는 추론**이다. 단일0.25CU/8시간×22일 가정은44CU-hours,24시간×30일은180CU-hours다. 직원5명이 같은DB를 쓴다고 활성시간을 단순5배 계산하지 않는다. 실제compute size/autoscaling·plan·다른업무·storage/transfer는 미확인이다. [Neon 유휴정지](https://neon.com/docs/introduction/scale-to-zero), [Neon 계산/플랜](https://neon.com/docs/introduction/plans).

운영 전에 실제팀/프로젝트 Billing·compute 설정·목표근무시간을 확인하고 알림평균/최악지연과 비용을 시범운영으로 검증해야 한다. 이번에는 요금제·청구설정·운영배포를 변경하지 않았다.

## 보완 이력·사용자 검수·5단계

검증 초기에 설정복원 hook이 DB종료 뒤 호출되는 순서를 고쳤다. 브라우저 시험의 공유로그인/설정저장 완료 대기를 보완했다. 실제Neon지연에서 닫은 센터가 읽음응답 뒤 다시 열리는 문제를 막고, 탭리더 인계 시 마지막커서를 공유하도록 고쳤다. 실패이력을 최종성공으로 소급하지 않는다. 테스트 중단 시 개발용 개인설정을 복원하고 재검증했다.

수리팀과 현장을 분리프로필에서 http://127.0.0.1:4273 에 열어 소리활성화→가상신청→자동팝업→센터/읽음→기존접수→상태공유를 직접 확인한다. OS표시·스피커·병원브라우저 검수와 운영정책 승인이 남는다. **사용자 검수와 명시 승인 없이5단계는 시작하지 않는다.**

## 최종 실제 결과와 파일 목록

완료된 실행의 수치·범위·한계를 아래에 기록한다. 상위묶음이 포함된 Node출력과 실제요구항목 수를 혼동하지 않는다.


### 최종 실행 결과 (2026-12-05)

- 전체 로컬 회귀: **203 PASS / 0 FAIL / 0 SKIP**.
- 실제 Neon API·SQL: **54개 시나리오**, 출력57 PASS / 0 FAIL / 0 SKIP(선행2개·상위묶음1개 포함).
- 실제 Neon Edge 화면: **8개 흐름**, 출력11 PASS / 0 FAIL / 0 SKIP(선행2개·상위묶음1개 포함).
- 마지막 자동조회 유휴시간 미연장 보완은 전체 로컬시험 및 실제 Neon 스크립트에서 확인했다. 물리적 OS알림/스피커는 미검증이다.

|동시 사용자|HTTP 요청|관측 query 호출|일괄 완료시간|
|---|---:|---:|---:|
|1|1|9|2210ms|
|3|3|27|3495ms|
|5|5|45|3496ms|

무신규 조회1회당 query9개이며 BEGIN/COMMIT은 이 계수에 포함하지 않았다. 전화업무 단독등록 4283ms, 전화업무+5명조회 전체묶음 4509ms, 실패0. 단일 소표본이며 요청별 분포/운영 SLA를 뜻하지 않는다. 개발PC→Neon 왕복이 포함되고 Netlify 함수실행·요금은 측정하지 않았다. 자동조회가 세션 유휴시간을 갱신하지 않는 것도 실제 DB에서 확인했다.

### 최종 보호 점검

.env의 DB_DATABASE_NAME은 URL 및 실제 current_database()와 일치한다(비밀값 비공개). LOCAL, public31테이블, 기존58파일 및 원본Excel 해시 유지. 앱/문서의 실제 비밀값 리터럴 검사0건. 설정복원 후 기존 운영배포·main·push·삭제/초기화 없이 종료한다.

### 이번 단계 파일

신규 앱파일: migrations/006_notifications.sql, src/notifications.mjs, public/notifications.js, tests/phase4-scenarios.mjs, tests/phase4.test.mjs, tests/phase4-browser.mjs, tests/phase4-browser.test.mjs, scripts/verify-phase4.mjs, scripts/measure-notifications.mjs.

수정 앱파일: src/auth.mjs, src/application.mjs, src/repairs.mjs, public/app.js, public/repairs.js, public/style.css, public/index.html, README.md. 기존001~005마이그레이션/의존성/배포설정은 유지했다.

신규 문서3개: ONCARE_NOTIFICATION_DESIGN.md, ONCARE_PHASE4_REPORT.md, ONCARE_PHASE4_USER_GUIDE.md. 갱신 문서9개: ONCARE_DATABASE_DESIGN.md, ONCARE_ERD.md, ONCARE_API_SPEC.md, ONCARE_UI_DESIGN.md, ONCARE_WORKFLOW.md, ONCARE_SECURITY_PLAN.md, ONCARE_TEST_CHECKLIST.md, ONCARE_PENDING_DECISIONS.md, ONCARE_CHANGELOG.md.

최신 로컬 서버 재시작 후 HTTP 확인: 화면200, 실제 수리팀 로그인 및 poll200, 현장 알림접근403. JS/MJS49파일 구문검사 통과. PC 알림팝업 화면을 시각 확인했다. localhost4273은 사용자 검수를 위해 실행 상태로 유지한다. Git branch/HEAD는 이전과 같고 기존 tracked파일 diff는 없다. .env/.local/node_modules Git제외를 확인했다.
