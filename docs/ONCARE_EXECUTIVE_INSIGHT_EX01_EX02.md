# Executive Insight EX-01·EX-02 분석 및 화면 시안

## 범위와 기준

소스 기준은 `f961abd41bbe08e3359a50e77de5c2fefd335821`이다. 기존 마이그레이션과 실제 서버·화면 소스를 확인했다. 운영 DB의 업무·개인정보는 조회하지 않았다. 이 문서의 판정은 데이터 구조의 구현 가능성에 대한 분석이며 현재 운영에 실제 실적이 존재한다는 뜻이 아니다.

산출물은 이 분석서와 `docs/executive-insight/preview.html`, PC·태블릿·모바일 PNG다. HTML은 네트워크 요청 없이 고정된 가상 예시로 동작하며 기간·상세 링크는 연결 방식을 설명하는 시안이다. 실제 통계 계산이나 API는 구현하지 않았다.

## 기존 구조와 권한

- 사용자 권한은 `roles`, `users.user_type`, `user_roles`에 있다. `MANAGER_VIEWER`와 `users.is_assignable`, `users.receives_new_repair_alerts`는 014 마이그레이션 및 현재 제품에서 구현되어 있다.
- MANAGER 로그인은 기존 개인 계정·세션을 사용한다. `src/application.mjs`의 조회 전용 허용 경로, `repairs.managerRead/currentManager`는 ADMIN/TECHNICIAN/MANAGER_VIEWER 조회를 허용한다. **임원 전용 집계에는 이 공용 검사만 사용하면 안 된다.** 신규 임원 API에서 활성 MANAGER_VIEWER와 유효 세션·자격 버전을 재확인해야 한다. ADMIN과 TECHNICIAN의 직접 호출도 403으로 처리한다.
- `public/app.js`의 팀장·임원 시작은 현재 전체 업무일지다. 독립 운영 대시보드와 `/analytics/dashboard`는 실제 제품 라우트에서 확인되지 않았다. 기존 9단계 문서는 설계 자료다. EX-03 이후 승인되면 MANAGER_VIEWER 전용 메뉴와 시작 화면을 추가하고 다른 역할의 시작 화면은 기존대로 사용한다.
- MANAGER_VIEWER의 실무 알림 API 및 타이머 제외와 담당자 배정 제외는 구현돼 있다. 신규 대시보드의 미접수 숫자는 업무 집계에서 가져온다.
- 기존 MANAGER URL에서 메뉴 해시를 사용할 수 있다. 화면에는 MANAGER_VIEWER만 전용 메뉴를 표시하고, 직접 해시 입력과 신규 API 접근을 서버에서 각각 검증한다. 별도 인증·DB 사용자 테이블은 필요하지 않다.

## 실제 데이터와 날짜

| 영역 | 기존 테이블 및 핵심 컬럼 |
| --- | --- |
| 업무 | `repair_requests.id, status, request_source, work_type_id, equipment_type_id, department_id, assigned_user_id, equipment_asset_id, requested_at, accepted_at, completed_at, completed_by, symptom, resolution, remarks` |
| 이력 | `repair_history`의 `repair_id, action_type, previous_status, new_status, previous_assigned_user_id, new_assigned_user_id, changed_at, changed_by, snapshot` |
| 기준정보 | `work_types.code, operation_kind`, `equipment_types.id, name, active`, `departments.id, code, name, active` |
| 자산 | `equipment_assets.id, status, equipment_type_id, asset_no, serial_no, installed_on, department_id`, `equipment_jobs`, `equipment_history` |
| 구매 | `purchase_documents.status, delivered_on, registered_at`, `purchase_document_items.document_id, source_sequence, removed, supply_amount, vat_amount, total_amount` |
| 검수 | `goods_receipts.status, received_on, kind`, `goods_receipt_items.good_quantity, bad_quantity`, `purchase_line_receipt_totals`의 일반미납·교환대기 |
| 재고 | `inventory_transactions.occurred_on, kind, item_id, location_id, in_quantity, out_quantity`, `inventory_balances.quantity`, `inventory_policies.safety_quantity`, `item_master.unit, inventory_enabled, management_mode` |

