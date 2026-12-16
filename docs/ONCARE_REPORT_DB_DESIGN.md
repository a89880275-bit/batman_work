# 보고서 DB 상세설계 초안 (개발 DB 미적용)
현재63개 테이블을 유지한다. 검토 SQL은 docs/sql/phase9/review_v2/report_schema_draft.sql이며 실제 migrations/010이 아니다. TEST 및 명시 검토 GUC가 있어야 메모리 격리에서 실행된다.

|신규 제안|주요 컬럼 / 관계|
|---|---|
|management_reports|유형·기간·scope_hash 유일, 작성자, current_version_id, confirmed_version_id|
|management_report_versions|report_id·version_no 유일, 상태, previous_version_id·정정사유, content_json, 지표/템플릿 버전, as_of/known_at, 작성·확정자/시각, 낙관적 version|
|management_report_events|추가 전용 상태/정정 이력, report/version FK, actor·사유·시각|

원본 repair/equipment/purchase/inventory ID는 snapshot의 최소 provenance로 보관한다. 별도 통계 원본 테이블은 만들지 않는다. content_json은 보고서에 필요한 집계/선택 요약만이며 환자·연락처·비선택 업무 전문은 제외한다. 보고서 해시는 canonical JSONB와 정의/템플릿/필터 메타를 포함해 계산한다.

유형·기간·범위는 헤더 생성 후 불변이다. 확정 버전은 변경/삭제 금지, 정정은 이전 CONFIRMED 참조와 사유를 요구한다. 다른 보고서의 버전을 포인터로 지정할 수 없도록 복합 FK를 둔다. confirmed_version 포인터는 CONFIRMED만 허용한다.

대시보드 개인 설정은 기존 system_settings의 사용자별 JSON 패턴을 재사용하는 안이며 서버가 본인 키와 허용 카드/필터만 관리한다. 관리자 공통 설정 목록에 무분별하게 노출하지 않는다. 새 설정 테이블·캐시·통계 복제·8단계 구조는 제안하지 않는다.

SQL 초안의 불변/상태/중복/정정 가드는 격리 검증했다. 실제 API 인가·원자적 헤더/버전 생성·동시 확정·보존기간/잠금·원본 정정 대응·배포 글꼴/출력은 본 구현 검증이 필요하다. 실제 개발 DB 마이그레이션은 사용자 승인과 직전 백업/격리 복구 후 별도로 진행한다.
