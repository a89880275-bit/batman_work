# OnCare 2.0 API 계약 초안

작성일 2026-12-04. API는 아직 구현되지 않았다. 논리 prefix `/api/v1`이며 실제 Netlify Functions 매핑은 승인 후 결정한다. 현재 운영 경로를 rewrite하지 않는다.

## 1. 공통 계약

- 세션 인증과 서버 역할·부서 인가. DEPARTMENT는 자기 부서 업무/가이드 결과/공지·알림만, TECHNICIAN은 수리 실무와 장비·구매·재고, ADMIN은 전체 기능이다.
- 상태 변경은 POST/PATCH와 CSRF·정확한 Origin 검사. 생성은 `Idempotency-Key`, 갱신은 `expected_version`을 사용한다.
- 같은 actor/operation/키+같은 본문은 같은 결과, 키+다른 본문은409. 요청내용/이력/원장/알림을 원자적으로 반영한다.
- ISO8601 timestamp는 offset 포함, 날짜는 YYYY-MM-DD, 표시 KST. 서버 recorded_at은 입력받지 않는다. 수량/단가/금액은 정밀 decimal 문자열 계약을 제안한다.
- 성공 `{data,meta:{request_id,next_cursor?}}`, 오류 `{error:{code,message,field_errors?},request_id}` 형태. 비밀·SQL·stack·실제 내부 원문을 노출하지 않는다.
- 401 미인증,403 권한 없음,404 비공개/없음,409 상태/멱등/중복 충돌,422 입력·재고·정책 위반,429 과다 요청. 비공개 ID 존재를 누출하지 않도록 정책을 통일한다.
- 목록은 cursor/limit·기간 상한·허용 정렬 필드. 관리자 메뉴 숨김과 별개로 모든 endpoint에 권한을 적용한다.

## 2. 인증과 기준정보

| API | 주체 | 검증·결과 |
|---|---|---|
| POST /auth/login, /auth/logout; GET /auth/me | 로그인/현재 세션 | 실패제한·계정활성·역할/부서·서버세션 회수 |
| GET /departments, /work-types, /equipment-types, /models, /templates | 허용 사용자 | 활성 코드와 역할별 필요한 범위 |
| /admin/users, /roles, /departments, /codes, /vendors, /guides, /templates, /settings | ADMIN | 코드 변경·비활성·권한·정책 감사 |
| GET /notices | 로그인 | 게시/노출기간 확인 |
| POST/PATCH /admin/notices | ADMIN | 안전한 텍스트·게시 이력 |

거래처/품목 마스터 관리의 담당자 위임 범위는 D02에서 확정한다. 실제 클라우드 관리자 비밀값을 API로 조회하는 기능은 두지 않는다.

## 3. 통합 업무 생성

| API | 최초 상태·역할 | 검증 |
|---|---|---|
| POST /repairs/web | REQUESTED, 부서 또는 관리자 | 세션 부서·신청자 이름·위치·종류·증상, 가이드/예외 |
| POST /repairs/phone | ACCEPTED, 수리팀/관리자 | work_date·PHONE 경로·부서·업무/장비종류·의뢰내용·담당자 |
| POST /repairs/quick-complete | COMPLETED, 수리팀/관리자 | 전화 포함 실제경로·발생일·공통필드·처리내역·실제완료시각·처리담당자 |

세 route는 같은 repair_requests 서비스·테이블을 사용한다. 공통 선택 필드는 신청자 이름(웹만 필수), 모델/제조사·자산·비고·세부상태·유무상·외주/대체 연결이다. 초기 현장 사진 업로드 API는 제공하지 않는다. 예상하지 않은 첨부·개인 전화번호·환자 식별 필드는 거절한다.

간편 완료 입력 예시는 가상 정보다.

```json
{
  "work_date": "2026-12-03",
  "contact_channel": "PHONE",
  "department_id": "<가상 부서 UUID>",
  "work_type_code": "01",
  "equipment_type_code": "PC",
  "request_text": "시험용 PC 부팅 불가",
  "resolution": "시험용 저장장치 교체 후 확인",
  "actual_completed_at": "2026-12-03T15:00:00+09:00",
  "completion_user_id": "<가상 수리팀 UUID>"
}
```

서버는 entry_mode=QUICK_COMPLETE/recorded_at을 부여한다. 이 예시는 제안 스키마이며 실제 API 요청을 실행하지 않았다. 장비 영문코드·실제 접수시각 미상 규칙은 확정 후 schema로 고정한다.

## 4. 조회와 처리

| API | 주체 | 조건 |
|---|---|---|
| GET /repairs, /repairs/{id}, /repairs/{id}/history | 권한 내 | 부서 범위·페이지네이션·effective/recorded 구분 |
| GET /repairs/open | 수리팀/관리자 | 미완료3상태, 날짜/월 제한 없이 검색 가능 |
| POST /repairs/{id}/accept | 수리팀/관리자 | REQUESTED·expected_version·활성 담당자, 하나만 성공 |
| POST /repairs/{id}/assign, /start, /complete | 수리팀/관리자 | 담당·상태·version·완료내용/시각, 필요한 대리정책 |
| PATCH /repairs/{id}/progress | 수리팀/관리자 | 세부상태와 기본상태 정합·변경 이력 |
| POST /repairs/{id}/cancel, /reopen | 승인된 역할 | 사유·과거완료/cycle·출고 영향 반환, 자동 재고복귀 금지 |
| POST /repairs/{id}/parts | 수리팀/관리자 | 여러 부품/수량·명시 출고 연결, 작성만으로 차감 없음 |

완료 명령은 선택적 `post_parts=true`로 승인된 부품출고를 함께 확정하는 계약을 제안한다. 이미 출고된 행은 중복 처리하지 않고, 원자적 결합이 실패하면 업무 완료와 신규 원장 모두 롤백한다. 별도 완료와 출고 시점을 허용하는 정책은 D13에서 확정한다.

## 5. 가이드

GET /selfcare/guides, POST /selfcare/sessions, POST /selfcare/sessions/{id}/answers, POST /selfcare/sessions/{id}/finish. 적용 버전·부서·단계 순서·결과를 서버가 검사한다. SOLVED는 신청 생성 없음, UNSOLVED/UNABLE/URGENT/NO_GUIDE는 승인된 신청 경로다. 브라우저의 eligible 값만 믿지 않는다. 공지/문구/가이드는 관리자 관리 API와 조회 API를 분리한다.

