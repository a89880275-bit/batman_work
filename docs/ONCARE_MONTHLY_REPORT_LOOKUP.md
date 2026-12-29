# 주간 업무보고의 월간 조회 추가

## 사용방법

MANAGER → 주간 업무보고 → 조회 단위를 월간으로 변경 → 조회 월 선택. 전월·다음월·이번 달·지난달 이동과 조회 버튼을 제공한다. 월간 선택 시 제목, KPI, 조회기간, 엑셀 파일·시트명과 인쇄·PDF가 월간 기준으로 바뀐다.

## 집계 기준

- 주간은 기존 월~토 기준·기본 최근 종료 주간과 기존 양식을 유지한다.
- 월간은 선택 월 1일 00시 이상~다음 달 1일 00시 미만(Asia/Seoul), 일요일 포함. 같은 요일을 월~일 7개 열에 합산한다.
- 기존 승인 업무구분 13개를 사용하고 취소는 제외한다. 미분류와 비활성 장비분류의 실적은 기존대로 보존한다.
- 완료·미완료는 선택기간 발생 업무의 현재 상태, 처리율은 완료÷발생(소수1자리). 발생 0건은 처리율 '-'다.
- 화면 KPI·집계표·그래프·Excel은 동일 조회 응답으로 생성하고 A4 가로 인쇄는 기존 브라우저 인쇄를 사용한다.

## API·DB

기존 GET /api/v1/reports/weekly-work에 month=YYYY-MM 조회조건을 추가했다. week·date와 함께 보내면422로 거절한다. 응답 period.mode='month', period.month와 7개 요일 집계를 반환한다. 기존 주간 응답·인증·권한을 유지했다. 새 테이블·컬럼·마이그레이션·환경변수 변경은 없다. 실제 개발·운영 DB 변경, GitHub Push, 운영 배포는 하지 않았다.

## 검증

주간·월간 API/SQL, 월간 Edge 브라우저, 기존 주간 Excel·A4와 Executive 집계 회귀 **42건 통과 / 실패0 / 제외0**. 전체 프로젝트 시험을 이번 추가 뒤에 재실행했다고 보고하지 않는다. Netlify용 로컬 산출물 빌드 성공(386파일), 관련 제품 4파일이 최종 소스와 일치한다.

윤년 2월·평년 2월·12월/1월 경계, 일요일 포함, 취소·비승인 코드 제외, 빈 달, 잘못된 월·혼합조건·권한 차단을 확인했다. 가상 2026년12월은 발생18=완료7+미완료11, 처리율38.9%, 월~일 합계3+3+2+3+2+3+2=18이다. 같은 자료의 기존 주간은15=7+8,46.7%로 유지된다. Excel 숫자 셀·월간 제목·11열 병합과 A4 가로1페이지,390px 가로 넘침 없음도 확인했다.

## 변경 파일

public/weekly-report.js, public/clinical.css, src/weekly-report.mjs, src/weekly-report-export.mjs. 신규 시험: tests/monthly-report.test.mjs, tests/monthly-report-browser.test.mjs. 다른 미완료 작업은 유지했다.

## 검토 자료

[PC 화면](monthly-report/monthly-desktop.png) · [모바일 화면](monthly-report/monthly-mobile.png) · [Excel](monthly-report/OnCare_월간업무보고_20261201_20261231.xlsx) · [A4 PDF](monthly-report/monthly-a4.pdf)

모두 격리 DB의 가상 데이터다. 실행 로그는 .local/monthly-report/final-tests.log에 보관한다.

## 배포 승인 후 최종 통합검증

부서 관리·HELP·MANAGER UI·월간 조회를 합친 전체 회귀시험 **537건 통과 / 실패0 / 제외0**. 기존 업무·알림·Delphi·구매·재고·임원 대시보드·주간보고와 새 월간 조회를 포함한다. 운영 반영 결과는 배포 완료 보고서로 별도 기록한다.
