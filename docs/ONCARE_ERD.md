# OnCare 2.0 ERD 초안

작성일 2026-12-04. 물리 DB 생성 없이 핵심 관계를 설계했다. 필드·제약·미정 사항은 [DB 설계](ONCARE_DATABASE_DESIGN.md), [미결정 목록](ONCARE_PENDING_DECISIONS.md)을 따른다.

## 1. 계정과 수리업무

```mermaid
erDiagram
  DEPARTMENTS ||--o{ USERS : department_login
  USERS ||--o{ USER_ROLES : granted
  ROLES ||--o{ USER_ROLES : defines
  USERS ||--o{ AUTH_SESSIONS : authenticates
  DEPARTMENTS ||--o{ REPAIR_REQUESTS : requests
  USERS ||--o{ REPAIR_REQUESTS : registers
  WORK_TYPES ||--o{ REPAIR_REQUESTS : classifies
  EQUIPMENT_TYPES ||--o{ REPAIR_REQUESTS : classifies
  EQUIPMENT_ASSETS o|--o{ REPAIR_REQUESTS : optional_asset
  REPAIR_REQUESTS ||--|{ REPAIR_HISTORY : records
  REPAIR_REQUESTS ||--o{ REPAIR_WORK_CYCLES : rework
  REPAIR_REQUESTS ||--o{ REPAIR_PARTS : uses
  SELFCARE_GUIDES ||--|{ SELFCARE_GUIDE_VERSIONS : versions
  SELFCARE_GUIDE_VERSIONS ||--|{ SELFCARE_STEPS : contains
  SELFCARE_GUIDE_VERSIONS o|--o{ SELFCARE_LOGS : optional_guide
  SELFCARE_LOGS ||--o{ SELFCARE_ANSWERS : records
  SELFCARE_LOGS ||--o| REPAIR_SELFCARE_LINKS : escalates
  REPAIR_REQUESTS ||--o| REPAIR_SELFCARE_LINKS : records
```

WEB_REQUEST/PHONE_ENTRY/QUICK_COMPLETE는 별도 업무 테이블이 아니다. 동일 repair_requests의 등록방식이며 접수 경로는 별도 필드다. 가이드 없음·해결 종료에는 업무가 없을 수 있다. 재처리는 업무 복제가 아니라 처리회차와 history 추가다.

## 2. 장비와 설치 및 외주

```mermaid
erDiagram
  MANUFACTURERS ||--o{ EQUIPMENT_MODELS : manufactures
  EQUIPMENT_TYPES ||--o{ EQUIPMENT_MODELS : classifies
  EQUIPMENT_MODELS o|--o{ EQUIPMENT_ASSETS : identifies
  DEPARTMENTS o|--o{ EQUIPMENT_ASSETS : installed_at
  REPAIR_REQUESTS ||--o{ EQUIPMENT_INSTALLATIONS : installs
  EQUIPMENT_INSTALLATIONS ||--o{ INSTALLATION_ASSET_LINKS : serializes
  EQUIPMENT_ASSETS o|--o{ INSTALLATION_ASSET_LINKS : installed_or_recovered
  EQUIPMENT_ASSETS ||--o{ EQUIPMENT_EVENTS : history
  REPAIR_REQUESTS ||--o{ EXTERNAL_REPAIRS : outsourced
  VENDORS ||--o{ EXTERNAL_REPAIRS : repairs
  EQUIPMENT_ASSETS o|--o{ EXTERNAL_REPAIRS : optional_asset
```

설치수량 여러 개와 개별 자산을 연결표로 다룬다. 교체 장비와 회수 장비는 별도 FK이며, 관계도는 간략화한 것이므로 최종 DDL에서 분리한다. 장비별 수리이력은 기존 업무/장비 이벤트를 조회하고 업무 본문을 복제 저장하지 않는다.

## 3. 구매와 실제 입고 및 원장

