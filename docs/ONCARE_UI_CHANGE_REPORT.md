# UI-0~UI-2 변경 보고

2026-12-16 / Clinical Workspace 대표화면.

## 실제 제품 변경

| 파일 (apps/oncare-v2/public) | 변경 |
|---|---|
| clinical.css (신규) | 토큰·셸·상태·공통 표/모달·대표화면·반응형 |
| clinical-ui.js (신규) | 라인 아이콘·그룹 메뉴·공통 헤더·날짜·열/행 설정 |
| worklog-detail.js (신규) | 읽기 전용 상세 패널·요청 취소·최신 선택 보호 |
| index.html | 기존 CSS 다음 clinical.css 로드 |
| app.js | 직원용 셸 교체·역할별 기존 메뉴 그룹화·사용자 메뉴·외부 클릭 팝오버 닫기 |
| repairs.js | 기존 목록 표시/검색 배치·KPI 표시·그리드/행 선택. 기존 등록·처리 폼 유지 |
| notifications.js | 연결상태/벨/메뉴 표시·숫자 표시 대상·표시용 설정 진입 함수. 스케줄러/소리/읽음/재알림 규칙 유지 |

추가 개발 도구: tests/clinical-fixture.mjs, clinical-navigation.mjs, clinical-workspace.test.mjs, scripts/clinical-workspace-preview.mjs, clinical-workspace-benchmark.mjs. 기존 UI 시험의 메뉴 진입만 새 사용 순서에 맞춰 갱신했다. 업무 시나리오/서버 기대값을 완화하지 않는다.

기존 미커밋 HELP/EMR/배포 관련 변경은 이 표와 별개이며 보존했다.

## 보존 사항

서버 src, 모든 DB 마이그레이션, 인증/권한/업무 처리, API 경로/입출력, Netlify 설정/Functions, Delphi는 UI 시작 해시와 비교한다. 해당 검증 결과는 시험보고서에 기록한다. 기존 운영 DB에 접속하거나 스키마를 조회/변경하지 않는다. 실제 운영 자료 보존을 새로 DB 쿼리로 대조했다고 주장하지 않는다.

기존 업무번호 버튼은 상세 모달, 행 일반 셀/Enter는 새 패널로 동작한다. 기존 모달의 완료 필수입력·확인·취소·버전·담당자 권한을 우회하지 않는다. Excel 컬럼 및 집계 기준은 변경하지 않는다. 목록의 서버 정렬/페이지네이션을 유지한다.

## 변경 전후 증거

- [변경 전 1920](../apps/oncare-v2/.local/clinical-workspace/before-1920.png)
- [변경 후 1920](../apps/oncare-v2/.local/clinical-workspace/after-1920.png)
- [변경 전 1366](../apps/oncare-v2/.local/clinical-workspace/before-1366.png)
- [변경 후 1366](../apps/oncare-v2/.local/clinical-workspace/after-1366.png)
- [1024 좁은 화면](../apps/oncare-v2/.local/clinical-workspace/after-1024.png)
- [접힌 사이드바](../apps/oncare-v2/.local/clinical-workspace/sidebar-collapsed.png)
- [1920 상세 패널](../apps/oncare-v2/.local/clinical-workspace/detail-1920.png)
- [1366 오버레이 패널](../apps/oncare-v2/.local/clinical-workspace/detail-1366.png)

증거는 로컬 가상 fixture이며 배포 산출물에 넣지 않는다. 모든 화면의 전면 개선 완료를 의미하지 않는다.

## 기존 디자인 복원

Git 전체 reset/checkout은 이전 미커밋 작업을 잃을 수 있어 사용하지 않는다. UI 시작 원문을 보관한 `.local/clinical-workspace/baseline/public`에서 app.js, repairs.js, notifications.js, index.html **4개만** public으로 복원하면 새 CSS/모듈의 진입이 제거된다. 기존 style.css는 변경하지 않았다. 신규 파일은 사용되지 않으므로 즉시 삭제할 필요가 없다. 복원 전 현재 파일도 별도로 백업하고 이후 수정사항과 비교한다. UI 브라우저 설정은 `oncare-ui-clinical-v1` 키만 삭제하며 인증/다른 저장값을 초기화하지 않는다.

## 남은 범위

UI-3~UI-8, 실제 병원 연계 및 실제 브라우저 네이티브 확대율의 사용자 최종 검수는 별도이다. 사용자 대표화면 승인 전 다음 단계로 진행하지 않는다. DB·Push·배포는 수행하지 않는다.
