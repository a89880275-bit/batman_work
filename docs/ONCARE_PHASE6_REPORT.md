# OnCare 2.0 — 6단계 실제 구현 완료 보고

2026-12-07 / 6-E~6-I 사용자 승인 범위 / 개발 검증 완료 후 실무 검수 대기. 운영 배포·GitHub push·6.5 서비스 분리·7단계는 하지 않았다.

## 1. 구현 결과

거래처 확장, 관리자 품목 관리/일괄등록, PDF 브라우저 로컬 추출, 직접 입력·검수·수정·원본순번/반복행 보존·행 복사/제외/복원·선택행 품목/부서 일괄매핑, 문서확정/중복방지/조건조회, 전체·부분·추가 입고, 미확정 재검수·정상 확정·취소, 불량반출·교환품 재검수·재불량·재교환, 정상 장비 생성/연결·설치 대기, 목록/상세/기간입고/미입고/부서 예정내역 엑셀을 구현했다.

부서계정은 화면과 API에 접근하지 못한다. 품목설정·거래처 쓰기는 ADMIN, 업무조회/등록·입고는 TECHNICIAN/ADMIN이다. 담당자는 로그인 계정, 날짜는 한국 기준 오늘을 기본 제공한다. 불량 없으면 상세에서 전체 정상 입고 버튼과 확정 버튼으로 처리한다. 명세서 상세 안에서 불량/교환을 관리하며 복잡한 반품 메뉴는 추가하지 않았다.

정상22대=최초22대 중 정상20+교환 정상2, 누적실물24·누적불량2·일반미납0·교환대기0 사례를 실제 API/SQL로 확인했다. 교환 재불량도 새 불량과 반출/교환 이력으로 연결하며 구매수량·금액은 증가하지 않는다. 장비는 정상 단위 슬롯만 연결하고 미설치 STANDBY로 생성한다. 예정부서와 실제 장비부서는 별개다. 설치·교체는 기존5단계 업무를 사용한다.

## 2. DB 마이그레이션·보존·복구

- 접속 문자열의 대상 이름과 DB_DATABASE_NAME, 실제 current_database 및 app_environment=LOCAL, Neon 호스트를 확인했다. 비밀값은 기록하지 않았다.
- 적용 전41테이블·2,585행·기존001~007을 읽기전용 백업했다. 격리 PGlite 복구에서 전체 행 해시·SQL NULL·99FK·9시퀀스가 일치했다.
- 사용자 승인으로008_purchases.sql을 하나의 마이그레이션 transaction에서 적용했다. 재실행 적용0개, 기존7개 checksum 유지, 총8개다. 격리 실패 SQL 주입 시험에서 새 테이블/업체 컬럼이 모두 롤백됨을 확인했다.
- 실제 신규10테이블: item_master, purchase_documents, purchase_document_items, purchase_attachments, goods_receipts, goods_receipt_items, goods_receipt_defects, goods_defect_dispatches, purchase_asset_links, purchase_document_history. 총51테이블이다. purchase_attachments는 예약된 메타 구조이며 첨부 전송/파일저장 API는 없다.
- 기존 vendors에 business_no/business_address/vendor_kind 선택항목3개만 추가했다. 기존 업체·부서·장비·숫자 업무코드 의미/값과 기존 행을 변경하지 않았다. 새 문서에 원본해시/확정 fingerprint/업체 문서번호 고유 제약을 두었다.
- 마이그레이션 직후 기존2,585행의 기존 모든 필드가 동일함을 확인했다. 전체 시험 후에도 기존2,585개 PK와 업무값 보존을 확인했다. 로그인/세션/실패제한·사용자 최종 로그인과 알림 조회 제한 같은 기술 메타데이터 변경은 업무 변경과 분리했으며 최종 대조 시 14개 필드 차이를 확인했다.
- 적용 후51테이블·3,180행 시점 백업의 격리복구도 통과했다: 전체 행 해시·SQL NULL·132FK·12시퀀스 일치. 초기 복구는 생성컬럼 good_quantity에 값을 직접 넣어 실패했고, 생성컬럼을 재계산하도록 복구 도구를 보완한 뒤 통과했다. 실제 Neon 복원/PITR는 수행하지 않았다.
- 원본 v1 58개 파일과 실제 PDF 해시는 그대로다. 실자료 PDF 해시로 저장된 개발 명세서는0건이고 실제 PDF를 외부에 전송하지 않았다. 재고원장/현재고 테이블은0개다.