```mermaid
erDiagram
  VENDORS ||--o{ PURCHASE_HEADERS : supplies
  PURCHASE_HEADERS ||--|{ PURCHASE_DETAILS : contains
  ITEMS o|--o{ PURCHASE_DETAILS : catalogued
  GOODS_RECEIPT_HEADERS ||--|{ GOODS_RECEIPT_LINES : receives
  PURCHASE_DETAILS ||--o{ GOODS_RECEIPT_LINES : partial_receipts
  GOODS_RECEIPT_LINES ||--o| STOCK_DOCUMENT_LINES : posts
  STOCK_DOCUMENTS ||--|{ STOCK_DOCUMENT_LINES : contains
  STOCK_DOCUMENT_LINES ||--o{ STOCK_TRANSACTIONS : posted_legs
  ITEMS ||--o{ STOCK_TRANSACTIONS : moves
  STOCK_LOCATIONS ||--o{ STOCK_TRANSACTIONS : located
  ITEMS ||--o{ STOCK_BALANCES : quantity
  STOCK_LOCATIONS ||--o{ STOCK_BALANCES : quantity
  REPAIR_PARTS o|--o{ STOCK_DOCUMENT_LINES : issue_or_return
```

원장 관계는 확정 후 leg가 생기는 구조다. 초안 stock_document_lines에는 transaction이 없으므로 0개 이상 관계로 표시했다. stock_balances는 품목+장소+품질의 복합키다. 원장과 잔액을 합쳐 수량을 두 번 더하지 않는다. 각 확정 문서는 한 번만 원장을 만들며 부분입고 문서는 여러 건 허용한다.

## 4. 토너 및 보조 관계

```mermaid
erDiagram
  DEPARTMENTS ||--o{ TONER_ISSUES : receives
  TONER_ISSUES ||--|{ TONER_ISSUE_LINES : contains
  ITEMS ||--o{ TONER_ISSUE_LINES : toner_or_drum
  TONER_ISSUE_LINES ||--o{ TONER_RETURNS : partial_returns
  TONER_ISSUE_LINES ||--o| STOCK_DOCUMENT_LINES : issue
  TONER_RETURNS ||--o| STOCK_DOCUMENT_LINES : optional_return_stock
  REPAIR_HISTORY ||--o{ NOTIFICATION_OUTBOX : triggers
  NOTIFICATION_OUTBOX ||--o{ NOTIFICATIONS : delivers
  USERS ||--o{ NOTIFICATIONS : receives
  IMPORT_BATCHES ||--o{ IMPORT_ROWS : preserves
  IMPORT_CANDIDATES ||--o{ IMPORT_ROW_LINKS : groups
  IMPORT_ROWS ||--o{ IMPORT_ROW_LINKS : provenance
  REPAIR_REQUESTS o|--o{ IMPORT_CANDIDATES : approved_target
```

토너 반납은 재고 증가가 없을 수 있다. 알림의 부서 수신·전달 회차·멱등키·설정·공지·감사는 이 그림에서 생략했지만 [DB 설계](ONCARE_DATABASE_DESIGN.md)에 포함한다. 초기 현장 첨부 테이블은 만들지 않으며 구매 첨부는 정책 확정 후 추가한다.

## 5. 기준 테이블 적용 확인

사용자 지시의 users/roles/departments/work_types/equipment_types/equipment_assets/repair_requests/repair_history/repair_parts/symptom_templates/resolution_templates/selfcare_guides/selfcare_logs/equipment_installations/external_repairs/vendors/purchase_headers/purchase_details/items/stock_locations/stock_transactions/stock_balances/toner_issues/toner_returns/notifications/notices/system_settings/audit_logs를 모두 논리 설계에 포함했다.

권한 연결·세션·가이드 버전·입고 문서·원장 확정 문서·토너 상세·처리회차·멱등/알림·이관 staging는 필요한 보조 구조다. 이름이 비슷하다는 이유로 업무/재고 정보를 서로 복제하는 테이블로 쓰지 않는다.

## 1단계 구현된 관계

