# OnCare 주간 업무보고 B안 — WR-B2~B5

## 적용 범위

MANAGER에서 통계 및 보고서 → 주간 업무보고를 연다. 관리자와 수리팀 직원이 조회할 수 있다. 기본 기간은 서울 시간 기준 마지막으로 종료된 월요일~토요일이다. 전주, 차주, 이번 주, 지난 주 및 기준일로 기간을 바꿀 수 있다.

- `GET /api/v1/reports/weekly-work`는 기본 기간을 반환한다. `week=current`, `week=previous` 또는 `date=YYYY-MM-DD`를 선택적으로 지정한다.
- 승인된 13개 업무코드, 기존 업무 발생일과 현재 상태, 장비분류를 사용한다. 취소, 일요일 발생, 범위 외 업무는 제외한다. 미분류와 과거에 사용한 비활성 장비분류는 해당 업무가 있는 경우 포함한다.
- API 응답에는 기간, 집계, 서버 조회시각, 같은 집계로 만든 XLSX를 포함한다. 엑셀의 출력일시는 파일을 만든 시각이다. 화면, 차트, 다운로드, 인쇄는 응답 한 건의 집계를 공유한다. 다른 주를 조회하거나 같은 주를 다시 조회하면 그 시점의 현재 상태를 사용한다.
- 엑셀 통계 셀은 숫자 형식이다. PDF 저장은 브라우저 인쇄의 PDF 대상 선택을 사용한다. 인쇄는 A4 가로이며 긴 표에서 다음 페이지에 열 헤더를 반복한다.
- 보고서 저장 테이블, 승인 이력, 이월과 같은 C안 기능은 구현하지 않았다. 운영 DB, GitHub, Netlify는 이 작업에서 변경하지 않았다.

## 수정 파일

- 서버 `src/weekly-report.mjs`, `src/weekly-report-export.mjs`, `src/application.mjs`, `src/repairs.mjs`
- 화면 `public/weekly-report.js`, `public/app.js`, `public/clinical.css`, `public/download.js`
- 시험 `tests/weekly-report.test.mjs`, `tests/weekly-report-browser.test.mjs`, `tests/weekly-report-fixture.mjs`, `tests/weekly-report-test-helpers.mjs`

## 로컬 검증 결과

격리 PostgreSQL 호환 DB와 Edge에서 주간보고 및 MANAGER 접근성·수리 업무·권한·알림·HELP/Delphi 회귀 **188건 통과**. 별도 최종 출력 시험은 일반 분류 14행의 A4 가로 1페이지와 확장 분류 56행의 A4 가로 3페이지를 생성했다.

가상 샘플 주간은 2026-12-14~2026-12-19이며, 발생 15건, 완료 7건, 미완료 8건, 처리율 46.7%다. 일별 합계는 3, 3, 2, 2, 2, 3건이다. 집계표, KPI, 그래프, 엑셀과 PDF 미리보기에서 일치함을 확인했다. 월말·연말, 빈 주간, 월요일 시작과 일요일 제외, 토요일 마지막 초, 이후 완료, 중지 분류와 미분류, 취소 및 권한 차단을 검증했다.

검수 파일은 앱 아래 `.local/weekly-report/`에 있다. 넓은 회귀시험 기록은 `.local/clinical-pro/weekly-report-final.log`에 있다.