복구 증빙·논리백업은 앱 .local/phase6-analysis의 pre-migration-backup.private.json 및 post-migration-backup.private.json, preflight-checks/post-restore-checks/preservation-checks에 있다. 백업에는 비밀·업무자료가 포함되므로 Git/공개폴더로 옮기지 않는다. scripts/backup-tools.mjs는 **새 메모리 DB에서만** 복원/삭제 seed를 실행한다. 실제 개발 DB 복원이나 down migration은 임의 실행하지 않고, 새 승인 대상에 스키마·행·생성컬럼·SQL NULL·시퀀스/FK를 복원 검증한 후 연결을 전환해야 한다. 적용 후 새 업무가 있는 DB에 이전 백업을 덮어쓰는 자동 롤백은 제공하지 않는다.

## 3. 시험 결과

|구분|실행 결과·증빙|
|---|---|
|전체 로컬 자동시험|Node test276개 통과, 실패0, 건너뜀0. .local/phase6-final-all.log. 기존0~5 PC/모바일·API·SQL 회귀 포함|
|6-A~6-D 재시험|PDF16/금액10/격리 SQL22 모두 통과. schema-poc는 현재008 적용 fixture로 기존 제약을 재검증|
|실제 Neon 핵심 API|가상자료17개 흐름 통과. .local/phase6-analysis/neon-checks 및 extra-neon-checks|
|추가 Neon|관리자 품목 일괄·재전송·3종 보고/엑셀·현장차단·재고없음5개 검증 그룹 통과|
|실제 Neon 동시성|독립 세션의 동시 최초 입고1성공/1차단, 동일 교환명령 동시 재전송 동일ID, 추가교환 차단, SQL 수량 확인4개 통과|
|브라우저|Edge PC·모바일에서 직접입력/검수확정/전체입고/부분입고/검수정정/불량반출/재불량·재교환/장비연결/엑셀/재접속/현장차단 및 관리자 일괄·보고 화면을 실제 사용. 실제 Neon 브라우저15개 확인 항목 통과, 최신 실행 결과는 browser-checks.json. 응답을 실제로 유실시킨 뒤 같은 저장을 재시도해 중복 입고가 없는지도 브라우저에서 확인했다|
|실제 PDF|브라우저 메모리에서23행을 추출하고 거래 저장 POST가 없음을 확인. 원본/스캔/줄바꿈/금액16검증과 구분|
|비밀 보호|Git대상 텍스트 194개에서 실제 DATABASE_URL/SESSION_SECRET 값 누출0. .env와 .local Git 제외 확인. 일반 침투시험 완료를 뜻하지 않음|

처음 실행에서는 브라우저 모듈 경로 누락, 기존5단계 시험의 구매테이블 부재 단정, 날짜 반환타입 차이, 구매 메뉴 hash 새로고침 복구 문제를 확인했다. 실행환경과 해당 기대값/소스를 수정하고 재시험했다. 기존 재고 금지 검사는 여전히 유지한다. 추가 구매 기능에 맞춰 그 시험에서 purchase/statement 부재 단정만 제거했다.

### 원 지시서35항목 대조

|항목|검증 상태|
|---|---|
|1 직접등록|API·브라우저 통과|
|2~7 PDF·23행·반복·부서줄바꿈·워터마크·주문일공란|로컬 PDF16검증 및 실제 브라우저 통과|
|8~10 품목/부서 매핑·수정|가상자료 API/그리드 통과. 실제 거래자료의 DB 저장 시험은 금지 유지|
|11~13 공급/부가세/합계|실제 PDF 로컬 검증19,690,000/1,969,000/21,659,000 일치|
|14 원본 불일치|가상자료 경고·사유 없는 확정 차단·검수사유 확인 시험 통과|
|15 동일PDF 중복|가상 SHA 중복409 시험 통과. 실제 PDF는 저장하지 않아 실제자료 중복 저장 시험 미수행|
|16~22 전체/부분/추가/불량/초과/동시/취소|실제 Neon API·SQL 및 브라우저, 격리SQL 통과|
|23~25 미입고/업체/예정부서 조회|실제 Neon 조건별 보고·엑셀 및 로컬 API 통과|
|26~27 장비연결·중복|정상 슬롯/장비 고유키·자산/제조 중복·불량 배제 시험 통과|
|28 원본 PDF 접근권한|서버 원본 보관/다운로드는 미구현. 로컬 분석·미전송만 확인, OS ACL/첨부 보관 접근 시험은 미검증|
|29 현장 차단|메뉴 없음·직접 API·보고/엑셀403 통과|
|30 엑셀|목록/상세/기간입고/미입고/지급예정 및 기존일지 시험 통과|
|31 Neon|LOCAL만 실제 검증. 운영DB 미접속|
|32 기존0~5 회귀|전체 로컬 자동시험 통과. 전체0~5를 Neon에 재등록하는 시험은 수행하지 않음|
|33 보존|실제2,585행 PK·업무값,001~007·v1 원본/PDF 보존 확인|
|34 백업/격리복구|적용 전41·적용 후51 통과. 실제 Neon PITR 복구 미검증|
|35 재고미반영|원장/현재고 테이블 없음·임의재고필드 거절·자동수불 없음 확인|