위 통합 ERD의 구매/재고/수리 업무 관계는 후속 설계다. 이번에는 아래 공통 관계와 실패제한·설정·마이그레이션 메타만 구현했다.

```mermaid
erDiagram
  DEPARTMENTS o|--o{ USERS : optional_except_department_account
  USERS ||--|| USER_ROLES : single_role
  ROLES ||--o{ USER_ROLES : defines
  USERS ||--o{ AUTH_SESSIONS : authenticates
  EQUIPMENT_TYPES o|--o{ SYMPTOM_TEMPLATES : scopes
  EQUIPMENT_TYPES o|--o{ RESOLUTION_TEMPLATES : scopes
  USERS o|--o{ AUDIT_LOGS : authenticated_or_system
```

계정과 부서의 수정자/작성자FK·고유코드·version, 세션 회수와 마지막 관리자 보호는 실제 migration SQL을 기준으로 검증한다. 앱 전체17테이블을 실제 생성하며 장비종류와 개별자산 테이블은 혼합하지 않는다.

## 2단계 실제 관계

```mermaid
erDiagram
    departments ||--o{ repair_requests : department_id
    work_types ||--o{ repair_requests : work_type_id
    equipment_types ||--o{ repair_requests : equipment_type_id
    progress_codes o|--o{ repair_requests : detail_status_id
    work_statuses ||--o{ repair_requests : status
    users ||--o{ repair_requests : creator_updater_assignee_completer
    repair_requests ||--|{ repair_history : repair_id
    users ||--o{ repair_history : changed_by
    users ||--o{ repair_commands : actor_id
```

repair_requests.id는 UUID, repair_no는 DB sequence 기반 UNIQUE 표시번호다. repair_history.id는 bigint identity이며 추가전용이다. repair_commands는 (actor_id,command_id UUID) 복합 PK다. 담당자는 과거 중지 계정도 FK로 보존한다. 미래 자산·구매·재고 관계를 실제 생성 완료로 해석하지 않는다.
## 3단계 실제 관계

```mermaid
erDiagram
    equipment_types ||--o{ selfcare_guides : equipment_type_id
    selfcare_guides ||--|{ selfcare_guide_versions : guide_id_version
    selfcare_guide_versions o|--o{ selfcare_logs : checked_version
    departments ||--o{ selfcare_logs : department_id
    users ||--o{ selfcare_logs : actor_id
    equipment_types ||--o{ selfcare_logs : equipment_type_id
    repair_requests o|--o| selfcare_logs : repair_id_unique
    departments ||--o{ portal_rate_windows : department_operation
```

repair_requests는 현장신청·전화·사후완료의 동일 테이블이다. selfcare_logs는 신청 없이도 존재하고 RESOLVED는 repair_id가 없다. 가이드 버전 FK와 당시 snapshot을 함께 보존한다. 담당자 없이 REQUESTED로 생성할 수 있으며 기존 전화/간편등록 필수검증은 유지한다. progress_codes.portal_visible은 기존코드 기본false이며 별도 공개용 이름만 파생한다. 미래 사진·알림·구매/재고 관계를 실제 생성으로 해석하지 않는다.
## 4단계 실제 알림 관계

```mermaid
erDiagram
    repair_requests ||--o{ notification_events : repair_id
    users o|--o{ notification_events : created_by
    notification_events ||--o{ notification_recipients : event_id
    users ||--o{ notification_recipients : user_id
    notification_recipients ||--o{ notification_presentations : event_user
    users ||--o| notification_preferences : user_id
    users ||--o{ notification_browser_leases : browser_id
    users ||--o| notification_rate_limits : user_id
    users o|--o{ notification_settings : updated_by
```

notification_settings는singleton이다. 설정의 수신역할/계정 배열은 서버가 활성직원으로 검증하며 실제수신자는 users FK가 있는 recipients로 확정한다. 표시claim의 복합FK·고유키는 같은브라우저의 개인이벤트중복을 막는다. 브라우저 UUID만 client에 캐시하며 알림상태의 원본은DB다. 상세는 [알림 설계](ONCARE_NOTIFICATION_DESIGN.md).

