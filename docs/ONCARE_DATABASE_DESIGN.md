# OnCare 2.0 통합 데이터베이스 설계

작성일 2026-12-04 / 논리 설계 초안. SQL·DB·마이그레이션은 실행하지 않았다. 실제 명세서·재고대장 확보 전 구매/평가/반납 규칙을 확정하지 않는다.

## 1. 공통 기준

PostgreSQL, UUID PK, 별도 고유 업무번호, 명시 FK/UNIQUE/CHECK를 사용한다. 날짜는 date, 실제 순간과 서버 등록시각은 timestamptz UTC 저장/KST 표시다. 금액·단가·수량은 numeric이며 precision/scale은 단위·실제 양식 확인 후 정한다. JSON API에서는 정밀 decimal을 문자열로 전달하는 안을 제안한다. 표의 ?는 nullable 후보이며 최종 DDL이 아니다.

업무/원장은 물리 삭제하지 않고 취소·비활성·역분개를 기록한다. created_by/created_at/updated_by/updated_at와 version을 공통 관리하되 불변 이력은 updated 필드를 덮어쓰지 않는다. 개발 마이그레이션 SQL은 후속 단계 별도 버전관리다.

## 2. 기준정보와 인증

| 테이블 | 주요 필드·관계 | 무결성 |
|---|---|---|
| users | login_id, kind, department_id?, password_hash 또는 auth_subject, active, credential_version | 정규화 login UNIQUE, 부서계정은 department 필수 |
| roles / user_roles | code, user_id, role_id | DEPARTMENT/TECHNICIAN/ADMIN, 중복 부여 금지 |
| auth_sessions | token_hash, user_id, expires_at, revoked_at | 토큰 원문 금지·세션 회수 |
| departments | code, name, active | code UNIQUE·참조 중 삭제 금지 |
| work_types / equipment_types | code, name, active | 코드와 이름 분리, 초기코드는 요구사항 참조 |
| manufacturers / equipment_models | manufacturer_id, equipment_type_id, model_code | 모델·제조사·종류 분리 |
| symptom_templates / resolution_templates | equipment_type_id?, code, text, active | 선택 후 수정한 문구는 업무 당시 snapshot |
| vendors | code, name, active, 승인된 최소 연락정보 | 미사용 코드 비활성, 과거 거래 보존 |
| notices | title, body, starts_at?, ends_at?, published_by, active | 부서 읽기·관리자 쓰기 |
| system_settings | key, typed_value, updated_by | 재알림 등 허용 키만, 비밀값 저장 테이블로 사용 안 함 |

## 3. 통합 업무와 자가조치

| 테이블 | 주요 필드 | 핵심 규칙 |
|---|---|---|
| repair_requests | request_no, work_date, entry_mode, contact_channel, department_id, requester_name?, registered_by, assignee_id?, work_type_id, equipment_type_id, asset_id?, manufacturer_id?, model_id?, location?, request_text, status, progress_code?, priority, current_cycle_no, actual_received_at?, actual_started_at?, actual_completed_at?, recorded_at, version | 세 등록방식 같은 테이블, 서버가 부서/계정 판정 |
| repair_history | request_id, event_no, cycle_no, actor_id, event_type, from_status?, to_status?, before_snapshot, after_snapshot, reason?, effective_at?, recorded_at, correlation_id | 사건 유효시각과 실제 기록시각 구분, append-only |
| repair_work_cycles | request_id, cycle_no, started_at?, completed_at?, completion_user_id?, resolution?, reopened_reason? | 동일업무 재처리 보존, (request,cycle) UNIQUE |
| repair_parts | request_id, item_id, planned_qty, used_qty, issue_line_id?, return_qty, state | 여러 부품·무부품 허용, 부품행 자체가 중복 차감하지 않음 |
| selfcare_guides / selfcare_guide_versions / selfcare_steps | 장비/증상 적용범위, 발행버전, 단계순서·설명·기존 신뢰 이미지 | 발행본 불변·적용 우선순위 명확 |
| selfcare_logs / selfcare_answers | guide_version_id?, department_id, user_id, outcome, bypass_reason?, step_id, answer, recorded_at | SOLVED는 업무 미생성, 없음/긴급/불가 명시 |
| repair_selfcare_links | request_id, selfcare_log_id, snapshot | 동일 세션 재사용 제한·당시 응답 보존 |