## 4. 신규·변경 소스

- 신규: migrations/008_purchases.sql, src/purchases.mjs, purchase-reports.mjs, purchase-export.mjs, public/purchases.js, purchase-parser.js, public/vendor/pdfjs(로컬 배포5.6.205·워커·CMap·표준폰트·LICENSE).
- 변경: src/application.mjs(직원 API·권한/전용 크기한도), src/server.mjs(전용 요청한도·PDF 정적 자산 MIME), src/repair-export.mjs(기존 ZIP 함수 export, 기존 출력 로직 유지), public/app.js(메뉴·새로고침), public/style.css(그리드/모바일), scripts/backup-tools.mjs(생성컬럼 복원).
- 신규 시험: tests/phase6-scenarios.mjs, phase6.test.mjs, phase6-safety.test.mjs, phase6-migration.test.mjs, phase6-reports.test.mjs, phase6-reinspect.test.mjs, phase6-browser.mjs, phase6-exchange-browser.mjs, phase6-browser.test.mjs. 변경 시험: phase5-scenarios.mjs의 재고 금지 범위 설명/검사.
- 신규 개발 검증 CLI: scripts/verify-phase6.mjs, verify-phase6-extra.mjs, verify-phase6-concurrency.mjs, verify-phase6-browser.mjs, verify-phase6-preservation.mjs. 모두 개발 환경 확인을 요구한다. 최초 백업 비교를 수행하는 verify-phase6.mjs를 업무 입력 후 무조건 재실행하지 않는다. 일반 마이그레이션 재실행 무변경은 검증 완료했다.
- 실제 마이그레이션 외 별도 SQL 검토안 docs/sql은 초기 승인 이력으로 보존했다. package/lockfile·기존001~007·루트/v2 Netlify 설정·.env 값은 변경하지 않았다.
- 기존 DB/ERD/API/보안/UI/구매/입고/PDF/개발계획·미결정/변경이력/테스트/사용자 안내 문서를 갱신했다.

## 5. 실행·사용자 검수

상세 조작 및 기록용 체크리스트는 [사용자 안내](ONCARE_PHASE6_USER_GUIDE.md)를 따른다. apps/oncare-v2에서 npm start로 기본 http://127.0.0.1:4273 실행이 가능하다. 이번에 별도 검수 서버를 켠 경우 http://127.0.0.1:4290 을 사용한다. 개발 테스트 계정은 .local/test-accounts.json에서 확인하며 채팅에 비밀번호를 보내지 않는다. 실제 데이터를 입력하지 않고 P6 가상 자료로 검수한다.

자동시험은 npm test, 브라우저 포함 시험은 ONCARE_BROWSER_MODULE에 로컬 Playwright 경로를 지정한 뒤 npm test를 실행한다. 이 PC의 실행한 전체 명령은 .local 로그와 검증 CLI를 따른다. 원격 호출에는 --confirm-environment LOCAL과 명시적 --allow-dev-verification이 필요하다. 운영 환경을 지정하여 실행하지 않는다.

## 6. 제한사항과 다음 단계

