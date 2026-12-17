# OnCare MANAGER UI 진행현황

브랜치 `feature/clinical-pro-workspace`는 HELP 운영 반영 커밋 `d5fe326`에서 시작했다. 기존 작업 트리의 배포 및 백업 파일은 작업 대상에서 제외했다.

| 단계 | 상태 |
| --- | --- |
| UI-M1 | 기존 화면, 조회와 인증 흐름, 사용자 설정 분석. 변경 전 Edge 시험 11건 통과 및 화면 캡처 |
| UI-M2 | 전체 업무일지 대표 셸에 Clinical Pro 디자인 적용 |
| UI-M3 | KPI, 검색, 그리드, 세 고정 열, 정렬 표시 및 압축 행 검증 |
| UI-M4 | 관리자 승인 후 기존 API 기반 업무 상세 패널 개편 및 로컬 검증 |
| UI-M5 | 관리자 승인 후 업무등록·수정·처리 팝업 디자인 적용 |
| UI-M6 | 기존 MANAGER 메뉴에 공통 디자인 적용 |
| UI-M7 | Edge 실제 브라우저 확대, 키보드 및 대비 검증과 수정 |
| UI-M8 | 전체 38개 로컬 시험 파일 실행 및 유일한 실패 대상 재검증 완료 |

변경 파일

- `apps/oncare-v2/public/app.js`
- `apps/oncare-v2/public/clinical-ui.js`
- `apps/oncare-v2/public/clinical.css`
- `apps/oncare-v2/public/repairs.js`
- `apps/oncare-v2/public/worklog-detail.js`
- `apps/oncare-v2/public/equipment.js`
- `apps/oncare-v2/tests/clinical-workspace.test.mjs`
- `apps/oncare-v2/public/emr.js`
- `apps/oncare-v2/public/inventory.js`
- `apps/oncare-v2/public/notifications.js`
- `apps/oncare-v2/public/purchases.js`
- `apps/oncare-v2/tests/clinical-accessibility.test.mjs`
- `apps/oncare-v2/tests/emr-help-cp949-browser.test.mjs`
- MANAGER UI 설계, 진행현황, 시험 문서 3개

아티팩트는 앱의 `.local/clinical-pro/`에 있다. 기존 운영 DB, 접속 설정, 배포 이력과 API는 검토 중에도 변경하지 않았다.

UI-M1~M8 로컬 검증을 마쳤다. 운영 게시에는 관리자 승인과 후보 배포의 스모크 검증이 필요하다. 이전 배포로 복구할 때는 Netlify에서 적용 직전 검증된 운영 배포를 다시 게시하고 HELP와 MANAGER 로그인 경로를 확인한다.


검증 결과는 격리 회귀시험 187건 통과, 최종 대표 화면 재시험 14건 통과다. 관리자 확인 자료는 1920px 및 1366px 전후 화면, 사이드바 펼침·접힘, 일반·압축 행 비교로 구성했다.

UI-M4 검증은 회귀시험 188건, 최종 대표 화면 시험 15건을 통과했다. 대형 화면 패널과 좁은 화면 오버레이를 캡처했다.

UI-M5 최종 회귀시험 191건 통과. 운영 배포 없이 PC 및 모바일 검수 캡처를 확보했다.

UI-M6 브라우저 50건과 API·SQL 87건 통과. 관리자 전체 메뉴와 대표 6개 PC·모바일 화면을 확인했다. 서버·DB 변경 및 운영 배포는 진행하지 않았다.

MANAGER, HELP, 알림, 장비, 입고 및 재고의 브라우저 회귀시험 57건이 통과했다. 이후 초소형 뷰포트 헤더 간격을 조정하고 실제 확대·접근성 시험 6건을 다시 통과했다. 운영 배포는 하지 않았다.

UI-M8은 38개 파일에서 450건이 처음 통과했고, 환경 문제로 실패한 단일 Delphi 브라우저 파일을 진단·수정해 재시험 5건을 통과했다. 합산 최종 통과 455건, 남은 실패 0건이다. 운영 배포와 GitHub Push는 진행하지 않았다.