웹은 entry_mode=WEB_REQUEST/contact_channel=WEB/REQUESTED이며 이름·위치·증상 필수, assignee는 접수 전 null 가능하다. 전화는 PHONE_ENTRY/PHONE/ACCEPTED이며 담당자 필수다. 간편 완료는 QUICK_COMPLETE/실제 접수경로/COMPLETED다. 이름(전화/간편)과 자산번호는 선택이다. 간편 등록에 가상의 REQUESTED·접수시각·시작시각을 만들어 넣지 않는다.

work_date(발생일), actual_* 업무시각, recorded_at/created_at(서버 기록)를 혼합하지 않는다. 실제 완료시각·처리내용·완료담당자는 완료 시 필수이며, 알려진 실제시각끼리만 선후관계를 검사한다. 시각 미상·연도 미상 이관행은 별도 staging에서 보류한다. 서버 version 변경시각은 클라이언트가 정하지 않는다.

재처리는 동일 request에 새 cycle과 history를 추가한다. current_cycle의 실제 시각은 현재 상태를 위한 projection이고 과거 완료는 cycle에 남긴다. 완료 오타 정정과 재처리 재개는 별도 명령으로 기록한다. 취소한 업무의 이전 완료·출고도 삭제하지 않는다.

## 4. 장비·설치·외주

| 테이블 | 주요 필드·관계 |
|---|---|
| equipment_assets | management_no UNIQUE, asset_tag?, serial_no?, type/model, installed_department/location?, installed_on?, purchased_on?, status, item_id?, stock_location_id?, quality_code? |
| equipment_installations | request_id, line_no, installation_date, kind(신규/노후/교체), quantity, department_id, model_id?, technician_id, completion_state, recovery_required, reason |
| installation_asset_links | installation_id, installed_asset_id?, recovered_asset_id?, position_no; 개별장비와 일괄수량 연결 |
| equipment_events | asset_id, request_id?, event_type, previous/new 부서·장소·상태, effective_at, recorded_at |
| external_repairs | request_id, asset_id?, vendor_id, sent_at, charge_kind, expected_cost?, actual_cost?, repaired_at?, returned_at?, delivered_at?, substitute_asset_id?, state |

설치/교체 기록은 기존 repair_requests에 연결하고 같은 수리를 별도 업무로 복사하지 않는다. 자산번호 없는 업무는 asset_id null을 허용한다. 관리번호·자산번호 유일 범위, 개별장비 상태와 재고 장소/품질 연계는 D06/D12로 확정한다. 가산 수량과 자산 개수를 같은 transaction으로 반영·대조해 이중 차감하지 않는다.

## 5. 거래명세서와 실제 입고

| 테이블 | 주요 필드 | 규칙 |
|---|---|---|
| purchase_headers | management_no, transaction_date, vendor_document_no?, vendor_id, supply_amount, vat_amount, total_amount, currency?, state, registered_by, recorded_at, note | 실제 문서 기준 금액, 중복 후보 검사 |
| purchase_details | header_id, line_no, item_id?, description_snapshot, manufacturer/model/spec/unit_snapshot, qty, unit_price, supply/vat/total | (header,line_no) UNIQUE, 당시 단가 이력 |
| goods_receipt_headers | receipt_no, received_at, state, posted_at?, posted_by? | 문서작성과 실제확정 분리 |
| goods_receipt_lines | receipt_id, line_no, purchase_detail_id, item_id, location_id, quality_code, received_qty, asset_generation_policy? | 한 구매 상세에 여러 입고행 허용 |

입고수량은 확정 입고행과 취소/역분개의 순효과 합계이고 미입고는 승인 구매수량-순입고다. 저장 시 계산값을 임의 편집하지 않는다. 초과입고·세율·반올림·세금포함/별도·공급/합계 검증은 D07/D08 전 미확정이다. 문서 등록만으로 재고 증가 금지. 헤더 총액을 상세와 조인해 반복 합산하지 않는다.

