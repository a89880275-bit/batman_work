# Executive Insight EX-03~EX-10 로컬 구현 보고

## 적용 범위

사용자가 승인한 EX-01·EX-02 분석 및 시안을 기준으로 실제 조회 기능을 구현했다. 팀장·임원 역할은 기존 MANAGER_VIEWER를 사용한다. 후속 사용자 승인에 따라 ADMIN도 대시보드 조회를 허용한다. **반복 장애와 교체 검토(EX-08)는 기준 확정 전까지 보류**이며 수치를 생성하지 않는다. 운영 DB 연결·변경, GitHub Push, Netlify 운영 배포를 수행하지 않았다.

| 단계 | 상태 | 실제 적용 |
|---|---|---|
| EX-03 | 구현·로컬 검증 | KST 기간 선택, 발생 집단 KPI, 실제 완료실적, 비교기간 |
| EX-04 | 구현·로컬 검증 | 일·주·월 추이, REPAIR 장비별·부서별 현황 |
| EX-05 | 구현·로컬 검증 | 현재 미접수·미지정·미완료·장기 미완료, 상세조회 |
| EX-06 | 구현·로컬 검증 | 기존 주간 업무보고 B안 메뉴·Excel·인쇄 유지 |
| EX-07 | 구현·로컬 검증 | 장비 상태별 보유, 구매금액·입고 검수, 현재 재고·입출고 |
| EX-08 | 보류 | 반복 장애·교체 기준 협의 필요 |
| EX-09 | 구현·로컬 검증 | PC·태블릿·모바일, 키보드 조작, 읽기 크기 |
| EX-10 | 로컬 검증 | 전용 API 권한·데이터 보존·기존 기능 회귀시험 |

## 접속과 사용방법

기존 MANAGER 주소 뒤에 #executive를 사용한다. MANAGER_VIEWER로 기본 로그인하면 운영 종합현황이 열린다. 기존에 다른 허용 메뉴의 해시를 직접 지정하면 해당 조회 화면을 열 수 있다. ADMIN 시작 화면은 유지하고 Executive Insight 메뉴를 추가했다. TECHNICIAN은 메뉴를 표시하지 않으며 전용 API를 직접 호출해도 403이다.

기본 기간은 이번 달이다. 오늘, 이번 주, 지난주, 이번 달, 지난달, 올해와 직접 기간을 제공한다. 기간 선택 시 한 번, 화면 진입 및 수동 새로고침 시 한 번 집계한다. 10초 알림 Polling 및 임원 자동 갱신은 없다.

- 완료·미완료는 **선택기간 발생 업무의 현재 상태**다.
- 실제 완료실적은 **완료일이 기간 내인 업무**로, 이전 발생 업무도 포함한다.
- 현재 관리 필요사항은 선택기간과 무관한 전체 현재 미완료다. 항목끼리 중복될 수 있다.
- 파란 링크는 조건을 적용한 기존 조회 목록으로 이동한다. 이때 서버를 다시 조회하므로 상태 변경에 따라 수치가 달라질 수 있다.
- 기간 확정 입고는 검수ID 건수다. 관련 명세서 링크는 실제 입고일로 거른 **명세서 목록**이므로 입고 건수와 목록 행수가 서로 다를 수 있다.
- 인쇄 · PDF는 브라우저 인쇄를 사용한다. 대시보드 전체는 내용에 따라 여러 페이지다. 주간보고 B안의 기존 A4 가로 및 Excel 양식은 변경하지 않았다.

## 집계 기준과 원본

