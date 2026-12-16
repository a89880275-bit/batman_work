# 9-A~9-D 시험 결과 및 본 구현 검증계획

## 이번에 수행한 검증

|영역|결과|

|---|---|

|현재 Neon 스키마·체크섬|63테이블·001~009, DB 이름/LOCAL 일치|

|Neon 집계 SELECT/EXPLAIN|11종 성공, READ ONLY·동일 스냅샷 원문 해시 불변|

|메모리 TEST 원형|31개 통과, 실패0; 보고서3개 테이블은 이 메모리 DB에서만63→66|

|기존 제품 회귀|7단계 완료 시327건 통과 기록 유지. 이번 분석 단계에서 전체 제품 회귀를 재실행한 것으로 세지 않음|

|PDF 출력 시안|5페이지(일/주/월/연 A4세로4+가로 상세표1), 한글/하단 내용/페이지번호 시각 검수|

|본 구현 API/UI/확정/Excel|미구현, 미검증. 시안·SQL 원형을 실제 서비스 시험으로 세지 않음|

격리 검증 항목:
- 1. empty source is distinguishable; undefined completion rate is NULL
- 2. reopened work stays one original ID and two completion cycles
- 3. carried completion is included without dividing it by new work
- 4. cancelled new work is separate from valid cohort denominator
- 5. assignment transfer membership reconciles opening delta closing
- 6. historical pending uses history rather than current completed row
- 7. Asia Seoul midnight is inclusive start exclusive end
- 8. late entry knowledge time differs from effective completion period
- 9. summary and exact ID detail predicates are identical
- 10. history missing is reported as quality gap rather than guessed status
- 11. location balances and entity external flows exclude movement and its reversal
- 12. current balances reconcile with full ledger across all locations
- 13. unconfigured safety threshold is NULL; observed zero is not missing history
- 14. unknown ledger source period is not fabricated by work entries
- 15. all eleven design queries compile on the actual 001~009 schema
- 16. purchase amounts preserve duplicate detail rows without receipt fanout
- 17. ordinary undelivered and defect exchange waiting are distinct
- 18. re-defect and second exchange affect logistics not purchase amount or ordered quantity
- 19. cancelled receipt is excluded while original purchase money stays unchanged
- 20. repeat faults require explicit same asset UUID and threshold query
- 21. WEB lifecycle history does not become multiple original work IDs
- 22. version gaps produce explicit quality warning
- 23. comparison distinguishes zero baseline and missing comparison data
- 24. calendar presets retain Monday weeks month year and leap-day boundaries
- 25. unobserved stock zero is separate from observed zero after movements
- 26. report DDL rejects execution without isolated review flag
- 27. duplicate report period and scope is blocked
- 28. draft cannot skip ready review or use technician confirmation
- 29. confirmed snapshot stays immutable after source workload changes
- 30. correction requires previous confirmed version and reason
- 31. report header identity and confirmed pointer are protected

## 성능 측정과 목표 미달

현재 개발 데이터에서 Neon4영역 결합 집계의 READ ONLY 트랜잭션 전체 759~946ms, 반복 측정 759~789ms다. BEGIN/SET/SELECT/COMMIT 포함이며 UI3초 목표의 완전 검증이 아니다. 진짜 콜드 재개를 강제로 만들지 않았다. 첫 연결 실패1회는 재시도 성공했고 원인은 확정하지 않았다.

격리 PGlite 합성 업무5,000·이력10,000건의 집계 수치 검증은 통과했다. 초기 품질 상관조회는 41061~41680ms, 사전 그룹 집계 후 11231~12582ms로 개선했으나 여전히3초 목표를 넘는다. 이 수치를 실제 Neon 대용량 속도라고 주장하지 않는다. 현재 Neon의 작은 데이터 결과만으로 대량 성능 완료를 표시하지 않는다.

후속 개선: 기간 전 마지막 상태+기간/관측범위 이력만 읽는 방식, 공통 조건/상태 중복 계산 축소, 실행계획·기존 이력 인덱스 검토, 필터 선적용과 키셋 페이지네이션, 묶음 요청·제한된 상세 목록. 실제 환경 부하 재측정 후 필요한 경우에만 인덱스/View/캐시를 별도 승인·적용한다. 원본 통계 복제 테이블은 만들지 않는다.

## 9-E 이후 필수 시험 추적

- 업무: 날짜 경계/이월/취소/재개/담당·부서변경/사후입력/버전누락·분모0/평균·중앙값·상세 ID 대조.

- 장비: UUID없음 제외/반복30·90일/업무1건과교체신규1대/회수·검사·외주·대체/보유율 제한.

- 구매·입고: 반복 원본행/취소/단위·금액/부분·추가·불량·반출·재교환/구매금액 중복0/현재·과거 구분.

- 재고: 원장=현재고=자산/기간기초기말/이동 및 이동취소 전사 제외/반납·폐토너/안전재고NULL/미관측0/토너업무 미연계.

- 보고서: 4유형 구성·선택요약·상태전이·버전정정·원본변경후 확정재출력 불변·동시확정/중복·원자성.

- 출력: 숫자형Excel·15자리초과 검토·문자형01코드·수식주입·한글PDF·A4/흑백/다페이지·권한.

- 공통: 부서403/개인범위 우회/금액권한/IDOR·CSRF/기존0~7 전회귀/실제NeonAPI/실제브라우저/백업복구/실제 대량성능.

- 8단계: 업무/설치/토너등록 자동 차감0, 연결 없는 자료 임의 매핑0.