## 6. 재고와 확정 경계

| 테이블 | 주요 필드 | 규칙 |
|---|---|---|
| items | code, name, category, model/spec/unit, stock_managed, serialized, min_stock?, active | code UNIQUE, 개별자산/수량 구분 |
| stock_locations | code, name, active | 장소별 재고 |
| stock_documents | document_no, kind, source_type/source_id?, state, posted_at?, posted_by?, idempotency_key, reason? | 초안/확정/취소, 확정키 UNIQUE |
| stock_document_lines | document_id, line_no, item_id, location_id, quality_code, qty, asset_id?, original_line_id? | 문서별행 UNIQUE, 반납/부분취소 원본 연결 |
| stock_transactions | document_line_id, leg_no, item/location/quality, signed_qty, effective_at, recorded_at, original_transaction_id? | (document_line,leg_no) UNIQUE·불변원장 |
| stock_balances | item_id, location_id, quality_code, quantity, version | 복합 PK, 원장과 대조하는 transaction 갱신 projection |

변동: 기초·구매입고·수리출고·설치출고·소모품지급·반납입고·회수입고·불량전환·폐기·실사조정·취소역분개. 이동/불량전환은 감소/증가 두 leg를 한 transaction에 기록한다. 불량/폐기와 가용 신품 재고를 혼합하지 않는다. 잔액은 직접 UPDATE용 사용자 API를 제공하지 않는다.

확정 시 잔액 키를 일정한 순서로 잠그고 출고 가능수량 검사→원장→잔액→문서확정→이력을 원자적으로 처리한다. 최초 잔액행 생성도 UPSERT/고유제약과 잠금으로 직렬화한다. 같은 source를 두 번 확정하지 못하게 source/operation/line 고유키를 둔다. 여러 입고/부분반납은 서로 다른 정상 문서이므로 source 업무ID 하나에 UNIQUE를 걸어 전부 막지 않는다.

부분 취소/반납은 원본행을 잠그고 누적 역분개/반납이 원수량을 넘지 않도록 한다. 원거래를 지우지 않는다. 이미 소비/이동한 물건을 서류 취소만으로 신품 재고에 되돌리지 않는다. 실물·품질 승인 후 해당 명령을 확정한다. 원가평가·출고단가 방법은 D10 전 확정하지 않는다.

## 7. 토너 선지급과 반납

| 테이블 | 주요 필드·규칙 |
|---|---|
| toner_issues | issue_no, issued_on, department_id, printer_model_id?, issued_by, note |
| toner_issue_lines | issue_id, line_no, item_id, color_code?, issue_qty, stock_issue_line_id; 여러 품목 지급 |
| toner_returns | issue_line_id, returned_on, returned_qty, return_kind, accepted_by, stock_return_line_id?, note |

미반납수량은 지급수량-승인된 반납수량이며 반납 유형별 합계를 유지한다. 부분반납은 원본 지급행 잠금·누계 검사를 한다. USED_CONTAINER/UNUSED 등 반납 유형은 잠정이며 최종 코드는 D11에서 확정한다. 폐토너는 사용가능 재고를 자동 증가시키지 않는다. 미사용도 품질 확인·정책 승인 후 별도 재고 문서로 연결한다. 반납수량과 신품 입고수량은 같은 필드가 아니다.

## 8. 알림·감사·멱등성·이관

- notification_outbox: 업무 event_id/topic UNIQUE, status/lease/attempts/next_attempt_at.
- notifications: recipient_user_id 또는 department_id 중 하나, event_id·수신주체 고유 인덱스, seen_at/read_at. nullable 복합 UNIQUE의 NULL 중복 허용을 피하도록 부분 인덱스/명시 recipient_key를 설계한다.
- notification_deliveries/reminder_runs: channel/회차/수신자 고유키, 재시도·발송 실패. 30초 웹 폴링과 서버 재알림 작업을 구분한다.
- idempotency_keys: actor/operation/key_hash UNIQUE, payload_hash, result_ref, status, expires_at. 같은 키/다른 본문은 거절.
- audit_logs: actor/action/대상/마스킹된 전후값/recorded_at/correlation_id. 계정변경·반납·취소·내보내기·이관 승인 기록.
- import_batches/import_rows/import_candidates/import_row_links: 원본 file_hash·sheet·row·마스킹 결과·검수 상태·연결될 request, 중복 후보 그룹과 승인자. (file_hash,sheet,row) 원본키로 재업로드 중복을 억제한다.