| 지표 | 원본·조건 |
|---|---|
| 전체 발생·완료·미완료 | repair_requests.requested_at, 승인된 work_types.code 13개, CANCELLED 제외 |
| 실제 완료 | 현재 COMPLETED이며 completed_at이 선택기간 안 |
| 처리율·증감 | 소수 1자리, 분모 0이면 —, 이전·이번 발생 건수 병기 |
| 비교기간 | 진행 중 월·주는 같은 경과시간, 연간은 전년 대응일·시각(윤일은 2월 말로 제한). 종료된 기간은 직전 전체 대응기간 |
| 주간 | 월요일 00:00 이상~일요일 00:00 미만, B안과 동일 |
| 일반 일·월·년·직접 기간 | 일요일 포함. 장기 추이를 주 단위로 묶더라도 일요일 유지 |
| 장비·부서별 장애 | work_types.operation_kind='REPAIR', 외부수리 제외. 미분류·비활성 분류 이력 보존 |
| 담당자 | 현재 assigned_user_id 기준, ADMIN·TECHNICIAN 이름순. 기간 건수와 현재 담당 건수 별도. 미지정·현재 임원인 과거 담당자 건수 별도 |
| 장기 미완료 | 현재 업무 상태, system_settings.long_pending_days(기존 기본 7일), KST 날짜 차이 |
| 장비 | equipment_assets, RETIRED 제외. INSTALLED·LOANED / UNDER_REPAIR·EXTERNAL_REPAIR / STANDBY·COLLECTED 구분 |
| 구매 | purchase_documents.REGISTERED, delivered_on, removed=false 상세 total_amount 합계(VAT 포함). 문서별 먼저 합산 |
| 검수 | goods_receipts, 등록확정 부모 문서의 DRAFT 현재 대기·CONFIRMED received_on 기간 |
| 현재 재고 | 활성 item_master의 inventory_enabled 및 NON_STOCK 제외. 위치별 정책 우선·공통 안전재고 차순위. NULL은 미설정 |
| 입출고 | inventory_transactions.occurred_on, 기존 원장 입·출량·역거래 유지. 품목과 단위별 집계, 업무와 임의 매핑하지 않음 |

서로 다른 원본을 JOIN하여 업무나 구매금액을 곱집계하지 않는다. API 전체는 REPEATABLE READ 트랜잭션의 동일 조회시점으로 집계한다. 오류 시 0을 대신 표시하지 않고 오류·재조회 버튼을 표시한다. 유효 업무 전체가 비어 있는 상태와 선택기간 실적 0을 구분하고, 미설정 정책과 실제 0도 구분한다.

## API·DB 및 권한

신규 GET /api/v1/executive/overview?period=month. 개인별 기존 세션을 재사용하고 currentManager로 활성 역할·자격 버전을 재확인한 후 ADMIN·MANAGER_VIEWER만 허용한다. 신규 인증체계·사용자 테이블·통계 저장 테이블은 없다.

일반 목록에 다음 **선택형 조회 필터만** 추가했다. 기존 호출의 기본 의미는 유지한다.

- /repairs: executive_scope=true(승인 13코드), work_kind=REPAIR, exclude_sunday=true, equipment_type_id=unclassified.
- /equipment: status_group=holding|used|repair|storage.
- /inventory/balances: active_only=true.
- /purchases: receipt_status, received_from, received_to. 실제 입고일 기준 관련 명세서 조회.
- 업무 목록의 장비분류는 LEFT JOIN으로 읽어 미분류 이력을 누락하지 않는다. FK·장비 마스터는 수정하지 않는다.

DB 마이그레이션, 스키마 변경, 환경변수 변경은 없다. HELP·Delphi API, 연계키, 접수·저장·권한 변경 API와 알림 수신 정책을 수정하지 않았다.

## 변경 파일

신규:

- apps/oncare-v2/src/executive-insight.mjs
- apps/oncare-v2/src/reporting-codes.mjs
- apps/oncare-v2/public/executive-insight.js
- apps/oncare-v2/tests/executive-fixture.mjs
- apps/oncare-v2/tests/executive-insight.test.mjs
- apps/oncare-v2/tests/executive-browser.test.mjs

수정:

- src/application.mjs: 전용 집계 GET
- src/weekly-report.mjs: 승인 13코드 상수 공유(코드값·집계·출력 변경 없음)
- src/repairs.mjs, equipment.mjs, purchases.mjs, inventory.mjs: 상세 목록의 선택형 조회 필터
- public/app.js: 역할 전용 메뉴·시작 화면·상세 조건 전달
- public/repairs.js, equipment.js, purchases.js, inventory.js: 전달된 상세 필터 적용
- public/clinical.css: Executive 반응형·인쇄·모바일 카드형 표
- tests/manager-viewer.test.mjs: 임원 기본 시작 화면 변경에 맞춘 기존 회귀검사
- docs의 본 보고서·API·DB 설계·ERD·로드맵 주석