## 5단계 실제 관계

```mermaid
erDiagram
    work_types ||--o{ repair_requests : operation_kind
    equipment_types ||--o{ equipment_assets : equipment_type_id
    departments o|--o{ equipment_assets : current_department
    vendors o|--o{ equipment_assets : supplier_id
    equipment_assets o|--o{ repair_requests : optional_asset_id
    repair_requests ||--o| equipment_jobs : repair_id
    equipment_assets ||--o{ equipment_history : asset_id
    equipment_assets ||--o{ equipment_movements : asset_id
    repair_requests ||--o{ equipment_movements : repair_id
    repair_requests ||--o| equipment_replacements : repair_id
    equipment_assets o|--o{ equipment_replacements : old_new_assets
    vendors ||--o{ external_repairs : vendor_id
    repair_requests ||--o| external_repairs : repair_id
    equipment_assets ||--o{ external_repairs : asset_id
    external_repairs ||--|{ external_repair_history : external_id
    equipment_assets ||--o{ equipment_loans : substitute_asset_id
    repair_requests ||--o{ equipment_loans : issue_return_related
    repair_requests ||--o| equipment_inspections : inspection_work
    equipment_assets ||--o{ equipment_inspections : asset_id
```

개별장비·수량품목은 구분하며 inventory/stock/purchase/statement 관계는 이번 실제 DB에 없다. equipment_jobs.plan은 업무별 검증된 상세계획이며 공통업무의 중복 마스터가 아니다. 상세: [장비 설계](ONCARE_EQUIPMENT_MANAGEMENT_DESIGN.md).


## 6단계 제안 관계 (미적용)

다음 관계는6-B 검토안이며 실제 생성 완료가 아니다.

```mermaid
erDiagram
    vendors ||--o{ purchase_documents : vendor_snapshot
    equipment_types o|--o{ item_master : reuse_equipment_type
    purchase_documents ||--o{ purchase_document_items : original_sequence
    item_master o|--o{ purchase_document_items : reviewed_item_mapping
    departments o|--o{ purchase_document_items : planned_allocation
    purchase_documents ||--o{ purchase_attachments : private_pdf
    purchase_documents ||--o{ goods_receipts : initial_or_exchange
    goods_receipts ||--o{ goods_receipt_items : physical_good_bad
    purchase_document_items ||--o{ goods_receipt_items : source_line
    goods_receipt_items ||--o| goods_receipt_defects : bad_origin
    goods_receipt_defects ||--o{ goods_defect_dispatches : outbound_quantity
    goods_defect_dispatches o|--o{ goods_receipt_items : exchange_receipt
    goods_receipt_items ||--o{ purchase_asset_links : good_unit_slot
    equipment_assets ||--o| purchase_asset_links : unique_asset
    purchase_documents ||--o{ purchase_document_history : append_only
```

교환 재불량은 새 receipt item→defect→dispatch→exchange item 관계를 남긴다. composite FK는 다른 문서/원본행의 반출을 잘못 연결하지 못하게 한다. 재고원장·현재고 관계는 생성하지 않는다. [SQL 검토안](sql/ONCARE_PHASE6_DRAFT.sql)을 따른다.


## 6단계 실제 추가 관계