## 9. 업무·생성 중복과 인덱스

생성 멱등키와 실제 업무 중복은 다르다. 식별된 같은 장비/증상 미완료는 후보를 안내하되 전화/웹/사후등록을 임의 병합하지 않는다. 자산번호 없음·같은 부서 비슷한 증상은 확정 중복이 아니다. 운영자가 연결/취소·원업무완료하도록 이력을 남긴다(D06).

repair_requests: 번호 UNIQUE, (department,status,work_date,id), (assignee,status,work_date,id), (status,recorded_at), (contact_channel,work_date), actual_completed_at. history: (request,event_no) UNIQUE와 effective/recorded 인덱스. 재고: 잔액복합PK·원장원본·문서확정키. 구매: vendor/date/document 후보키, 입고상세FK. 알림: recipient/cursor/미읽음, outbox 상태/다음시도. 큰 목록은 timestamp+id cursor로 페이지네이션한다.

## 10. 이관과 통계

원본 Excel의 반복 후보42그룹을 바로42업무로 만들지 않는다. 원본 행별 provenance와 날짜/상태/이름·위치 매핑 검수를 거친다. 날짜/연도가 없으면 보류하고 unknown을 임의 운영시각으로 채우지 않는다. raw 개인정보/본문을 개발 저장소에 복사하지 않는다. 확정 반입과 업무/이력/이관키는 transaction이며 실패 시 재실행 가능해야 한다.

발생일/접수일/완료일/등록일 기준을 분리한다. 업무 수는 request_id 기준, 완료 재처리 수는 cycle 기준으로 별도 표기한다. 부품/이력/구매상세 조인 전에 각각 집계해 업무/금액이 부풀지 않게 한다. 재처리 후 기존 완료실적을 어떻게 표시할지는 D04/D18 승인 전 확정하지 않는다.

보관·복원·자산번호·세금·반납·평가단가와 물리 DDL은 [미결정 목록](ONCARE_PENDING_DECISIONS.md), 전체 관계는 [ERD](ONCARE_ERD.md)를 따른다. 실제 SQL은 1단계 이후 버전관리하며 이번에는 문서만 작성했다.

## 11. 품목분류와 통계 보완

초기 재고분류는 완제품 장비·수리용 부품·주변기기·소모품·회수 장비·불량 장비를 코드로 검토한다. 품목분류와 신품/중고/불량 품질·보관장소를 혼합하지 않는다. 부품예정량은 초기에는 예약잔액이 아니며 별도 예약정책이 승인되지 않으면 확정출고 시 실제 가용량으로 검증한다.

KPI 기준 제안: 신규웹신청은 WEB/REQUESTED 고유업무, 금일접수는 KST당일 실제접수 근거가 있는 고유업무, 금일완료는 KST당일 완료회차에서 구분한 고유업무, 전체미완료는 현재 미종료3상태다. 장기미완료 임계일·부족품목의 품질/장소/임계수량 범위는 관리자 정책 확정 전 미정이다. 당월구매액은 취소 제외 헤더 거래일 기준 고유명세서 금액이며 세금포함기준은 D07에서 정한다. 토너미반납 건수는 미반납수량이 양수인 지급행 기준 후보이며 품목/부서별집계와 구분해 D11/D18로 확정한다. 실제접수시각 미상인 사후완료는 임의로 당일접수에 포함하지 않고 미상건수로 분리한다.

## 1단계 실제 구현 현황

구현 위치는 apps/oncare-v2다. 위 통합 업무 모델은 후속 설계이고, 이번 마이그레이션은 공통 기반만 구현한다. 실제 SQL의 이름은 users/roles/user_roles/departments/work_types/equipment_types/progress_codes/work_statuses/symptom_templates/resolution_templates/system_settings/audit_logs/auth_sessions/login_throttles/security_mutex와 schema_migrations/app_environment 총17개다. 수리·장비자산·구매·재고 테이블은 생성하지 않았다.