현재 업무 상태는 REQUESTED·ACCEPTED·IN_PROGRESS·COMPLETED·CANCELLED다. 업무 발생일은 `requested_at`, 접수 처리일은 `accepted_at`, 실제 완료일은 `completed_at`이며 등록일 `created_at`과 구별한다.

기존 주간보고 B안은 승인된 13개 업무코드 01~09·99·COLLECT·LOAN·RETURN을 대상으로 취소를 제외한다. 주간 범위는 월요일 00시 이상, 일요일 00시 미만이며 일요일 발생 업무를 제외한다. 일반 업무일지의 월간·일간 조회는 일요일도 포함한다.

### 승인 검토용 기간 제안

- 기본값은 이번 달이다. 오늘·이번 달·올해·직접 기간은 일요일 포함, 주간 선택은 기존 B안과 같은 월~토 범위를 사용한다.
- 주간 단위 추이에서 일요일을 제외한다는 표기를 명시한다. 월간 전체 추이를 주 단위로 바꿀 때는 일요일을 빠뜨리지 않도록 일반 주차 집계와 B안 월~토 집계를 구별한다. 이 구분과 표기 방식은 EX-03 착수 전에 확정한다.
- 모든 경계는 Asia/Seoul에서 계산하고 실제 조건은 시작 이상·종료 미만을 사용한다. 조회시점 `observedAt`을 응답에 포함한다.
- 진행 중 기간은 조회시점까지의 실적을 이전 대응 기간의 같은 경과시간과 비교하는 안이다. 월 비교는 전월 같은 경과일수, 주간은 지난주 같은 요일·시각, 올해는 전년 대응 날짜·시각으로 제안한다. 전월 길이 차이·윤일은 사용한 비교 범위를 화면에 표시한다.
- 완료 건수는 해당 발생 집단의 조회시점 현재 상태다. 실제 완료실적은 과거 발생을 포함하되 현재 COMPLETED이며 완료일이 범위 안인 고유 업무를 센다. 재처리 후 다시 완료한 과거 회차는 기존 B안과 마찬가지로 중복 실적으로 세지 않는 안이다.
- 이전 발생량 0건 또는 기간 데이터 없음이면 증감률은 `—`로 표시한다. 신규 발생만 있는 경우 “이전 0건 → 이번 N건”을 함께 표시한다.

## 지표별 구현 가능성과 추가 작업

