# OnCare 2.0 5단계 개발·검증 보고서

작성일: 2026-12-05. 사용자의 명시 승인 범위는 소스 구현과 전용 Neon 개발 DB의 비파괴 마이그레이션이다. 운영 DB 변경·배포·GitHub push·기존 삭제/초기화·실병원자료·재고/명세서·6단계는 수행하지 않는다.

## 구현 결과

기존 Node.js ESM·순수 HTML/CSS/JavaScript·pg/PostgreSQL·기존 서버 OOXML 엑셀을 유지했다. 추가 런타임 의존성은 없다. 기존 인증·CSRF·인가·알림·멱등성·통합 일지와5개 업무상태를 재사용한다.

|구현 범위|실제 동작|
|---|---|
|업무유형·동적 등록|기존 숫자코드 유지, 처리 유형 연결, 선택한 상세만 표시, 진행/간편완료·연속등록|
|장비 기본정보|시스템 UUID, 선택 자산번호/SN, 중복조회/명시확인, 보증·공급업체·메타데이터·이력|
|설치·교체|기존/신규 장비 동시등록, 완료 후 설치정보, 두 장비 동시 교체, 미등록 기존 식별정보 확인필요|
|이동·회수|현재 버전·원래 부서/위치 확인, 현재 설치 종료/갱신, 과거이력 보존·재설치|
|외부 수리|업체 관리·중지, 외부 의뢰번호·업무번호, 반출·업체완료·재입고·내부완료 분리, 선택 참고비용|
|대체 장비|원 수리 선택 연결, 지급·반납·예정일·미반납, 중복지급·지급장비 이동 차단|
|점검|유형/결과/후속필요, 완료 후 명시적 수리 단일 연결|
|현황·이력·엑셀|개별 장비 시간순이력·건수, 현재 설치·부서/구분 집계, 통합업무 필터·엑셀 및 설치현황 엑셀|
|보안·상태|서버 직원/관리자 구분, 현장 내부정보403, 버전/행잠금/장비 쓰기 직렬화, 원자성·추가전용 이력|

기존 전화접수·식별정보 없는 일반수리·완료간편·웹신청은 유지한다. 기존 일반등록의 숫자 업무구분만 보고 자산효과를 추측해 적용하지 않는다. 새 통합 업무등록을 통해 장비 작업 상세를 명시 저장한다.

## DB·백업·복구

DB 이름은 URL/.env/current_database() 일치 및 LOCAL·Neon 호스트를 확인했다. 비밀값은 노출하지 않는다. 007_equipment.sql이 실제 개발 DB에 적용됐고, 재실행은 빈 적용목록이었다. 마이그레이션은001~007 총7개, public 기본테이블은31개에서41개로 증가한다. 기존001~006 파일·체크섬은 보존한다.

적용 전 백업31테이블/1,656행을 새 메모리 DB로 복구해 원본 행 해시를 대조했다. 분리된 복구 도구로 JSON/SQL NULL, FK58개, 시퀀스5개도 확인했다. 실제 Neon 삭제·복구를 시험하지 않는다. SQL 오류주입 시험에서는007 DDL·코드추가가 전체 rollback되어 기존 구조/코드가 유지되고, 이후 정상적용·재실행이 통과했다.

백업 경로와 재검증 결과는 Git제외 `.local/phase5-backup-verification.json`, `phase5-restore-reverification.json`에 있다. 복구 방법과 실제 Neon 장애전환의 미검증 범위는 [장비 설계](ONCARE_EQUIPMENT_MANAGEMENT_DESIGN.md)의 백업 절을 따른다.

## 검증 범위와 실행 결과

실제 Neon API/SQL 필수 T01~T55는55개 통과했다. Node 출력은 선행확인2개·상위묶음1개를 포함해 **58 PASS / 0 FAIL / 0 SKIP**이다. T02의 실제 동적 화면과 T53 전체회귀는 별도 브라우저/전체시험으로 보완하며 API 시험 하나로 전부 검증했다고 해석하지 않는다. 최종 전체시험·실제 화면 결과는 아래 최종 결과 절에 기록한다.

설치/교체·이동/회수·외부수리·대체·점검·조회·엑셀·현장 인가는55개 API/SQL에서 확인했다. 다중사용자 동시이동은201/409로 한 건만 반영됐다. 교체 상세이력 저장 실패 주입에서 두 장비·업무·성공명령이 전체 rollback됐다. 후속 이동 뒤 과거 업무 재처리·재완료는 현재 위치를 변경하지 않고 적용된 작업 취소는 차단했다. 장비에 연결된 기존 수리는 선택 연결이며 미식별 업무를 강제로 매칭하지 않는다.

## 실적·정정·운영정책

기존 실적 단위인 고유 repair_requests는 변경하지 않았다. 외부 상세 상태 이력을 별도 실적으로 더하지 않는다. 대체 지급/반납과 점검 후 새 수리는 별도 업무번호로 집계하며 원 수리와 연결된다. 반납 데이터 자체를 추가 업무로 이중 집계하지 않는다.