001_foundation.sql/002_initial_codes.sql을 버전·checksum·transaction lock으로 적용한다. 코드10/장비12/세부8/기본상태5/증상11/처리6이 초기값이다. 실제 병원부서는 등록하지 않으며 명시 초기화로 테스트부서3·계정6만 만든다. 상세 실행과 검증 결과는 ONCARE_DATABASE_SETUP.md 및 ONCARE_PHASE1_REPORT.md를 참조한다.

계정 유형은3개이며 user_roles는 users.user_type과 deferrable 복합FK로 일치시킨다. 세션은 토큰HMAC·credential_version·유휴/절대만료·회수시각으로 관리한다. 관리자 변경은 security_mutex로 직렬화하고 마지막 관리자 제거를 막는다. 기본상태 update/delete와 감사 update/delete는 trigger로 차단한다. DB owner를 절대 통제하는 보안 경계라는 뜻은 아니다.

## 2단계 실제 구현 (2026-12-04)

003_repairs.sql은 repair_requests/repair_history/repair_commands 및 repair_number_seq를 추가한다. 기존 001/002는 수정하지 않는다. 요청·실제 완료·서버 등록일시를 timestamptz로 구분하며 QUICK_COMPLETE의 알 수 없는 accepted_at/started_at은 null이다. FK는 부서/장비/업무/진행/사용자/기본상태에 연결한다. 업무번호 UNIQUE, 상태·완료 필수값 CHECK, 조회 인덱스, version trigger와 물리삭제 제한을 적용한다.

명령키는 (actor_id,command_id) PK와 payload_hash/성공 response를 저장한다. 같은 요청 재시도는 같은 응답이며 다른 본문은 충돌이다. 업무 행잠금→version 검사→업무변경→추가전용 이력/snapshot→감사→명령 응답을 단일 트랜잭션으로 처리한다. history/commands 수정·삭제는 금지한다. 미래 업무 테이블은 추가하지 않는다. 장기 미완료 개발 초기값은 기존 null일 때만 7일이다.

원본 엑셀 매핑과 실제 검증 결과는 [2단계 보고서](ONCARE_PHASE2_REPORT.md)를 기준으로 한다. 미완료는 날짜별 복사가 아닌 현재상태 조회다. 과거 기준일은 그날까지 기록된 마지막 history snapshot이며 마스터 이름은 현재 값이다.
## 3단계 실제 확장 (2026-12-05)

004_portal.sql: repair_requests.public_resolution(현장 공개 문장)/urgent/selfcare_result, selfcare_guides(기본중지·정수버전), selfcare_guide_versions(guide_id/version PK·snapshot 추가전용), selfcare_logs(부서/계정/장비·안내 버전·내용·결과·서버 확인시간·업무연계), portal_rate_windows(부서/작업 PK·10분 카운터). 신규4테이블로 총24개다. 기존001~003을 고치거나 업무를 복사하지 않는다.

005_public_progress.sql: progress_codes.portal_visible 기본false. 관리자가 공개 가능으로 지정한 활성 코드의 이름만 현장에 노출한다. 기존 코드의 자동 공개는 없다.

자가조치 결과 RESOLVED는 업무연계 금지, NO_GUIDE는 가이드/버전/snapshot null, 나머지는 버전FK와 당시내용 필수다. 업무연계는 unique repair_id·한번만 허용하는 update trigger로 보호한다. 버전/자가조치/업무/처리이력 삭제는 제공하지 않는다. 사용자가 수리 신청을 진행하지 않은 미해결 로그와 실제 연계 로그를 구분한다.

WEB/NORMAL/REQUESTED·서버일시·부서/등록계정은 서버에서 결정, 담당자·접수·시작·완료는null이다. 기존 명령키/번호/이력을 재사용하며 신청·로그연계·이력·감사는 원자적이다. 접수/현장취소는 같은 행 FOR UPDATE와 version으로 경합을 제어한다. 세부 사항은 [3단계 보고서](ONCARE_PHASE3_REPORT.md)를 따른다.
## 4단계 실제 알림 확장 (2026-12-05)