| 지표 | 데이터 출처·집계 제안 | 기존 API 재사용·추가 개발 |
| --- | --- | --- |
| 기간 발생 | `repair_requests` 고유 id, requested_at 기간, CANCELLED 제외, 승인된 업무코드 집합 | `GET /repairs` 필터와 B안 SQL 재사용 가능. 기간 집계 전용 SQL 추가 |
| 완료·미완료·처리율 | 위 발생 집단의 현재 COMPLETED / REQUESTED·ACCEPTED·IN_PROGRESS, 완료÷발생. 0건은 처리율 — | `GET /repairs/summary`는 오늘·월 고정이라 임의 기간 대체 불가. 집계 SQL 추가 |
| 실제 완료실적 | COMPLETED + completed_at 기간, 발생기간 제한 없음 | 기존 `date_basis=completed_at`와 `repair_completed` 인덱스 재사용. 별도 KPI 추가 |
| 이전 대비 증감 | 승인된 동일 업무 범위로 이전 대응기간의 발생 건수 비교 | 현재 API 없음. 비교기간 계산 및 두 기간 집계 추가 |
| 신규 미접수 | 현재 WEB + REQUESTED | `/repairs/pending-web`, `/repairs/summary.pending_web` 재사용 |
| 미지정·전체 미완료 | 현재 미완료 상태, 미지정은 assigned_user_id IS NULL. 신규 미접수와 겹칠 수 있음 | `/repairs?mode=pending&assigned_user_id=unassigned` 재사용. 미지정 숫자 추가 |
| 장기 미완료 | 현재 미완료 및 KST 날짜차 ≥ `system_settings.long_pending_days`, 미설정 시 7 | `/repairs?mode=pending&long_pending=true` 재사용. 실제 임계값을 제목에 표시 |
| 장기 업무 표 | 업무번호·부서·분류·증상·담당자·발생일·경과일수·상태·resolution/remarks | `/repairs`, `/repairs/:id`, `/history`. 기존 전용 지연사유 컬럼은 없음. resolution을 임의로 지연사유로 단정하지 않음 |
| 일·주·월 추이 | 발생일 집계와 완료일 집계 각각 수행. 서로 다른 집단임을 표기 | B안 GROUP BY 방식과 시간대 재사용. 장기기간 버킷·0건 날짜 채우기 추가 |
| 분류별·부서별 장애 | `work_types.operation_kind='REPAIR'`인 유효 업무만 별도 집계 제안. 장비분류/부서 id로 그룹, 장비 미분류 포함 | `work_type_id`·부서·분류 필터 재사용. REPAIR 유형 필터와 상위5 집계 추가. 외부수리 포함 여부 승인 필요 |
| 담당자별 현황 | 기간 발생 업무의 현재 assigned_user_id별 완료/미완료. 현재 담당 중은 기간과 별개 | 기존 담당자 필터 재사용. 이름/코드순, 개인 순위 제외. 현재 MANAGER_VIEWER는 개인 행에서 제외하고 과거 연결 건수는 “과거 담당·현재 조회권한 계정” 별도 합계로 보존 |
| 보유 자산 | `equipment_assets`의 RETIRED 제외 제안. 설치 INSTALLED, 대여 LOANED, 수리 UNDER_REPAIR·EXTERNAL_REPAIR, 보관 STANDBY·COLLECTED | `/equipment`, `/equipment/installed`, `/equipment/export` 재사용. 상태별 집계 추가. “설치·대여”와 “정상 작동”은 다른 의미이므로 실제 상태명을 표시 |
| 반복 장애 | 동일 equipment_asset_id와 수리 업무의 반복, 식별자 없는 업무는 집계 범위 누락을 표시 | 이력 연결은 존재. 관찰기간·횟수·재처리 포함·동일증상 기준 미승인. 현재는 기준 협의 필요 |
| 교체 검토 | 자산별 연식·고장·비용 등 승인 기준 필요 | 제조일·구매원가·통일된 교체기준 미확인. 현재 숫자 제공 보류 |
| 구매 건수·금액 | REGISTERED, delivered_on 기간. 문서별 중복 제거 후 removed=false 상세의 total_amount 합계, VAT 포함. 확정은 registered_at과 구분 | `/purchases`, `/purchases/export` 재사용. 목록이 초안·취소를 포함할 수 있어 등록확정 집계 별도 적용 |
| 검수 완료·대기 | goods_receipts의 CONFIRMED 및 received_on 기간, 현재 DRAFT 초안. 문서 건수와 입고 건수는 별개 | `/purchases/reports?kind=receipts` 재사용. “검수 대기”는 초안 건수로 제안. 일반 미납과 교환 대기는 `purchase_line_receipt_totals`로 별도 표시 |
| 관리 재고 품목 | 활성·inventory_enabled, NON_STOCK 제외 품목 id DISTINCT | `/inventory/references`, `/inventory/balances` 재사용. 위치 조합 행과 품목 수 구분 |
| 안전재고 부족 | 품목·위치 정책 우선, 공통 정책 차선. 수량 < 유효 safety_quantity | `/inventory/balances?shortage=true` 재사용. 품목수·위치조합 수 함께 표기, NULL은 미설정으로 구별 |
| 기간 입출고 | inventory_transactions occurred_on 기간, 기존 원장·역거래 정책으로 품목·위치·단위별 집계 | `/inventory/period`, `/inventory/export?kind=period` 재사용. 대·개·통을 하나의 수량으로 합산하지 않음 |
| 주간보고 | 기존 월~토 13개 업무코드, 현재 상태 및 Excel 스냅샷 | `/reports/weekly-work`, `public/weekly-report.js`의 Excel·A4 가로 출력 재사용 |

서로 다른 원장과 상세행을 한 번에 JOIN하여 업무·금액을 곱집계하지 않는다. 업무는 고유 업무ID, 구매는 문서별 금액, 입고는 검수ID, 재고는 원장 거래ID로 먼저 집계한 결과를 합친다. 실제 0은 성공한 조회의 결과이며 미설정·집계 불가·조회 실패는 별도 상태로 반환한다.

## 화면 구성과 권한 설계안