## 6. 장비·외주

| API | 내용 |
|---|---|
| GET/POST/PATCH /equipment | 기본정보·고유관리번호·자산 없음 허용·상태변경 감사 |
| GET /equipment/{id}/history | 수리/설치/교체/회수·외주 연결 조회 |
| POST /installations, /installations/{id}/confirm | 원업무ID·수량·개별장비 연결·중복 설치대장 생성 방지 |
| POST/PATCH /external-repairs | 업체·유무상·예상/실제비·수리/회수/전달일·대체장비 |

모두 수리팀/관리자 역할이며 부서 사용자가 자산 전체 대장·비용을 볼 수 있다고 가정하지 않는다.

## 7. 구매·입고·재고

| API | 내용과 원자성 |
|---|---|
| POST /purchases; PATCH /purchases/{id}; GET /purchases | 헤더·여러 상세, 실제자료 전 필드/금액정책 잠정 |
| POST /purchases/{id}/confirm | 중복·문서계산 검증, 재고 증가 없음 |
| POST /receipts; POST /receipts/{id}/post | 구매상세별 부분입고, 미입고·문서version·잔액잠금·원장·이력 |
| GET /stock/balances, /stock/transactions | 품목·장소·신품/중고/불량·기간 필터 |
| POST /stock/documents; POST /stock/documents/{id}/post | 기초·입/출고·이동·회수·불량·폐기 등, 부족 검사·고유 확정키 |
| POST /stock/documents/{id}/reverse | 원본보존·사유·권한·누적 역분개 초과 방지 |
| POST /stock/counts, /stock/counts/{id}/confirm | 실사차이를 조정 문서로 확정, 잔액 직접수정 없음 |
| GET /items, /vendors, /purchase-history | 품목·거래처·당시 구매단가 |

세금/원가/부분취소 정책이 미정이면 해당 post/평가 명령은 활성화하지 않는다. 초과입고·타단위·음수/0수량 규칙은 D08/D09 결정 후 확정한다.

## 8. 토너·알림·통계·이관