~~~mermaid
erDiagram
 vendors ||--o{ purchase_documents : supplies
 purchase_documents ||--o{ purchase_document_items : contains
 item_master ||--o{ purchase_document_items : maps
 departments ||--o{ purchase_document_items : planned
 purchase_documents ||--o{ goods_receipts : receives
 goods_receipts ||--o{ goods_receipt_items : contains
 purchase_document_items ||--o{ goods_receipt_items : source
 goods_receipt_items ||--o| goods_receipt_defects : defect
 goods_receipt_defects ||--o{ goods_defect_dispatches : outbound
 goods_defect_dispatches ||--o{ goods_receipt_items : replacement
 goods_receipt_items ||--o{ purchase_asset_links : good_units
 equipment_assets ||--o| purchase_asset_links : linked
 purchase_documents ||--o{ purchase_document_history : history
 purchase_documents ||--o{ purchase_attachments : reserved
~~~

첨부 메타 테이블은 예약 구조이며 원본 업로드/외부 저장은 미구현이다. PK/FK·슬롯/장비 고유키·수량 검증·원본/이력 삭제 금지는 실제008을 따른다. 정상 입고ID를7단계에서 사용할 기반만 있고 원장 관계는 없다.



## 2026-12-07: 7-A~7-D 재고 설계 반영
7단계는 분석·설계·격리 SQL 검증까지만 진행했다. 실제 개발 DB는 51개 테이블/001~008을 유지하고, 12개 재고 테이블 초안은 docs/sql에만 존재한다. 6.5 서비스 분리는 아직 설계 상태다. 전환 기준일과 기초재고는 사용자 답변으로 미정이며 과거 입고 자동 반영을 금지한다. 실제 7-E 이후 구현·마이그레이션과 과거자료 전환 승인은 구분한다.

상세: [재고 설계](ONCARE_INVENTORY_DESIGN.md), [DB/ERD 관계](ONCARE_INVENTORY_DB_DESIGN.md), [규칙](ONCARE_INVENTORY_TRANSACTION_RULES.md), [전환/복구](ONCARE_INVENTORY_MIGRATION_PLAN.md), [시험](ONCARE_INVENTORY_TEST_PLAN.md), [완료 보고](ONCARE_PHASE7_REPORT.md).

### 재고 관계 초안
item_master 1:N inventory_transactions / inventory_balances / inventory_policies. inventory_locations 1:N 원장·잔액. goods_receipt_items 1:N 원장(원천 상세키는 중복 금지). equipment_assets N:M 원장 via inventory_transaction_assets, 1:1 inventory_asset_positions. 원출고 1:N inventory_returns, 반납 1:N inventory_return_assets. 실사 1:N 실사상세→조정원장. 승인 전환배치 1:N 기초/과거 입고 원장. 실제 DB에 이 관계는 아직 생성하지 않았다.


## 2026-12-14 최신 개발 순서·실제 상태
7단계는 설계와 격리 SQL 원형 검증까지만 완료됐고 실제 재고 DB/API/UI는 미구현이다. 7-E 이후 구현계획을 제출했으며 실제 개발·마이그레이션은 사용자 승인 대기다. 8단계는 **업무협의 후 개발 예정(보류)**으로 유지하며 완료·삭제 처리하지 않는다. 9단계는 최신 지시로 중단하고 7단계 전체 구현·검증 후 재개한다. 8단계 완료는 9단계 선행조건에서 제외한다. 수리·설치·토너 지급 자동 차감은 제외하고, 7단계 정상 입고검수→재고 입고 및 수동 출고 설계는 유지한다. 과거 입고 전환일·기초재고는 미정이며 자동 소급 반영하지 않는다. 이 절이 이전의 예정 순서 표현보다 우선한다.

[현재 단계별 현황](ONCARE_DEVELOPMENT_STATUS.md), [7단계 실제 구현현황](ONCARE_PHASE7_STATUS_REVIEW.md), [미완료 기능 구현계획](ONCARE_PHASE7_IMPLEMENTATION_PLAN.md). 운영 DB 변경·배포·push·데이터 삭제는 금지한다.


## 2026-12-14 — 승인된 7단계 실제 적용 완료
2026-12-14 사용자 승인에 따라 7단계 009·API·화면을 실제 구현하고 개발 Neon·격리·브라우저 검증을 완료했다. 운영 도입과 실무 사용자 검수는 별도다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 중단 상태를 유지한다. 실제 DB63테이블/001~009, 기존51테이블3,403행 보존, 과거 입고 자동 반영0. 327개 자동시험 및 실제 Neon15개 검증(독립 연결 경합8종) 통과. 실제 기초재고/전환일은 미정, 신규 입고 연계는 관리자 명시 활성화가 필요하다. [실제 구현 보고](ONCARE_PHASE7_IMPLEMENTATION_REPORT.md), [사용자 검수](ONCARE_PHASE7_USER_GUIDE.md).


## 2026-12-14 — 9-A~9-D 개정 분석·설계
7단계 실제009/API/UI 완료와63개 테이블을 확인했다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 분석·설계·격리 검증 완료 및9-E~9-L 승인 대기다. 업무·재고·토너 원천을 분리하고 자료 없음/미연계를0으로 표시하지 않는다. 실제 개발 DB/제품 소스 변경·010생성·배포·push는 하지 않았다. [9단계 보고](ONCARE_PHASE9_REPORT.md), [지표 규칙](ONCARE_STATISTICS_RULES.md), [보고서 DB 초안](ONCARE_REPORT_DB_DESIGN.md).


### 9-C 논리 관계 (미적용)

```mermaid
erDiagram
 management_reports ||--o{ management_report_versions : versions
 management_reports ||--o{ management_report_events : audit
 management_report_versions ||--o{ management_report_events : events
 management_report_versions o|--o{ management_report_versions : corrects
 users ||--o{ management_reports : authors
 users ||--o{ management_report_versions : authors_or_confirms
```

헤더의 현재/최신확정 버전은 같은 report_id의 버전만 참조한다. 확정 포인터는CONFIRMED만 허용한다. 선택 업무·집계의 원본ID/관측버전은 최소 provenance이며 원본 전체를 별도 통계 테이블에 복제하지 않는다. 실제 개발 DB는63개 그대로, 메모리 검토에서만3개를 추가했다.


## 2026-12-14 EMR 인증·외부 조회 정책 추가

세션 인증근거/부서 매핑/단말 사용이력/부서별 장소의 논리 확장 후보만 검토했다. 실제 DB/마이그레이션 변경 없음. 상세 기준은 [EMR 인증 설계 및 영향도](ONCARE_EMR_AUTH_DESIGN.md)를 참조한다. 기존 일반 부서 신청 허용에 관한 설명은 향후 승인된 정책 적용 시 이 설계로 대체되며, 현재 제품은 아직 변경 전이다.


## 2026-12-15 EMR 실제 구현 반영

010_emr_auth.sql 적용: 기존 departments/users/auth_sessions/repair_requests 확장,EMR 매핑·단말·다대다·관측 이력·토큰·부서 장소의6테이블 추가. 실제69테이블.9단계 보고서3테이블은 여전히 설계안이며 미생성이다.

상세: [구현·완료 보고](ONCARE_EMR_AUTH_IMPLEMENTATION.md), [API](ONCARE_EMR_AUTH_API.md), [DB](ONCARE_EMR_AUTH_DB.md), [시험](ONCARE_EMR_AUTH_TEST_REPORT.md).


### 실제010 관계도

```mermaid
erDiagram
    departments ||--o{ emr_departments : maps
    departments ||--o{ emr_device_departments : uses
    emr_devices ||--o{ emr_device_departments : visits
    emr_devices ||--o{ emr_device_history : observes
    departments ||--o{ department_locations : owns
    department_locations ||--o{ repair_requests : place
    emr_devices ||--o{ repair_requests : requestingPC
    users ||--o{ auth_sessions : authenticates
```

emr_tokens는 만료·소비 시각과 검증 문맥을 보관하며 원문 토큰은 저장하지 않는다. 실제 FK/고유키와 컬럼은 ONCARE_EMR_AUTH_DB.md 및010 SQL을 따른다.


## Executive Insight 조회 확장
ERD 관계 변경 없음. 기존 repair_requests→work_types/department/equipment/user, purchase_documents→purchase_document_items/goods_receipts, item_master→inventory_transactions/balances/policies를 읽는다. 업무와 재고 사이 미확정 자동 연결은 추가하지 않았다. [상세](ONCARE_EXECUTIVE_INSIGHT_EX03_EX10_REPORT.md).