006_notifications.sql은 이벤트/개인수신/개인설정/운영설정/브라우저표시claim/탭lease/조회rate의7테이블을 추가한다. 전체31테이블이며001~005/업무자료는 초기화·삭제하지 않는다. notification_events.deduplication_key UNIQUE, recipients(event_id,user_id) UNIQUE, presentations(event_id,user_id,browser_id) PK+수신자복합FK, 사용자/업무FK·미확인/업무 인덱스를 적용한다. 이벤트와 읽음은 별도이며 업무처리이력과 알림감사를 구분한다.

기존 record() 안의 분리 onRepairChange()가 업무와 이벤트/수신자를 같은 transaction에서 저장한다. 신규WEB만 NEW_WEB_REQUEST, 지정/변경은개인수신, 현장취소는취소기록과관련대응종료다. 이벤트ID 커밋순서를 append advisory lock으로 보호한다. 재알림은 DB시간·업무행잠금·SKIP LOCKED·고유회차·최대50행/검사로 중복을 막는다. 개인 읽음은 재알림 종료조건이 아니다.

기본30초/5분/10분/3회/조회90일은관리자설정으로 검증한다. 보관은 해결알림 조회범위이며 자동삭제는없다. 메타정보를 묶고 매poll 환경설정 write를 제거했다. 상세필드·동시성·커서·보관한계는 [알림 설계](ONCARE_NOTIFICATION_DESIGN.md)를 따른다.

## 5단계 실제 장비관리 확장 (2026-12-05)

007_equipment.sql은 기존 숫자 코드에 operation_kind를 연결하고 COLLECT/LOAN/RETURN만 비중복 추가한다. repair_requests.equipment_asset_id는 nullable FK다. 신규10개: vendors, equipment_assets, equipment_jobs, equipment_movements, equipment_replacements, external_repairs, external_repair_history, equipment_loans, equipment_inspections, equipment_history. public 기본테이블41개, migration7개다. 기존001~006 체크섬은 유지한다.

장비는 한 현재 부서/위치를 가지며 상태와 업무5상태를 분리한다. 장비 쓰기 lock·version·transaction, 활성외부의뢰/활성대여 partial unique, FK/index, 이력추가전용·물리삭제차단을 적용한다. 교체 두 장비와 업무/이력은 같은transaction이다. 적용 완료 후 재처리는 자산효과 재적용/자동 역변경을 하지 않는다. 재고/명세서/수량 테이블은 없다.

[장비 설계](ONCARE_EQUIPMENT_MANAGEMENT_DESIGN.md), [외부 상태흐름](ONCARE_EXTERNAL_REPAIR_WORKFLOW.md)에 필드·제약·현재설치/과거이력·백업/복구를 정리했다. 기존 설계의 미래테이블보다 이 실제 구현을 우선한다.


## 6단계 6-A~6-D 설계안 (2026-12-07, 실제 미적용)

현재 실제 DB는41테이블·001~007이다. 사용자 추가지시의 불량 반출·교환·재교환까지 포함한 제안은 vendors3컬럼 확장과 신규10테이블로, 적용 승인 후51테이블이 된다. 거래명세서/품목/입고/불량/반출/첨부/장비연결/이력이며 원장·현재고·회계·구매취소/환불은 제외한다. 기존 수리업무코드·테이블·데이터를 삭제/초기화하지 않는다.

SQL은 [검토안](sql/ONCARE_PHASE6_DRAFT.sql)에만 있으며 자동 migration 폴더에008을 만들지 않았다. TEST/격리표식 guard는 실제LOCAL 실행을 거절한다. 본 구현/실제마이그레이션은 승인 전이다. 현재41테이블2585행의 읽기전용 백업·격리복구(행/NULL/FK99/sequence9)를 확인했다.

[구매 설계](ONCARE_PURCHASE_DOCUMENT_DESIGN.md), [입고·교환 설계](ONCARE_GOODS_RECEIPT_DESIGN.md), [사전 보고서](ONCARE_PHASE6_REPORT.md)에 필드·PK/FK·수량정의·금액·보존·검증 한계를 정리했다. 원본23행은 순번별 보존하며 품목 반복을 중복삭제하지 않는다. PDF/실거래정보는 개발 DB에 저장하지 않았다.