기존부터 있던 다른 작업의 변경 파일은 이번 작업에서 커밋·정리하거나 배포하지 않았다.

## 로컬 검증

최종 자동시험 및 빌드 수치는 아래 최종 결과에 기록한다. 모든 테스트 데이터는 격리된 PGlite PostgreSQL 엔진의 가상 데이터다. 실제 Neon 개발·운영 DB 데이터로 검증했다고 보고하지 않는다.

대표 검증:

- 발생 15 = 완료 7 + 미완료 8, 처리율 46.7%.
- 6개 일별 발생 3+3+2+2+2+3 = 15.
- 다른 날짜에 완료된 7건을 실제 완료일로 재집계해 발생 집단과 구분.
- 취소·승인범위 외 코드 제외, 비활성 분류·미분류 포함.
- 1개 명세서 2개 반복 상세행의 VAT 포함 4,400원을 중복 없이 집계.
- 입고 초안 1건·확정 1건을 구분하고 납품일과 다른 실제 입고일로 상세 연계.
- 가상 토너 원장 입고 11·출고 3, 재고 부족 1종·미설정 1종 구분.
- 현재 임원·관리자 전용 API 200; 익명 401, 수리팀·부서 403, 대시보드 변경 요청 403. 관리자 허용 후속 검증은 아래에 기록한다.
- 집계 호출 전후 업무·장비·명세서·입고·재고·사용자·마이그레이션 행의 해시 일치.
- 1920×1080, 1366×768, 1280×720, 768×1024, 390×844, 360×800 가로 넘침 없음.
- 메뉴 전환, 주간보고 연계, 요청 1회, 통신 실패 안내, 입력 포커스와 화면 오류 검사.
- 임원 운영 알림 API 조회 없음.

## 화면·출력 자료

모두 가상 데이터로 실행한 실제 로컬 화면이다.

- [PC 화면](executive-insight/implemented-1920.png)
- [태블릿 화면](executive-insight/implemented-768.png)
- [모바일 화면](executive-insight/implemented-390.png)
- [인쇄 PDF](executive-insight/implemented-report.pdf)

## 성능과 제한사항

화면 진입·기간 변경·수동 갱신 때 공통 집계 API를 한 번 호출한다. 그래프별 API와 자동 Polling은 없으며, 진행 중 동일 요청은 중복 실행하지 않고 기간 변경 시 이전 클라이언트 요청을 취소한다. DB 집계는 기존 구조를 읽는다. 신규 인덱스·SQL 운영 최적화는 수행하지 않았다.

실제 Neon의 대량 데이터 실행계획, 응답시간·연결 부하, 병원 네트워크, 실제 운영 계정 로그인은 미검증이다. 반복 장애·교체 검토는 보류다. 입출고 카드 첫 화면은 최대 20품목이며 전체는 기존 기간 수불부·Excel에서 조회한다. 브라우저 취소가 서버에서 이미 시작된 DB 쿼리까지 취소한다고 보장하지 않는다.

운영 반영 전에는 사용자 화면 검수와 별도 배포 승인이 필요하다. 현재 단계에서 운영은 변경하지 않았다.

## 사용자 검수 순서

1. 팀장·임원 계정으로 로그인하여 운영 종합현황 기본 진입과 권한 표시 확인.
2. 이번 달·지난주·직접 기간을 바꿔 기간, 일요일 기준, 이전 비교기간 확인.
3. 발생=완료+미완료, 그래프 합계 일치와 실제 완료일 지표 차이 확인.
4. 미접수·장기 미완료, 장비·부서·재고·입고 링크로 이동하고 조회 전용인지 확인.
5. 기존 주간보고 Excel과 A4 인쇄 실행.
6. 관리자·수리팀에서는 기존 시작 화면과 실무 알림 유지 확인.
7. 보류된 지표에 임의 수치가 없는지 확인.

## 최종 실행 결과

초기 EX-03~10 구현 기준 전체 **513건 통과 / 실패 0 / 제외 0 / 취소 0**, 실행시간 337.8초. 이 중 Executive 신규 검증은 32건(상위 시나리오 포함)이다.

Netlify용 로컬 산출물 빌드 성공: 386파일, 운영 의존 패키지 14개, 심볼릭 링크 0. 제품 변경 15파일이 최종 소스와 바이트 단위로 일치한다. 새 배포나 외부 환경변수 설정은 수행하지 않았다.