- 실제 PDF를 별도 승인 없이 DB/클라우드에 저장하지 않았다. PDF 첨부 전송·영구보관·다운로드·자동 악성파일 스캔·외부 OCR/AI는 제공하지 않는다. 다른 양식/스캔/암호 PDF는 직접 입력한다. 파일4MiB·단일페이지 양식 지원 범위를 검수한다.
- 원본 금액을 수정·검수할 수 있으며 10% 계산은 제안이다. 구매계약 취소·환불·차액정산·세무/회계 기능은 없다. 확정된 입고는 직접 덮어쓰지 않고 취소/후속 관계 보호를 적용한다. 연결 장비 삭제/자동 역복원은 없다.
- 실제 병원망·단말·OS 알림/스피커·전체 브라우저·대규모 성능·침투시험·운영 DB/Neon PITR·보존/백업 암호화 정책은 미검증이다. 보고 10,000행/설치대기500행 상한이 있어 운영 규모 검수가 필요하다.
- 기존 ilsancha.site·저장소·Netlify 사이트·공통 API·Neon 구성은 유지했다. 6.5단계 HELP/MANAGER URL·로그인·세션 분리는 설계만 유지하며 착수하지 않았다. 6단계 실무 검수와 별도 승인 후6.5착수가 가능하다. 세션 SQL/운영 전환은 그 단계에서 다시 승인받는다.
- 7단계는 입고행 UUID·정상수량·취소상태·유일장비 슬롯을 재사용할 준비가 됐다. 원장 반영 고유키, 확정/취소 원자성, 장소/단위·기초재고·중복차감 규칙과 실제 재고자료를 확인해야 하며 원장/자동출고/차감은 아직 없다.

운영 DB 변경·운영 배포·GitHub push·기존 데이터 삭제/초기화는 하지 않았다. 이번 보고 후 사용자 검수와 다음 별도 지시를 기다린다.


## 후속 품목 매핑 편의 개선 (2026-12-07)

사용자 추가 지시에 따라 자동 후보·확정 거래처 이력 재사용·동일 품목/규격 반복행 일괄 연결·명세서 안의 신규 표준품목 간편등록을 구현했다. 이름이 유사하거나 모델/규격이 다르거나 이력이 충돌하면 자동 선택하지 않는다. 입력 중 후보도 갱신하며 기존 원문·가격·부서·순번·반복행은 보존한다. 미매핑 임시저장과 확정 전 서버 검증을 유지한다.

기존 확정 명세서가 매핑의 영속 저장소다. DB 구조와 001~008은 변경하지 않았다. 일반 품목관리의 관리자 권한은 유지하고 직원에게 간편 생성 경로만 추가했다. 실제 재고원장/현재고/개별 장비 생성은 이 기능에 포함하지 않는다.

검증: 전체279개 통과/실패0/skip0(.local/purchase-mapping-regression.log). 입력 중 후보 갱신과 단위 차이 보완 후 대상 API/알고리즘/브라우저3개도 재통과했다. 실제 Neon 가상자료7개 검증 그룹(동시 간편등록 포함)을 통과했고 마이그레이션은8개 그대로다. 공유 시험 도우미 분리 시 import 누락을 발견·수정하고 재검증했다. 실제 거래정보는 등록하지 않았다.

신규 소스: public/purchase-matching.js, src/purchase-mapping.mjs. 변경: public/purchases.js, src/purchases.mjs, src/application.mjs. 시험: tests/purchase-mapping.test.mjs, purchase-mapping-scenarios.mjs, purchase-mapping-browser.test.mjs 및 scripts/verify-purchase-mapping.mjs. 운영배포·push·6.5·7단계는 수행하지 않았다.



### 품목 매핑 개선 종료 보호 대조

기존 원본58파일·.env·v2 Netlify 설정은 변경 없고 Git대상 텍스트200개 실제 비밀값 유출0건이다. DB 구조·마이그레이션은51테이블/8개 그대로다. 과거 전체검수 기준과 비교한 기존행 누락은0개다. 다만 그 기준 이후 기존 수리2건의 접수/수정 감사기록과 알림3건의 종료시각·알림설정 변경이 확인되어 전체DB 값 동일 검사는 통과로 표시하지 않았다. 이번 매핑 검증은 가상 신규자료로 수행했으며 기존 수리 상태변경 API를 호출하지 않았다. 감사기록만으로 변경 주체/동시 작업 여부를 단정하지 않고 데이터를 원복·삭제하지 않았다. 상세 진단은 .local/phase6-analysis/mapping-old-baseline-diff.private.json에 보관한다.