## 2026-12-07 — 6.5단계 서비스 분리 설계 변경

업무 DB 분리는 하지 않으며 기존 데이터·ID·관계를 유지한다. 세션 audience 또는 서비스 매핑 확장 후보만 검토하고, 6단계 최종 스키마 기준으로 별도 비파괴 SQL과 승인 후 적용한다. 이번 작업에서 SQL/마이그레이션/테이블은 변경하지 않았다. 개발·TEST와 운영은 별도 DB/접속계정/키를 유지한다.

상세 기준: [서비스 분리 설계](ONCARE_SERVICE_SEPARATION_DESIGN.md). 미구현 제안이며 사용자 소스 변경 승인 전 적용하지 않는다.


## 6-E 실제 적용 결과

사용자 승인으로 [008_purchases.sql](../apps/oncare-v2/migrations/008_purchases.sql)을 LOCAL 개발 Neon에 적용했다. 기존41테이블을 보존하고10개 테이블을 확장하여51개, 마이그레이션8개다. vendors의 business_no·business_address·vendor_kind는 선택 기본값이며 기존 값·업무코드는 변경하지 않았다. purchase_documents에는 source_sha256·registration_fingerprint와 업체별 문서번호 중복 인덱스를 추가했다. 재실행은 checksum으로 적용0개다. goods_receipt_items.good_quantity는 생성 컬럼이며 복구 시 입력하지 않고 재계산 후 전체 해시를 대조한다. 실제 재고원장/현재고 테이블은 없다.



## 2026-12-14 — 승인된 7단계 실제 적용 완료
2026-12-14 사용자 승인에 따라 7단계 009·API·화면을 실제 구현하고 개발 Neon·격리·브라우저 검증을 완료했다. 운영 도입과 실무 사용자 검수는 별도다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 중단 상태를 유지한다. 실제 DB63테이블/001~009, 기존51테이블3,403행 보존, 과거 입고 자동 반영0. 327개 자동시험 및 실제 Neon15개 검증(독립 연결 경합8종) 통과. 실제 기초재고/전환일은 미정, 신규 입고 연계는 관리자 명시 활성화가 필요하다. [실제 구현 보고](ONCARE_PHASE7_IMPLEMENTATION_REPORT.md), [사용자 검수](ONCARE_PHASE7_USER_GUIDE.md).


## 2026-12-15 EMR 실제 구현 반영

010 EMR 인증 비파괴 확장 적용. 기존001~009 보존. 과거 WEB 신청을 EMR로 소급 추정하지 않고 신규 portal_auth_method 필드로 구분한다. 신규 설계된9단계 마이그레이션은010을 덮어쓰지 말고 다음011 이상 번호를 검토한다.

상세: [구현·완료 보고](ONCARE_EMR_AUTH_IMPLEMENTATION.md), [API](ONCARE_EMR_AUTH_API.md), [DB](ONCARE_EMR_AUTH_DB.md), [시험](ONCARE_EMR_AUTH_TEST_REPORT.md).


## Executive Insight
새 테이블·컬럼·마이그레이션 없음. 기존 업무, 코드, 사용자, 자산, 명세서·입고, 재고 테이블을 REPEATABLE READ로 조회한다. 운영 DB 연결 및 변경은 수행하지 않았다. [원본·집계 기준과 검증](ONCARE_EXECUTIVE_INSIGHT_EX03_EX10_REPORT.md).

## 복합기대형 기준코드 추가

015_large_mfp_code.sql은 equipment_types에 MFP_LARGE(복합기대형)를 ON CONFLICT DO NOTHING으로 1건 추가한다. 테이블·컬럼·기존 코드 변경은 없다. 확인된 개발 LOCAL DB에 백업 후 적용했고 기존 장비구분 15건을 보존했다. 운영 DB는 미적용이다. 수리팀 부서 등록은 기존 departments·감사·created_by·registration_source를 재사용한다.