6개 해상도, 모바일 카드 내용 경계, 키보드, 일반 텍스트 대비 4.5 이상, 브라우저 오류 없음, 오류 복구 및 인쇄·PDF 검증 통과. 실제 Neon·운영환경 검증과는 구분한다.

기록 시각(UTC): 2026-12-23T07:17:29.815Z. [기계 판독 검증 요약 및 소스 해시](executive-insight/verification.json). 상세 실행 로그는 앱 폴더의 .local/executive-final-tests.log에 보관한다.

## 실행한 명령과 로컬 재현

작업본: oncare-doc-source/apps/oncare-v2, 기존 feature/clinical-pro-workspace 브랜치. Git Commit·Push는 하지 않았다. 아래 명령은 앱 폴더에서 실행한다.

PowerShell:
~~~powershell
$env:ONCARE_BROWSER_MODULE=Join-Path (Split-Path (Split-Path (node -p process.execPath))) 'node_modules/playwright'
node --test --test-concurrency=1 tests/*.test.mjs
node scripts/build-netlify.mjs .local/executive-deploy-artifact
~~~

브라우저 모듈은 이 PC의 기존 Playwright·Edge 설치를 사용했다. 다른 PC에서는 ONCARE_BROWSER_MODULE을 설치된 Playwright 경로로 맞춰야 한다.

기존의 확인된 **로컬 개발용** .env가 준비된 경우 기존 실행 명령은 다음과 같다. 운영 연결문자열을 넣지 않는다.
~~~powershell
node --env-file-if-exists=.env src/server.mjs
~~~

접속은 터미널에 출력되는 로컬 포트의 /ichacare911/manager#executive. 기존 개발 DB의 MANAGER_VIEWER 계정을 사용한다. 이번 작업에서는 실제 Neon 개발 계정을 새로 만들거나 비밀번호를 변경하지 않았다. 자동시험은 .env를 로드하지 않고 격리 DB와 가상 계정만 만든다.

## 후속 승인: 관리자 대시보드 조회 허용

사용자 요청에 따라 ADMIN도 Executive Insight의 운영 종합현황 메뉴와 서버 집계 GET을 사용할 수 있도록 변경했다. 관리자 기본 시작 화면은 기존 전체 업무일지이며 업무 처리·알림·사용자 관리 권한은 유지한다. 팀장·임원의 기본 시작 화면과 조회 전용 정책은 유지한다. TECHNICIAN·DEPARTMENT 및 비로그인 접근은 기존대로 차단한다.

수정 소스: src/executive-insight.mjs, public/executive-insight.js, public/app.js. 관련 회귀시험: tests/executive-insight.test.mjs, tests/executive-browser.test.mjs. DB·환경변수 변경 없음.

후속 관련 시험 **38건 통과 / 실패 0 / 제외 0**. 관리자 기존 시작 화면 → 대시보드 메뉴 → 직접 URL → 기존 전화접수 버튼 유지, 관리자·임원 동일 KPI, 수리팀·부서 차단, 기존 조회 전용 계정 및 알림·담당자 제외 회귀시험을 확인했다. 전체 513건을 이번 후속 수정 뒤에 재실행한 것은 아니다. Netlify용 로컬 산출물 빌드 재검증 성공(386파일). 운영 DB 변경·GitHub Push·운영 배포는 수행하지 않았다.

## 운영 배포 승인 후 최종 재검증

관리자 조회 허용을 포함한 전체 회귀시험을 다시 실행하여 **514건 통과, 실패 0, 제외 0**을 확인했다. Netlify 운영 산출물은 기존 성공 배포의 대표 페이지·HELP 및 설정을 보존하고 제품 15파일만 교체·추가했다. 419파일 비밀값 검사 일치 0. 운영 Neon의 읽기 전용 SQL에서 ADMIN·MANAGER_VIEWER의 집계 결과와 합계가 일치했다. 검증 어댑터에서 읽기 전용 트랜잭션의 행 잠금만 생략했으며 실제 로그인 API 검증은 아니다. 사용자 선택에 따라 배포 후 두 계정의 실제 로그인 확인은 사용자가 진행한다. 계정·비밀번호 변경 없이 배포한다.
