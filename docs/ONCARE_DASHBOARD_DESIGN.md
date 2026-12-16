# 통합 대시보드 상세설계
현재 제품 구현 아님. 서버 SQL은 업무/장비/구매/입고/재고/토너 모듈로 분리하고 결과만 화면으로 보낸다. 8단계 자동 차감·연결은 만들지 않는다.

## 종합현황
우선 카드8개: 기간 유효 신규, 기간 완료 ID/회차, 현재 미접수·미완료, 신규 등록군 완료율, 접수~완료 경과(표본), 설치·교체 대수, 명세서 구매금액, 현재 안전재고 부족 품목. 기간 지표와 현재 지표에 텍스트 배지를 붙인다. 설치대기·일반미납·교환대기·외주·미지정은 상세 확인 목록이다.

최근6개월 추이는 등록/완료 일자 기준을 명시한다. 유형/담당/부서/장비는 원형/막대/선 중 적절한 방식과 표 대체를 제공한다. 비활성 마스터도 과거 ID에 연결해 누락시키지 않는다. 담당자 실적을 평가점수로 환산하지 않는다.

## 나의 업무
배정일은 현재 assigned_user_id가 아니라 이전/이후 담당 변경 이력으로 산출한다. 오늘 신규의 담당 기준, 현재 미완료, 오늘/금주 완료담당 실적을 분리한다. 최근 알림은 기존 notification_recipients/센터를 읽고 이벤트를 새로 만들지 않는다.

## API 예정 계약
/api/v1/analytics/dashboard, /mine, /work, /equipment, /external, /purchase, /receipts, /inventory, /toner, /details, /export를 제안한다. 실제 경로 확정은 본 구현에서 기존 API와 중복 여부를 다시 확인한다.

응답은 dataset_scope, generated_at, as_of, known_at, definitions_version, applied_filters, metrics[{id,value,unit,availability,coverage,numerator,denominator,detail_token}], chart/table이다. detail_token은 서버 서명된 조건/지표 정의를 담고 권한을 다시 검사한다. 토큰이 보안 권한을 대신하지 않는다. 직접 필터 상세 API도 같은 조건 생성기를 사용한다.

TECHNICIAN의 기존 일반 업무·구매 조회권한은 유지하는 안이다. 관리자 전용 직원 비교/종합 민감 보고 범위는 승인 전 확정한다. 내 업무는 서버가 로그인 담당자를 강제한다. 부서 계정은 모두403.

## 성능
초기에는 결합 SQL/한 요청 묶음으로 주요 카드4개 영역을 집계한다. 별도 실시간 캐시/Materialized View는 만들지 않는다. 실제 병목 측정 후 범위 조건·사전 이력 품질 집계·인덱스 사용을 개선한다. 원본을 통계용 테이블로 복제하지 않는다. 세부 성능과 제한은 [시험계획](ONCARE_PHASE9_TEST_PLAN.md)에 기록한다.

세부 화면은 [UI 설계](ONCARE_DASHBOARD_UI_DESIGN.md), [집계 규칙](ONCARE_STATISTICS_RULES.md)을 따른다.