적용된 장비 작업 재처리는 자산효과를 재반영하거나 위치를 과거로 되돌리지 않는다. 미적용 계획만 취소 가능하며 이미 적용된 정정은 새 보정 업무로 남긴다. 이 구현상 보호장치와 병원의 공식 업무정정 승인 규칙은 구분한다. 사용종료 검토는 회수 상태 유지이며 공식 폐기를 자동화하지 않는다. 진행 중 계획의 버전이 낡으면 최신 정보로 재등록한다.

업체완료와 재입고·내부완료를 분리하고 참고 수리비를 회계/재고에 반영하지 않는다. 재고·명세서·자동차감 테이블/API는 없다. 향후 공급업체·장비·업무 ID 연결 기반만 확보했다. 실제 품목 단위·입출고·가격·취소 규칙은 자료 확보와 별도 승인 후 설계한다.

## 보완 이력과 미검증

초기 시험에서 참조 API의 처리 유형 누락, 초기코드 추가에 따른 시험 기대값, DATE 자료형 비교, 동적 입력의 비동기 중복, 장비 검색 응답과 선택의 경합, 지급부서 전송 누락, 외부 수리에서 유형 전환 시 간편완료 기본값을 보완했다. 시험의 화면전환 대기/최초암호 변경도 수정했다. 초기 실패로그를 최종성공으로 소급하지 않는다.

실제 Neon 프로젝트로의 백업복원/PITR·운영 장애전환, 병원망·실제장비, 다른 브라우저엔진, 장기·대규모부하, 외부 반출/불용/비용 승인정책, 실제 스피커/Windows 알림은 미검증이다. 백업은 로컬에 있고 운영 보존기간·외부보관·RPO/RTO는 미확정이다. 대규모 장비 이력 페이징·대량 이관·공식자산대조·재고는 미구현 범위다.

## 사용자 확인과6단계

[사용자 검수 안내](ONCARE_PHASE5_USER_GUIDE.md)에 로컬 접속·계정 파일·가상업무 시나리오·검증명령을 제공한다. 장비별 이력, 다른 직원 동시이동, 현장권한과 기존 알림을 직접 확인한다. 현장정보를 개발 DB에 넣기 전에 병원 승인과 운영정책 확인이 필요하다. **사용자 검수 및 명시 승인 전6단계는 시작하지 않는다.** 실제 거래명세서/재고자료와 업무규칙이 확보되지 않아 다음 단계 운영규칙을 임의 확정하지 않는다.

## 최종 결과·파일 목록·보호 점검

최종 실행 결과는 완료된 시험 로그와 원본/DB 보존 대조를 기준으로 아래에 추가한다.


### 최종 실행 결과

|실행|실제 검증 범위|최종 Node 출력|
|---|---|---|
|전체 로컬|기존0~4단계와5단계 API/SQL·실제 Edge·마이그레이션 실패복구|**269 PASS / 0 FAIL / 0 SKIP**|
|실제 Neon API·SQL|필수55개 + 선행2개 + 상위묶음1개|**58 PASS / 0 FAIL / 0 SKIP**|
|실제 Neon 브라우저|8개 PC/모바일 흐름 + 선행2개 + 상위묶음1개|**11 PASS / 0 FAIL / 0 SKIP**|
|저장된 백업 격리복구|31테이블,JSON/SQL NULL,FK58개,시퀀스5개|전부 일치|

Node 상위묶음과 선행조건을 별도 업무 기능 수로 더하지 않는다.8개 실제 화면 흐름은 기본장비 등록/수정, 동적설치, 두장비교체와 오류입력보존, 이동·회수·설치이력, 외부의뢰~내부완료, 대체지급~반납, 점검후속연결/엑셀, 관리자·모바일·현장접근경계다. 기존4단계 실제브라우저8개도 전체회귀에서 통과했다. 운영 Netlify 환경시험은 아니다.

로그는 Git제외 .local/phase5-final-local.log, phase5-neon-api.log, phase5-final-neon-browser.log, phase5-restore-reverification.json, phase5-final-protection.json에 보관한다. 초기실패 로그는 별도로 남기며 현재 성공수와 합치지 않는다.

### 보존·보안·실제 Neon rollback

백업의 **31테이블/1,656개 기존행이 모두 유지**되어 누락0, 업무자료 변경0이다.007이 추가하는 처리유형과 그에 따른 코드행의 버전/수정시각, 정상로그인의 사용자 최근로그인/세션·접수빈도 제한 갱신은 보존대조와 구분한다. 실제변경이 관측된 접수빈도 제한2행은 새로운 가상 신청에 따른 transient 상태다. 기존 부서/코드ID/명칭/정렬/사용여부, 업무·이력·감사는 삭제·덮어쓰기하지 않았다.

실제 Neon에서도 임시 probe DDL 뒤 오류를 주입한 transaction이 rollback되어 해당테이블이 남지 않음을 확인했다. 이 시험은 기존테이블을 삭제하거나 실패한007을 운영 DB에 적용하는 시험이 아니다. 저장된 백업은 메모리복구만 수행했으며 실제 Neon 재해복구/PITR은 미검증이다.