기존 MANAGER 내부에서 Executive Insight 진입을 제안한다. MANAGER_VIEWER만 운영 종합현황 메뉴를 갖고 기본으로 진입하며, 업무일지·장비·구매·재고·주간보고 조회 메뉴는 기존 화면을 연결한다. 구현이 확인되지 않은 “통계 및 분석” 메뉴는 시안에서 제외했다. KPI와 분석 카드가 필요한 현황을 대신 보여 준다.

상단 6개 KPI → 기준시점 관리사항 → 업무 추이/장비별 수리 → 장기 미완료/부서별 수리 → 담당자 현황 → 자산·구매·재고 순이다. 1440px PC, 768px 태블릿, 390px 및 360px 모바일에서 재배치했다. PC 장기 미완료 표의 담당자는 작은 화면에서 기존 상세 연결로 확인하는 구성안이다. 실제 사용자 프로필과 역할은 승인 후 기존 세션 데이터로 연결한다.

관리사항 카드의 목록은 동일 기간·필터를 기존 조회 화면으로 넘겨야 한다. 기존 `public/repairs.js`의 모듈 내부 필터 상태와 대시보드 필터 전달은 아직 연결돼 있지 않으므로 EX-05에서 명시적인 전달 계약이 필요하다. 없는 필터를 단순 링크만 추가하여 동작한다고 보고하지 않는다.

## 서버 API·성능 계획

새 API 제안은 `GET /api/v1/executive/overview`다. 기존 MANAGER_VIEWER 허용 경로에 전용 GET을 추가하고 해당 핸들러에서 MANAGER_VIEWER 단독 권한과 활성 세션을 확인한다. 이 API는 현재 미구현이다.

진입·기간 변경·수동 갱신에 한 번 호출하고 기간 KPI와 현재시점 관리지표의 기준을 응답에 구분한다. 반복 요청은 이전 요청 취소와 마지막 요청 결과만 반영하는 방식으로 제안한다. 동일한 DB 스냅샷에서 업무·구매·재고를 모듈별 SQL로 집계하며, 그래프마다 별도 호출하지 않는다. 새 통계 테이블·스키마나 폴링은 현재 필요하지 않다.

기존 인덱스 `repair_requested`, `repair_completed`, `repair_pending`, `repair_department`, `repair_equipment`, `repair_assigned`, `pending_web`, `repair_asset` 및 구매·재고 인덱스를 우선 활용한다. 실제 집계 SQL·실행계획·동시 요청 부하는 승인 후 EX-03 이후에 검증한다.

## 사용자 확인이 필요한 집계 기준

1. 일간·월간·연간은 일요일 포함, 주간 선택은 B안처럼 월~토로 유지할지.
2. 진행 중 기간은 이전 대응기간의 같은 경과시간으로 비교할지. 월말·윤일에는 실제 비교범위 표시를 허용할지.
3. 장애 분석은 REPAIR만 대상으로 하고 외부수리는 별도 현황으로 둘지.
4. “검수 대기”는 입고 DRAFT 건수로 표시하고 미납·교환 대기를 별도로 둘지.
5. 전체 보유에서 RETIRED를 제외하고 보관·회수를 구별하여 표시할지.
6. 반복 장애 관찰기간·횟수와 재처리 포함 여부. 교체 검토 지표는 승인 기준 확보 전 보류할지.

## 검증과 진행 상태

EX-01 소스 분석과 EX-02 가상 화면 시안을 완료했다. Edge에서 1440·768·390·360px의 가로 넘침 없음과 JavaScript 오류 0건, 안내 대화상자 및 기간 입력 표시를 확인했다. PC·모바일 캡처를 직접 열어 확인했다. 일반 조회·집계·데이터 갱신 및 권한 API를 실제로 구현한 결과는 아니다. 제품 소스·DB·운영 배포는 변경하지 않았고 EX-03 이후는 승인 대기다.



## 후속 승인 이력
위 내용은 EX-01·EX-02 당시 분석 스냅샷이다. 사용자 집계 기준 승인 후 [EX-03~EX-10 실제 구현 보고](ONCARE_EXECUTIVE_INSIGHT_EX03_EX10_REPORT.md)에 전용 API·기본 화면·검증을 반영했다. 반복 장애·교체 검토는 보류한다.
