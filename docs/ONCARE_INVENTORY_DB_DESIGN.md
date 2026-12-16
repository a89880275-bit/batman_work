> 2026-12-14 최신 상태: 2026-12-14 사용자 승인에 따라 7단계 009·API·화면을 실제 구현하고 개발 Neon·격리·브라우저 검증을 완료했다. 운영 도입과 실무 사용자 검수는 별도다. 8단계는 업무협의 후 개발 예정(보류), 9단계는 중단 상태를 유지한다. [실제 구현 보고](ONCARE_PHASE7_IMPLEMENTATION_REPORT.md). 이전 7-A~7-D/재점검 내용은 당시 이력이다.

# 재고 DB 설계 — 개발 009 적용
실제 개발 DB는 63개 테이블·마이그레이션 001~009이다. 제품 SQL은 [009_inventory.sql](../apps/oncare-v2/migrations/009_inventory.sql)이며 사용자 승인 후 LOCAL에 적용했다. docs/sql의 DRAFT는 당시 TEST 격리 검토용 이력으로 보존한다.

|신규 테이블|역할|
|---|---|
|inventory_locations|창고·보관 위치, 활성 기본 위치 하나|
|inventory_policies|품목별 소수 자릿수·위치별 안전재고|
|inventory_import_batches|기초재고·과거입고 전환 목록과 해시·승인|
|inventory_stocktakes|실사 기준과 승인 상태|
|inventory_stocktake_items|시점 수량·버전·실측 수량|
|inventory_returns|원출고 연결 정상/불량 반납 검수|
|inventory_transactions|불변 입출고 원장과 취소 역거래|
|inventory_balances|품목×위치 파생 현재고와 버전|
|inventory_transaction_assets|거래와 기존 개별 장비 UUID 연결|
|inventory_asset_positions|장비의 현재 재고 보관 상태|
|inventory_return_assets|반납 장비별 정상·불량 판정|
|inventory_history|추가 전용 감사 이력|

개발 DB와 격리 복구에서 모두 51→63개를 확인했다. 기존 phase6_validate_quantities 함수의 연결 장비 취소 조건을 제한적으로 확장한다. 원본 입고 취소와 유효한 재고 역거래·OUTSIDE 장비 증거가 같은 트랜잭션에 있어야 한다. 기존 입고/장비 테이블에도 정합성 트리거가 추가되므로 단순 신규 테이블 추가만으로 영향 범위를 설명하지 않는다.

FK는 기존 품목·거래처·부서·직원·업무·입고·장비를 재사용한다. 기존 숫자 업무코드는 변경하지 않는다. 원장에는 원입고 상세키, 요청 멱등키, 원거래·반납·실사·전환 배치를 연결한다. 잔액은 비음수, 입출 수량은 한 방향 양수, 입고 원천·역거래·요청키는 유일해야 한다.

장비 보관 상태 IN_STOCK/ISSUED/QUARANTINED/DISPOSED/OUTSIDE/IN_TRANSIT는 기존 장비 운용 상태를 대체하지 않는다. 기존 장비가 설치·대여 중이면 창고 입고로 임의 변환하지 않는다. 두 상태의 전이는 실제 API·장비 회귀시험으로 검증했다.