| API | 계약 |
|---|---|
| POST /toner/issues, /toner/issues/{id}/post | 지급과 출고 연결·한 번 확정 |
| POST /toner/issue-lines/{id}/returns | 지급행잠금·부분반납·반납종류·누계 검사 |
| GET /toner/outstanding | 부서/지급일·미반납수량, 사용가능 재고와 분리 |
| GET /notifications?cursor=... | 30초 폴링, 신규 event/cursor·미접수건수·서버시각 |
| POST /notifications/{id}/ack | 사용자 확인 멱등 기록, 업무 접수와 다름 |
| GET /dashboard, /reports/*, /exports/* | 같은 filter 계약, 날짜 basis 필수, 권한·다운로드 감사 |
| POST /imports; GET /imports/{id}/preview | 원본변경 없음·중복 후보·누락/개인정보 검수 |
| POST /imports/{id}/approve, /commit | 관리자 승인·파일hash/원본행키·멱등·결과/오류, 단계10 전 미구현 |
| GET /integration/v1/worklogs | 단계12 읽기 scope·별도 서비스 인증·cursor·최소 필드 |

검증 계약은 [체크리스트](ONCARE_TEST_CHECKLIST.md), 원자성·관계는 [DB 설계](ONCARE_DATABASE_DESIGN.md)를 따른다. 이 문서의 전체 API가 현재 사용 가능하다는 뜻은 아니다.

## 1단계 현재 사용 가능한 API

위 전체 업무 API 표는 후속 계약이다. 실제 구현은 아래 범위뿐이다. prefix는 /api/v1이고 Vanilla 프런트·LOCAL Node HTTP·Netlify 표준 Request/Response handler가 같은 application 모듈을 쓴다. 실제 Netlify 배포는 하지 않았다.

| API | 권한과 동작 |
|---|---|
| GET /auth/csrf | 로그인 전 signed CSRF 발급만 공개, 업무/DB정보 반환 없음 |
| POST /auth/login | 아이디/비밀번호·CSRF·Origin·실패제한·서버세션 |
| GET /auth/me; POST /auth/logout; POST /auth/change-password | 현재 세션, 최초암호 변경 전 허용된 최소 기능 |
| GET /health | 로그인·암호변경 완료 필요, 상태/환경/서버시각만 |
| GET /health/db | ADMIN만, connected 여부만·접속주소/계정/DB명 반환 안 함 |
| GET /reference/{kind} | 활성코드·문구, DEPARTMENT의 부서는 자기 부서만 |
| GET /reference/work-statuses | 5개 핵심상태 읽기 전용 |
| GET /system/settings | 로그인 공통 허용목록 시간대·향후조회간격·안내만 |
| GET/POST /admin/users; PATCH /admin/users/{id} | 관리자 계정등록/수정·부서/권한/사용변경·세션회수 |
| POST /admin/users/{id}/reset-password, /revoke-sessions | 관리자 초기화/강제종료, 암호값 감사에 기록 안 함 |
| GET/POST /admin/{kind}; PATCH /admin/{kind}/{id} | departments/work-types/equipment-types/progress-codes/symptom-templates/resolution-templates |
| GET /admin/settings; PATCH /admin/settings/{key} | 관리자 typed allowlist·version, 핵심시간대/30초 고정 |
| GET /admin/audit-logs | 관리자만·페이지/검색·민감값 제외 |

수정 입력에는 expected_version이 필요하다. 코드/로그인ID는 등록 후 불변이며 명칭·순서·사용여부를 수정한다. 물리삭제 API는 없다. 잘못된 참조/형식422, 중복/버전409, 인증401, 권한403, DB/설정오류503으로 구분하고 내부예외/접속 비밀은 반환하지 않는다. 최초암호 변경 전에는 업무API가 PASSWORD_CHANGE_REQUIRED로 거절된다. 로그인/CSRF 외 모든 업무·상태 API는 인증을 요구한다.

새 실제 업무·가이드·공지·파일업로드·재고·구매 route는 미구현이다. 시스템 설정에 저장한 향후 재알림 기준이 현재 알림을 실행하지 않는다.

## 2단계 실제 구현 API (2026-12-04)

모두 ADMIN/TECHNICIAN 로그인과 최초암호 변경 완료가 필요하다. DEPARTMENT는 조회·상세·이력·집계·다운로드·쓰기 모두 403이다. 쓰기는 기존 Origin/CSRF/JSON 검증 및 트랜잭션 안의 현재계정/세션 검증을 적용한다.

| Method | /api/v1 이하 경로 | 기능 |
|---|---|---|
| GET | /repairs | 서버 검색/정렬/페이지 목록 |
| POST | /repairs | NORMAL/ACCEPTED 전화·직접 등록 |
| POST | /repairs/quick-complete | QUICK_COMPLETE/COMPLETED 사후 등록 |
| GET/PATCH | /repairs/:id | 상세/미완료 주요정보 수정 |
| POST | /repairs/:id/start | 접수→처리 중 |
| POST | /repairs/:id/complete | 접수/처리 중→완료 |
| POST | /repairs/:id/cancel | 접수/처리 중→취소, reason 필수 |
| POST | /repairs/:id/reopen | 완료→처리 중, reason 필수 |
| POST | /repairs/:id/assign | 미완료 담당변경, reason 필수 |
| GET | /repairs/:id/history | 시간순 diff/snapshot/담당자/사유 |
| GET | /repairs/summary | 발생·완료 당일/당월, 미완료·장기 |
| GET | /repairs/references | 활성 수리팀/관리자와 최근사용 부서 |
| GET | /repairs/export | 조회조건 전체 XLSX, 최대 10,000건 |

모든 쓰기에 command_id(UUID), 기존 업무 변경에는 expected_version(정수)을 보낸다. 같은 계정/키/본문 재시도는 같은 성공 결과, 다른 본문은 409 IDEMPOTENCY_CONFLICT, 버전 충돌은 409 VERSION_CONFLICT다. 필수/상태/참조/날짜 오류422, 미인증401, 권한403, 없음404, DB오류503이며 상세 접속정보를 숨긴다. 생성201, 수정/조회200. 실패는 성공 명령으로 기록하지 않는다.

생성 필수: request_source(PHONE/DIRECT), department_id, work_type_id, equipment_type_id, symptom, assigned_user_id, requested_at(시간대 포함 ISO). 선택: requester_name/equipment_location/manufacturer/model_name/asset_no/resolution/detail_status_id/cost_type(UNKNOWN/PAID/FREE)/remarks. 간편등록과 완료 처리에 resolution/completed_at/completed_by 필수다. 미래 완료·완료<발생은 차단한다. 상세수정에는 assigned_user_id/status/완료일을 직접 받지 않는다. 담당변경·상태전환 API를 사용한다.

조회: mode=all/pending/completed/daily, page(1~10000), limit=20/50/100, q(80자), department_id/equipment_type_id/work_type_id/assigned_user_id(unassigned 가능)/status/request_source, date_basis=requested_at/completed_at/created_at, from/to(YYYY-MM-DD), pending_first=true, long_pending=true, exclude_cancelled=true, as_of(기록 당시 KST 종료일), daily의 day. sort는 repair_no/requested_at/completed_at/department/equipment/model_name/symptom/resolution/status/assigned/created_at/elapsed_days/source/detail/remarks만 허용, direction=asc/desc. XLSX는 같은 필터를 적용하고 pagination은 무시한다.

통계와 재처리 실적 기준, 일별 합집합, 과거 조회 한계는 [사용자 안내](ONCARE_PHASE2_USER_GUIDE.md)를 따른다. 웹 신청과 accept/알림 API는 이번 단계에 구현하지 않는다.
출력의 report_type=monthly는 월별 제목을 지정한다. mode=daily 결과의 daily_group은 당일 발생/당일 완료/이전 미완료 중 하나이며 중복되지 않는다. 날짜 셀은 KST 변환한 Excel 날짜형, 자유입력은 문자열로 출력한다.

## 3단계 실제 API (2026-12-05)

현장 경로는 DEPARTMENT만, 가이드관리는 ADMIN만, 웹접수는 기존 ADMIN/TECHNICIAN만 허용한다. 최초암호 변경/세션/부서 활성·Origin/CSRF/JSON/허용필드를 검증한다.

| Method | /api/v1 이하 | 기능 |
|---|---|---|
| GET | /portal/equipment-types | 활성 장비·정렬·아이콘·가이드 유무 |
| GET | /portal/guides[/:id] | 활성 장비/가이드·표시버전, equipment_type_id 필터 |
| POST | /portal/selfcare-results | 검증된 해결/미해결/어려움/가이드없음 기록 |
| POST | /portal/repairs | 같은 계정의 미연계 자가조치 결과로 WEB 신청 |
| GET | /portal/repairs | 자기 부서 WEB만, 기본 최근30일 |
| GET | /portal/repairs/:id | 공개 허용 필드만 상세 |
| POST | /portal/repairs/:id/cancel | 자기 부서 WEB/REQUESTED 취소 |
| GET | /portal/summary | 자기 부서 신청/처리 중/최근30일 완료 |
| GET | /portal/submissions/:command_id | 응답유실·새로고침 시 자기 명령의 현재 공개 결과 복구 |
| GET/POST | /admin/selfcare-guides | 관리자 검색/장비필터/page50·신규 |
| PATCH | /admin/selfcare-guides/:id | 버전검증 수정/중지/재개/정렬 |
| GET | /repairs/pending-web | WEB/REQUESTED를 신청일 오래된순 조회 |
| POST | /repairs/:id/accept | 웹 신청의 기존 행에 담당자·접수일·상태/이력 저장 |

현장쓰기에 command_id UUID 필수. selfcare-results는 equipment_type_id/result(RESOLVED,UNRESOLVED,SKIPPED,NO_GUIDE), 가이드있는 결과는 guide_id/guide_version, SKIPPED는 reason 필수다. NO_GUIDE는 실제 활성 가이드가 없어야 한다. 활성 가이드 버전변경은409 GUIDE_CHANGED다.

신청은 selfcare_log_id/equipment_type_id/requester_name/equipment_location/symptom 필수, model_name/asset_no/additional_description/urgent 선택이다. department_id/담당자/상태/서버시간/내부처리 입력은 허용하지 않는다. 해결 로그·타계정·타장비·이미연계된 로그는422다. 신청/자가조치 성공201, 취소/접수/수정200. 같은 명령은 같은 결과, 다른 본문409; 미인증401·역할403·타부서ID404·입력422·빈도429·DB503이다.

취소는 command_id/expected_version/reason, 수리팀 accept는 command_id/expected_version/assigned_user_id를 보낸다. 수정충돌·동시접수/취소는409 VERSION_CONFLICT다. 전화 및 간편완료의 필수 담당자와 PHONE/DIRECT 검증을 느슨하게 하지 않는다.

현장목록: page20, from/to KST 날짜, equipment_type_id/status/q, mode=pending(날짜제한없음), processing(전체접수/처리중), recent-completed(완료일최근30일). client department_id 검색값은 부서범위를 바꾸지 못한다. 내부 resolution/remarks/cost/담당자ID/전체history·audit는 공개하지 않는다. public_resolution과 공개허용 활성 진행명 public_detail_status만 반환한다. 일반 reference의 progress-codes/resolution-templates/work-types는 부서에게403이다.

가이드 저장: command_id, equipment_type_id/title/symptom/steps, precautions/contact_when, sort_order/active/reviewed, 수정시expected_version. 활성화에는reviewed=true, HTML 거절, 기존 가이드 장비는 고정이다. 버전snapshot은 추가전용이다. 진행코드 관리자 저장에는 portal_visible boolean을 추가했으며 미지정시false다. 자유입력/가이드 합계 JSON 본문 한도는 기존16KB이므로 긴 안내는 간결하게 작성한다.

자동 알림/폴링/사진·파일 endpoint는 추가하지 않았다. 기술 빈도제한과 상세 공개 경계는 [보안계획](ONCARE_SECURITY_PLAN.md)을 따른다.
## 4단계 알림 실제 API

아래는 ADMIN/TECHNICIAN만 허용하며 DEPARTMENT는403, 다른직원 recipient_id의 변경/claim은404다. 조회/개인상태는 로그인 actor에 고정하며 이벤트 생성 API는 공개하지 않는다.

| Method | /api/v1 이하 | 기능 |
|---|---|---|
| GET | /notifications | filter=unread/hidden/전체, type(5유형), page30, 현재업무/읽음/종료/환경표식 |
| GET | /notifications/unread-count | 자신의 미확인수 |
| GET | /notifications/poll | cursor/baseline/리더조정·증분50·미확인·현재팝업상태·설정 |
| POST | /notifications/:recipient_id/read | 자신의 개별읽음 |
| POST | /notifications/read-all | up_to_event_id 상한까지읽음 |
| POST | /notifications/:recipient_id/dismiss | 센터숨김, 업무불변 |
| POST | /notifications/:recipient_id/claim | browser_id UUID의 표시1회claim |
| POST | /notifications/lease-release | 자신의browser_id/tab_id lease해제 |
| GET/PATCH | /notifications/preferences | 소리/팝업/시스템알림/음량과expected_version |
| GET/PATCH | /admin/notification-settings | 운영설정과expected_version, 관리자전용 |

poll 필수browser_id/tab_id(UUID), cursor(0포함bigint문자열), bootstrap=true는 기존목록 재생없이상한·건수초기화, coordination=locks 또는서버lease, visible은현재표시recipient ID최대5개다. event_id와recipient_id를 혼동하지 않는다. 결과cursor/events/updates/unread_count/pending_web_count/preferences/settings/server_time을 반환한다. 다른리더면 leader=false다. 새이벤트50개는 오름차순 커서이며 수정된업무는visible 업데이트로 정리한다. 알림목록은사용자별·해결알림은보관일수 범위를 적용한다.

preferences: sound_enabled/popup_enabled/browser_notification_enabled boolean, sound_volume 정수0~100, expected_version. 기본소리off/팝업on/시스템off/음량50이다. 브라우저 실제권한/AudioContext와 서버설정은별개다.

운영설정: new_request_enabled(표시·재생), poll_seconds5~300, reminder_enabled, first_reminder_minutes/repeat_reminder_minutes1~1440, max_reminders0~10, recipient_roles(TECHNICIAN/ADMIN,1개이상), recipient_user_ids(활성직원UUID,미선택역할전체), retention_days7~3650, after_hours_policy(UNCONFIRMED/INFORMATION_ONLY), after_hours_note200자, expected_version. 초기30/5/10/3/90. 재알림생성off와표시off를 구분한다. 보관기간은자동삭제가 아니다.

쓰기Origin/CSRF/JSON·허용필드·현재계정/세션·version을 검증한다. 성공200, 입력422/권한403/미인증401/없음404/충돌409/과도poll429/DB503이다. 조회rate는사용자90회/분이다. 자동poll/unread-count/표시claim/lease해제는세션 유휴시간을 갱신하지 않으며 기존 사용자조작 API의 인증동작은 유지한다.

업무상태변경은 기존 접수/담당변경/취소API만 사용한다. 내담당은기존assigned_user_id 필터, urgent_first=true를기존조회/엑셀에도적용한다. 주기적 전체업무조회·알림위조·외부SMS/Push/Agent endpoint는없다.

## 5단계 실제 API

모두 인증·최초암호변경 완료·ADMIN/TECHNICIAN이 필요하며 현장은403이다. 쓰기는 기존 origin/CSRF/JSON 제한과 command_id를 사용한다.

|메서드/경로|동작|
|---|---|
|GET/POST /api/v1/equipment|검색목록/기본정보 등록|
|GET/PATCH /api/v1/equipment/:id|상세/메타데이터 수정·expected_version|
|GET /api/v1/equipment/duplicates|asset_no/serial_no 중복조회|
|GET /api/v1/equipment/:id/history|장비 시간순이력·최대1000|
|POST /api/v1/equipment/:id/state|미설치 장비의 보관/내부수리/회수 상태확인·사유·버전|
|GET /api/v1/equipment/installed|현재 설치/지급부서·구분 집계|
|GET /api/v1/equipment/movements|설치·이동·회수 등 추가전용이력|
|GET /api/v1/equipment/export|조건 일치 최대10000행 XLSX·installed=true 선택|
|POST /api/v1/equipment/work|단일 통합 업무등록·유형별detail·진행/간편완료|
|GET /api/v1/equipment/work/:repairId|저장된 상세계획/점검연결|
|POST /api/v1/equipment/work/:repairId/followup|완료점검의 명시적 단일 후속수리 생성|
|GET/POST /api/v1/vendors|업체목록/관리자만 신규등록|
|PATCH /api/v1/vendors/:id|관리자 수정·사용중지·버전|
|GET /api/v1/external-repairs|업체/상태/진행중 검색|
|GET /api/v1/external-repairs/:id|현재상세/변경이력|
|PATCH /api/v1/external-repairs/:id/status|버전·허용전환·날짜·참고비용·반출/재입고|
|GET /api/v1/equipment-loans|active/overdue/all 목록|
|PATCH /api/v1/equipment-loans/:id|미반납 건의 예정일/비고 수정·버전|

설치/교체/이동/회수/점검/외부의뢰/대체지급/반납은 중복 쓰기API를 만들지 않고 equipment/work의 work_type_id→operation_kind로 선택한다. 예시 본문: {command_id,work_type_id,department_id,equipment_type_id,assigned_user_id,requested_at,symptom,resolution,completed,detail}. detail은 유형별 허용필드만 받는다. 장비는 asset_id/asset_version, 교체는 second_asset_id/second_asset_version, 이동·회수는 조회 당시 from_department_id/from_location, 반납은 loan_id/loan_version도 검증한다. INSTALL의 new_asset은 같은transaction 등록용이다.

기존 repairs/quick-complete/상태API/필터/엑셀을 재사용하고 equipment_asset_id 선택연결을 추가했다. 통합일지 work_type_id 필터와 work 정렬을 제공한다. 중복번호 미확인409, 버전409, 입력/불허전환422, 권한403, DB실패503이다. 비용·내부메모는 현장에 반환하지 않는다. 종료 외부의뢰 수정/자동자산역복원/재고API는 없다.


## 6-D 당시 API 제안 (이력 — 최신 실제 API 절 우선)

아래는6-D 구현계획이다. 경로/권한/파일처리를 현재 구현된 기능처럼 호출하지 않는다. 직원·관리자만 문서/입고·PDF/엑셀에 접근하고 현장은 차단한다. 기존 업체관리의 관리자쓰기 권한을 유지한다.

|제안 경로|역할·동작|
|---|---|
|GET/POST/PATCH /api/v1/items[/:id]|직원조회, 관리자 품목생성/관리방식/사용중지|
|POST /api/v1/items/bulk|관리자 품목 일괄생성. 반복 명세서행을 병합하는 API 아님|
|GET/POST /api/v1/purchase-documents|조건조회/초안·직접등록|
|GET/PATCH /api/v1/purchase-documents/:id|헤더/원본·상세·경고·입고/장비관계, 초안만 수정|
|POST .../:id/register, .../:id/cancel|검수·버전/명령키·불일치확인·취소사유/후속검증|
|POST .../:id/attachments|별도 인증/CSRF·제한된PDF 업로드. LOCAL 검증만 우선|
|GET /api/v1/purchase-attachments/:id/content|인증·문서권한 확인 후 비공개 다운로드|
|GET/POST /api/v1/goods-receipts|기간/상태/품목/업체/부서·최초/교환수령 초안|
|GET/PATCH .../goods-receipts/:id|수령상세·불량/반출/교환관계·초안 수정|
|POST .../:id/confirm, .../:id/cancel|원본행별 현재 잔여량·검수·후속 장비·반출 확인|
|GET /api/v1/receipt-defects|같은 입고 상세 안에 표시할 불량·교환대기|
|POST /api/v1/receipt-defects/:id/dispatches|불량의 부분/전체반출·날짜·선택증빙|
|POST /api/v1/defect-dispatches/:id/exchanges|반출에 연결된 교환수령 초안·재검수, 불량이면 새이력|
|POST /api/v1/receipt-items/:id/assets|정상 확정 개별장비의 slot에만 생성/연결|
|GET /api/v1/purchase-exports/:kind|목록/상세/기간입고/미입고/예정부서/업체별엑셀|

PDF 추출은 브라우저 로컬 워커 우선이라 실제PDF 서버전송을 기본 전제로 하지 않는다. 새 구매 JSON만 제한적 크기확장/행수상한을 검토하고 기존16KiB를 전역해제하지 않는다. 업로드는 현재 JSON전용 가드 앞뒤의 인증/CSRF/스트림경계를 별도 검증해야 한다. API본문의 소수는 문자열, 금액/수량 계산은고정소수/DBnumeric이다.

현재 actor+command_id 패턴을 재사용하지만 원본/반출 고유참조와 잔여량 검증으로 직원간 중복도 막는다. 다른문서ID 접근·PDF저장키 조작·현장사용자·확정수정·초과/중복교환을 승인후 실제API에서 검증한다. [입고 설계](ONCARE_GOODS_RECEIPT_DESIGN.md), [검증 현황](ONCARE_PHASE6_REPORT.md)을 따른다.


## 2026-12-07 — 6.5단계 서비스 분리 설계 변경

현재 /api/v1/*는 유지한다. 신규 로그인 후보는 /api/v1/auth/help/login 및 /api/v1/auth/manager/login이며 아직 구현되지 않았다. HELP는 부서 계정, MANAGER는 개인 TECHNICIAN/ADMIN만 세션 발급한다. 업무별 서버 허용목록으로 지정된 쿠키와 audience만 검사하고 다른 쿠키 fallback은 금지한다. 공통 me/암호/로그아웃도 서비스 고정 문맥을 사용한다. 미인증401·권한403·타부서404 및 API JSON 응답을 유지한다.

상세 기준: [서비스 분리 설계](ONCARE_SERVICE_SEPARATION_DESIGN.md). 미구현 제안이며 사용자 소스 변경 승인 전 적용하지 않는다.


## 6단계 실제 API (2026-12-07)

아래가 실제 구현 경로다. 이전 6-D 제안의 /items·/purchase-documents 경로와 첨부 업로드 API는 구현하지 않았다. 공통 /api/v1을 유지하며 6.5단계 경로/세션 분리는 미구현이다. ADMIN/TECHNICIAN만 접근하고 품목/거래처 설정 쓰기는 ADMIN만 허용한다.

|메서드·경로(/api/v1 기준)|구현 내용|
|---|---|
|GET /purchases/references|활성 부서·장비코드 및 업체·품목 참조|
|GET/POST /purchase-items, PATCH /purchase-items/:id|품목조회/관리자 등록·수정·사용중지|
|POST /purchase-items/bulk|관리자50개 이내 원자적 일괄등록|
|PATCH /purchases/vendors/:id|기존 업체 사업자번호·주소·구분 확장|
|GET/POST /purchases|조건/페이지 조회·가상자료 초안 저장|
|GET/PATCH /purchases/:id|전체 상세/이력 및 초안 수정|
|POST /purchases/:id/register, /cancel|검수확정·문서등록 취소|
|POST /purchases/:id/receipts|최초/교환, 전체/부분, 검수대기/확정|
|POST /purchase-receipts/:id/confirm, /cancel, /reinspect|검수확정·취소·미확정 검수 정정|
|POST /purchases/:id/dispatches|불량 반출|
|POST /purchase-dispatches/:id/cancel|후속 교환 없는 반출 취소|
|POST /purchases/:id/assets|정상 개별장비 슬롯 생성/연결|
|GET /purchases/installation-waiting|미설치 연결장비·예정/실제 부서|
|GET /purchases/export, /purchases/:id/export|목록/상세 XLSX|
|GET /purchases/reports, /purchases/reports/export|receipts/outstanding/allocations 조회·XLSX|

쓰기에는 command_id UUID가 필요하며 기존행 변경에 expected_version을 사용한다. 동일 actor+명령+본문은 기존 응답, 다른 본문은409다. 구매수량·금액은 소수 문자열이며 quantity3자리/unit_price4자리/금액2자리다. 현장403·미인증401·타객체404·버전/중복409·입력/잔여량 위반422다. PDF 바이너리 API는 없다. 새 구매 및 입고검수 JSON만256KiB, 기존 다른 요청16KiB를 유지한다. 문서200행/품목일괄50개/보고10,000행 제한이다.

POST /purchases 예시(가상자료만): vendor_id·delivered_on·synthetic_data:true·lines[]. 각 행은 source_sequence·item_id·allocation_mode(DEPARTMENT+department_id 또는 GENERAL_STOCK)·quantity·unit_price·supply_amount·vat_amount·total_amount·reviewed를 사용한다. 수정 시 반환된 행 id를 유지한다. 생략/제외행은 removed로 남는다. source_values/source_bbox는 기존행 수정으로 덮어쓰지 않는다.

입고는 received_on·kind(INITIAL/EXCHANGE)·confirm 및 lines[{document_item_id,received_quantity,bad_quantity,defect_reason,exchange_dispatch_id}]를 받는다. 반출은 defect_id·quantity·shipped_on, 장비연결은 receipt_item_id·unit_index·선택 asset_id/자산/제조번호다. 일반미납과 교환대기는 서버 집계이며 body로 받지 않는다. 최초/교환량은 문서 잠금 뒤 검증한다.



## 품목 매핑 편의 API 추가 (2026-12-07)

|경로|내용/권한|
|---|---|
|GET /api/v1/purchases/mappings?vendor_id=UUID|직원/관리자. 해당 거래처 REGISTERED 행의 원문명·규격·표준ID·품목snapshot 반환. vendor 미지정은 빈 이력. 초안/취소/제외/중지는 제외. 금액·부서·문서번호를 반환하지 않음|
|POST /api/v1/purchase-items/quick|직원/관리자 생성 전용. command_id, synthetic_data:true, name, specification, 선택 model_name, item_class, 필요한 equipment_type_id, unit. 코드 자동발급. 응답 item/reused. 중복 재시도·동시 동일품목은 재사용|

일반 /purchase-items 등록/수정·일괄등록의 관리자 권한은 유지한다. quick은 기존 품목 수정 기능이 아니다. 부서는 두 API 모두403이다. 실제자료 저장 승인이 없으므로 개발 간편등록은 가상확인과 LOCAL/TEST 대상 검증만 허용한다. 기존 item_id FK와 마이그레이션8개를 유지하며 새 세션/URL 분리는 하지 않는다.



## 2026-12-07 — 알림 팝업 표시 설정

GET/PATCH /api/v1/notifications/preferences에 popup_max_visible(정수1~3, 기본3), popup_auto_close_seconds(정수1~120, 기본10)를 추가했다. 기존 클라이언트가 두 필드를 생략하면 기존 값이 유지된다. expected_version과 기존 알림 권한/Origin/CSRF 검증을 유지한다. 범위 밖은422, 버전 충돌409다. 저장은 기존 사용자 알림설정 version과 JSON 설정을 한 transaction으로 처리한다.

GET /api/v1/notifications/poll의 latest=true는 최신 순 최대50개 후보, new_eligible_count, overflow_unlisted_count와 high 커서를 반환한다. 오래된 초과분을 삭제/읽음/숨김 처리하지 않는다. bootstrap은 기존처럼 events=[]이다. latest 미지정은 이전 오름차순 커서 계약을 유지한다. read/dismiss/claim 및 알림센터 API는 그대로다.



## 2026-12-07: 7-A~7-D 재고 설계 반영
7단계는 분석·설계·격리 SQL 검증까지만 진행했다. 실제 개발 DB는 51개 테이블/001~008을 유지하고, 12개 재고 테이블 초안은 docs/sql에만 존재한다. 6.5 서비스 분리는 아직 설계 상태다. 전환 기준일과 기초재고는 사용자 답변으로 미정이며 과거 입고 자동 반영을 금지한다. 실제 7-E 이후 구현·마이그레이션과 과거자료 전환 승인은 구분한다.

상세: [재고 설계](ONCARE_INVENTORY_DESIGN.md), [DB/ERD 관계](ONCARE_INVENTORY_DB_DESIGN.md), [규칙](ONCARE_INVENTORY_TRANSACTION_RULES.md), [전환/복구](ONCARE_INVENTORY_MIGRATION_PLAN.md), [시험](ONCARE_INVENTORY_TEST_PLAN.md), [완료 보고](ONCARE_PHASE7_REPORT.md).

### 7단계 예정 API — 아직 미구현
공통 /api/v1/inventory 아래 balances, transactions, locations, policies, import-batches, returns, transfers, stocktakes, reconciliation, export를 제안한다. 조회는 GET, 등록·승인·역거래는 POST이며 balances 직접 수정/원장 DELETE는 제공하지 않는다. TECHNICIAN·ADMIN만 기본 접근하고 위치·정책·기초재고 승인·조정·폐기·취소는 ADMIN으로 제한하는 안이다. 별도 재고관리자 역할은 미확정이다. 요청에는 command_id와 expected_version을 포함한다. 부서 계정 403, 버전/중복 내용 충돌 409, 수량·원천 오류 422, 트랜잭션 실패 전체 롤백을 적용할 계획이다. 실제 엔드포인트 계약·인증 회귀는 구현 승인 후 확정한다.


## 2026-12-14 최신 개발 순서·실제 상태
7단계는 설계와 격리 SQL 원형 검증까지만 완료됐고 실제 재고 DB/API/UI는 미구현이다. 7-E 이후 구현계획을 제출했으며 실제 개발·마이그레이션은 사용자 승인 대기다. 8단계는 **업무협의 후 개발 예정(보류)**으로 유지하며 완료·삭제 처리하지 않는다. 9단계는 최신 지시로 중단하고 7단계 전체 구현·검증 후 재개한다. 8단계 완료는 9단계 선행조건에서 제외한다. 수리·설치·토너 지급 자동 차감은 제외하고, 7단계 정상 입고검수→재고 입고 및 수동 출고 설계는 유지한다. 과거 입고 전환일·기초재고는 미정이며 자동 소급 반영하지 않는다. 이 절이 이전의 예정 순서 표현보다 우선한다.

[현재 단계별 현황](ONCARE_DEVELOPMENT_STATUS.md), [7단계 실제 구현현황](ONCARE_PHASE7_STATUS_REVIEW.md), [미완료 기능 구현계획](ONCARE_PHASE7_IMPLEMENTATION_PLAN.md). 운영 DB 변경·배포·push·데이터 삭제는 금지한다.


## 2026-12-14 — 승인된 7단계 실제 적용 완료
2026-12-14 사용자 승인에 따라 7단계 009·API·화면을 실제 구현하고 개발 Neon·격리·브라우저 검증을 완료했다. 운영 도입과 실무 사용자 검수는 별도다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 중단 상태를 유지한다. 실제 DB63테이블/001~009, 기존51테이블3,403행 보존, 과거 입고 자동 반영0. 327개 자동시험 및 실제 Neon15개 검증(독립 연결 경합8종) 통과. 실제 기초재고/전환일은 미정, 신규 입고 연계는 관리자 명시 활성화가 필요하다. [실제 구현 보고](ONCARE_PHASE7_IMPLEMENTATION_REPORT.md), [사용자 검수](ONCARE_PHASE7_USER_GUIDE.md).


## 7단계 실제 재고 API 계약 (2026-12-14)

모든 경로는 /api/v1/inventory 아래다. 모든 요청은 기존 세션·계정 활성/버전·권한을 검증하며 쓰기는 CSRF와 command_id가 필요하다. DEPARTMENT는 모두403이다. TECHNICIAN/ADMIN이 일반 수불·조회 가능하고 위치/정책/활성화/기초재고 승인/실사 승인/폐기/취소는 ADMIN이다.

|메서드·경로|입력/동작|

|---|---|

|GET /references|품목·위치·정책·부서·후보 장비·활성화 상태|

|GET /balances|item_id,location_id,q,shortage=true|

|GET /transactions|item_id,location_id,department_id,from,to; 날짜 양끝 포함|

|GET /period|from,to 필수, item_id/location_id 선택; 기초/입고/출고/기말|

|GET /assets /history /returns /reconciliation|장비 위치·추가 전용 이력·반납·원장/장비 대사|

|POST /locations, PATCH /locations/:id|code,name,active,is_default,notes; 수정 expected_version|

|POST /policies|item_id,location_id(선택),quantity_scale,safety_quantity(NULL=미설정),notes|

|POST /activate|forward_only=true; 활성화 이후 생성된 입고만 연계, 기존/과거 입고 제외|

|POST /manual-receipts /issues /transfers /disposals|item_id,location_id,quantity,occurred_on,reason; 이동 to_location_id, 개별 장비 asset_ids|

|POST /returns|origin_transaction_id,normal_quantity,rejected_quantity,inspection,occurred_on,reason; 정상 location_id; 개별 normal_asset_ids/rejected_asset_ids|

|POST /returns/:id/cancel|occurred_on,reason|

|POST /transactions/:id/reverse|occurred_on,reason; 이동 쌍 취소, 구매입고는 기존 입고 취소 경로 사용|

|POST /import-batches/preview|cutover_on,rows 또는 제공 양식 file_base64,notes; 가상/승인된 기초재고 검토|

|GET /import-batches, /import-batches/:id|목록·원문 목록·calculated_hash|

|POST /import-batches/:id/approve|expected_version,manifest_sha256|

|POST /import-batches/:id/apply|expected_version; 승인 목록 원자 적용|

|POST /stocktakes|stocktake_on,lines[{item_id,location_id,counted_quantity,reason,asset_ids}],notes; 생성 시 장부 버전 캡처|

|GET /stocktakes, POST /stocktakes/:id/approve|조회·관리자 승인(expected_version); 별도 /count 수정 API는 제공하지 않음|

|GET /opening-template, /export|제공 양식·XLSX. export kind=balances/ledger/period 및 동일 조회조건|

품목 관리의 inventory_enabled를 명시적으로 설정한다. 기존 /purchases/references는 inventory_locations를 추가 제공하고, 입고 등록의 inventory_location_code로 창고를 선택한다. 명세 상세 inventory_transactions로 반영 이력을 제공한다. 기존 /purchases/installation-waiting은 재고 보관위치를 추가하고 취소/출고 장비를 설치 대기에서 제외한다.

오류는 권한403, 버전/중복409, 입력/수량/정합성422, DB 접속 실패503으로 처리한다. 같은 command_id·같은 본문은 기존 응답을 반환하고 다른 본문은409다. 수량·금액은 문자열로 전달하며 원장 수정/삭제·현재고 직접 수정 API는 없다.


## 2026-12-14 — 9-A~9-D 개정 분석·설계
7단계 실제009/API/UI 완료와63개 테이블을 확인했다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 분석·설계·격리 검증 완료 및9-E~9-L 승인 대기다. 업무·재고·토너 원천을 분리하고 자료 없음/미연계를0으로 표시하지 않는다. 실제 개발 DB/제품 소스 변경·010생성·배포·push는 하지 않았다. [9단계 보고](ONCARE_PHASE9_REPORT.md), [지표 규칙](ONCARE_STATISTICS_RULES.md), [보고서 DB 초안](ONCARE_REPORT_DB_DESIGN.md).


### 9단계 API 예정 계약 (제품 미구현)

|예정 경로|범위|
|---|---|
|GET /api/v1/analytics/dashboard, /mine|종합/개인 카드·추이·확인사항|
|GET /api/v1/analytics/work|기간·유형·담당·부서·상태·신청경로, 지표별 허용 필터|
|GET /api/v1/analytics/equipment, /external|장애/반복/실제 장비 효과·외주|
|GET /api/v1/analytics/purchase, /receipts|명세서 금액/단가·정상/불량/미납·교환|
|GET /api/v1/analytics/inventory, /toner|원장·현재고·표준TONER 수동 수불·자료상태|
|GET /api/v1/analytics/details, /export|같은 지표/정의/시점/필터의 원본ID·페이지네이션·typed Excel|
|POST /api/v1/reports/preview|집계·수기 구성을 검토, 제품 원본에 쓰기 없음|
|POST /api/v1/reports|본인 DRAFT 생성, command_id·동일 기간/범위 중복 검증|
|PATCH /api/v1/reports/:id/versions/:version|DRAFT 수기/선택 내용·명시 재집계, expected_version|
|POST /api/v1/reports/:id/versions/:version/ready, /confirm|검토완료/관리자확정, expected_version·내용해시|
|POST /api/v1/reports/:id/corrections|이전확정ID·정정사유·같은 보고기간/범위의 새 DRAFT|
|GET /api/v1/reports/:id/versions, /:version/export|권한 확인된 저장본·당시 스냅샷 출력|

위 경로는 설계안이다. 기존 list/summary/export를 재사용할 수 있는 경우 중복 API를 줄인다. 필터는 서버 allowlist/UUID·날짜·조회범위 검증을 거친다. 기준시점/관측시점과 데이터 범위는 서버가 검증하며 사용자 입력으로 권한 범위를 넓히지 않는다.

공통 응답: metric_id, definition_version, applied_filters, as_of, known_at, dataset_scope, value/unit, availability, source/excluded/missing_rows, numerator/denominator, drilldown 조건. 내 업무는 actor ID를 강제하고 부서 계정은모두403이다. 상세 토큰을 쓰더라도 다시 세션·역할·원본 접근을 확인한다.

본인초안/관리자확정/타인 초안·직원비교·금액·다운로드 범위는승인 시 확정한다. 정상수치는 수기 입력으로 덮어쓰지 않고 수기 이슈/요약을 분리한다. 확정 후에는 live 원본 재집계로 출력하지 않는다. 초기 분석용 SQL의 전체 품질 경고를 개별 지표 커버리지로 좁히는 검증과 실서비스 페이징은본 구현에 남아 있다.


## 2026-12-14 EMR 인증·외부 조회 정책 추가

EMR 세션 교환 API는 신설 제안 단계. 기존 현장 쓰기 API는 EMR_VERIFIED만 허용하고 일반 부서 세션은403으로 제한하는 변경 예정이다. 상세 기준은 [EMR 인증 설계 및 영향도](ONCARE_EMR_AUTH_DESIGN.md)를 참조한다. 기존 일반 부서 신청 허용에 관한 설명은 향후 승인된 정책 적용 시 이 설계로 대체되며, 현재 제품은 아직 변경 전이다.


## 2026-12-15 EMR 실제 구현 반영

기존 /api/v1 유지. EMR 발급/교환/허용부서/선택과 관리자 EMR 현황·잠금해제 API 추가,현장 쓰기는 EMR 전용,접수 전 수정 추가. 상세는 ONCARE_EMR_AUTH_API.md. 실제 병원 어댑터는 미설정으로 차단 상태다.

상세: [구현·완료 보고](ONCARE_EMR_AUTH_IMPLEMENTATION.md), [API](ONCARE_EMR_AUTH_API.md), [DB](ONCARE_EMR_AUTH_DB.md), [시험](ONCARE_EMR_AUTH_TEST_REPORT.md).


## Executive Insight 로컬 구현
GET /api/v1/executive/overview, ADMIN·MANAGER_VIEWER 조회 허용. period=today|week|previous-week|month|previous-month|year|custom, custom은 from/to 필수(YYYY-MM-DD, 최대5년). 응답 data: period, kpi, dataAvailability, attention, overdue, trend, equipment, departments, repairCount, staff, historical, assets, purchase, inspection, inventory, deferred. KST 기간·현재 기준지표·원본별 집계 범위를 분리한다. 익명401, 다른 역할403, 변경메서드403. 과거 9단계 분석 API 제안과 별도로 실제 구현된 경로다.

[구현·필터·검증 상세](ONCARE_EXECUTIVE_INSIGHT_EX03_EX10_REPORT.md). 기존 쓰기 API, HELP/Delphi 규격은 유지. DB·환경변수 변경 없음.

## HELP·MANAGER 실무 화면 후속 변경

수리팀 TECHNICIAN은 기존 GET/POST /api/v1/admin/departments로 부서 목록·신규 등록을 사용할 수 있다. 부서코드 미입력 시 LOCAL_ 접두사 고유 코드를 발급하고 STAFF_REGISTERED 출처 및 등록자·감사를 기록한다. PATCH 기존 부서, 외부 조회 계정 설정, 사용자·다른 시스템 기준정보는 기존 ADMIN 전용이다. HELP의 비로그인 부서 직접 등록 API는 추가하지 않았다.

POST /api/v1/help/repairs의 equipment_ip는 필수 IPv4/IPv6. 부트스트랩 장비 선택에서 NETWORK·BARCODE_READER를 제외하고 기존 코드·이력은 유지한다. 복합기대형은 MFP_LARGE 기준코드로 연결한다. [구현·검증](ONCARE_HELP_MANAGER_COMPACT_UI_REPORT.md).

## 업무보고 월간 조회

GET /api/v1/reports/weekly-work?month=YYYY-MM. 기존 인증·권한 유지, week/date와 동시 지정422. 월1일~말일 KST, 일요일 포함, 월~일 요일별 합산. period.mode=month, period.month,7개요일 days. 같은 응답으로 월간 Excel 생성. 주간 호출·월~토 양식은 유지한다. [구현·검증](ONCARE_MONTHLY_REPORT_LOOKUP.md).