.env DB명/연결문자열 DB명/actual DB 일치, LOCAL·Neon 표식 확인. public41테이블, migration7개 확인. 원본58소스·원본Excel 해시 유지. 앱/문서의 실제 비밀값 리터럴 검사0건(112파일 검사 시점). .env/.local/node_modules는 Git제외이며 백업·계정파일도 포함한다. 마이그레이션 이전SQL 체크섬은 유지한다.

Git branch는 feature/oncare2-stage1-foundation, HEAD는 497131270aef0b9a178d2138e92eefdd0879de82로 기존과 같다. 기존 추적파일 diff 없음, v2와문서는 작업폴더에 보존하며 commit/push/배포·main 변경을 하지 않았다.

### 신규 소스15개

- apps/oncare-v2/migrations/007_equipment.sql
- apps/oncare-v2/src/equipment-effects.mjs
- apps/oncare-v2/src/equipment.mjs
- apps/oncare-v2/src/equipment-export.mjs
- apps/oncare-v2/public/equipment.js
- apps/oncare-v2/tests/phase5-scenarios.mjs
- apps/oncare-v2/tests/phase5.test.mjs
- apps/oncare-v2/tests/phase5-browser.mjs
- apps/oncare-v2/tests/phase5-browser.test.mjs
- apps/oncare-v2/tests/phase5-migration.test.mjs
- apps/oncare-v2/scripts/backup-phase5.mjs
- apps/oncare-v2/scripts/backup-tools.mjs
- apps/oncare-v2/scripts/verify-backup-isolated.mjs
- apps/oncare-v2/scripts/verify-phase5.mjs
- apps/oncare-v2/scripts/verify-phase5-protection.mjs

### 변경 소스10개

- apps/oncare-v2/src/application.mjs
- apps/oncare-v2/src/repairs.mjs
- apps/oncare-v2/src/store.mjs
- apps/oncare-v2/src/repair-export.mjs
- apps/oncare-v2/public/app.js
- apps/oncare-v2/public/repairs.js
- apps/oncare-v2/public/style.css
- apps/oncare-v2/public/index.html
- apps/oncare-v2/README.md
- apps/oncare-v2/tests/foundation.test.mjs

foundation.test.mjs는 초기코드 총수를 기존10+추가3=13으로 갱신했다. 기존10코드 의미/ID/값 유지와 재실행 불변성은 별도 migration시험에서 검증한다. package.json/lockfile/기존 배포설정·SQL001~006은 수정하지 않았다.

### 문서 산출물

신규4개: ONCARE_EQUIPMENT_MANAGEMENT_DESIGN.md, ONCARE_EXTERNAL_REPAIR_WORKFLOW.md, ONCARE_PHASE5_REPORT.md, ONCARE_PHASE5_USER_GUIDE.md. 갱신9개: ONCARE_DATABASE_DESIGN.md, ONCARE_ERD.md, ONCARE_API_SPEC.md, ONCARE_UI_DESIGN.md, ONCARE_WORKFLOW.md, ONCARE_SECURITY_PLAN.md, ONCARE_TEST_CHECKLIST.md, ONCARE_CHANGELOG.md, ONCARE_PENDING_DECISIONS.md.

백업 초기복구 시험에서는 seed UUID 충돌·배열/JSON null 직렬화 차이를 발견해 새 메모리 DB에서 원래ID와 자료형을 정확히 복원하도록 보완했다. 이후 모든해시·SQLNULL·FK·시퀀스 대조가 통과했다. 실제 Neon의 기존데이터 정리/초기화는 수행하지 않았다.


### 사용자 검수 서버 최종 확인

최신 서버를 http://127.0.0.1:4273 에 재시작해 사용자 검수를 위해 유지한다. 실제HTTP 화면200·수리팀 장비조회200·현장 장비 및 외부비용403을 확인했다. JS/MJS 63파일 구문검사 통과, 데이터로딩 완료 후 PC/모바일 화면과 가로영역을 확인했다. 화면은 .local/phase5-final-pc.png 및 phase5-final-mobile.png이며 합성자료다. 문서 내부 링크도 확인했다.

5단계 개발과 위 기술검증은 완료됐으며 실제 실무검수·운영승인·Neon 재해복구는 남는다. 사용자 검수 및 승인 없이6단계는 진행하지 않는다.

모바일 최종 시각확인에서 장비표의 과도한 줄바꿈을 발견해 표 내부 가로스크롤과 최소너비를 보완했다. 전체269개 시험 이후 이 표시 변경은 실제 PC/모바일 재접속으로 별도 확인했고, 본문 폭은 화면 안에 유지하며 장비명 버튼 너비155px 이상/표1120px 이상을 확인했다. 업무/API/DB 로직은 변경하지 않았다. 최종 소스 해시는 .local/phase5-source-manifest.json에 기록했다.
