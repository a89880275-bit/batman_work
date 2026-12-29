# HELP · MANAGER 실무 화면 개선

## 반영한 사용자 최종 지시

부서는 HELP에서 직접 입력·등록하지 않는다. 수리팀 직원이 MANAGER의 부서 관리에서 누락된 부서를 등록한다. 최초 제안했던 비로그인 직접 등록 API와 UI는 최종 소스에 없다.

| 요청 | 반영 |
|---|---|
| 부서 누락 | 수리팀 TECHNICIAN에 부서 관리 메뉴와 신규 등록 허용. ADMIN의 기존 부서 관리는 유지 |
| IP 필수 | HELP 장비 IP를 항상 보이는 필수 입력으로 이동. 서버도 누락·잘못된 IPv4/IPv6를 거절 |
| 장비 버튼 | HELP에서 NETWORK·BARCODE_READER 제외. 기존 MFP 복합기는 유지하고 MFP_LARGE 복합기대형 추가 |
| 업무 메뉴 | 왼쪽 업무 메뉴는 전체 업무일지만 표시. 미완료·완료·신규 신청 등은 KPI와 기존 상세 조건·호환 경로 유지 |
| 상위 메뉴 | 모든 MANAGER 메뉴를 그룹 접기 없이 단일 목록으로 표시. 역할별 표시·접근 권한 유지 |
| 업무 목록 | KPI 카드 축소, PC 1280px 이상 기본 조회조건 한 줄. 작은 화면은 재배치, 추가 조건은 펼치기 유지 |
| 페이지·건수 | 페이지당 선택 제거, 100건 단위 고정·이전/다음 유지. 총 조회건수는 새로고침 바로 왼쪽으로 이동 |

## 부서 관리 사용방법

수리팀 개인 계정 → 왼쪽 부서 관리 → 신규 등록 → 명칭 입력 → 저장. 부서코드를 알고 있으면 입력하고 모르면 자동 발급된다. EMR 파일의 부서코드와 연결해야 하는 부서는 원래 EMR 코드를 사용한다.

기본 외부 비로그인 수리신청 허용을 확인하고 등록하면 HELP의 부서 목록에서 검색할 수 있다. 부서 등록만으로 외부 조회 계정이나 비밀번호는 만들어지지 않는다. ADMIN은 기존 수정·중지·외부 조회 설정을 유지하고 TECHNICIAN에는 이번 요청 범위인 목록 조회와 신규 등록만 허용한다. 사용자 관리·기타 코드관리·시스템 설정 권한은 확대하지 않았다.

TECHNICIAN 신규 부서는 STAFF_REGISTERED 출처, 로그인한 등록자 ID와 감사 이력으로 남는다. 같은 이름의 공백·대소문자 중복을 검사하고 동시 등록은 트랜잭션과 잠금으로 직렬화한다. 기존 중지 부서를 임의로 다시 활성화하지 않는다.

## API·DB

- 기존 GET/POST /api/v1/admin/departments를 재사용. TECHNICIAN의 해당 목록·생성만 허용하고 기존 변경 API는 관리자 전용 유지.
- POST /api/v1/help/repairs의 equipment_ip를 필수로 검증한다. EMR 자동입력 IP도 신청 시 전송하고, 변경하지 않은 EMR 참고정보의 UNVERIFIED_FILE 표시는 유지한다.
- HELP 부트스트랩의 장비 목록에서 NETWORK·BARCODE_READER만 제외한다. 기존 마스터와 과거 수리·장비·통계 이력은 삭제하거나 중지하지 않는다.
- 015_large_mfp_code.sql은 MFP_LARGE 기준코드 1건만 추가하며 재실행은 중복 생성하지 않는다. 기존 마이그레이션 파일은 수정하지 않았다. 테이블·컬럼 변경 없음.

개발 DB 연결 이름과 app_environment=LOCAL을 확인한 뒤 .local/ui-compact/equipment-before.private.json에 장비 마스터 백업을 남기고 015만 적용했다. 기존 장비구분 15건의 코드·명칭·활성 상태를 보존했고 복합기대형 1건을 추가했다. 등록 후 HELP 화면을 새로 열거나 새로고침하면 목록을 다시 조회한다. 개인·환자·실제 업무 데이터는 등록하지 않았다.

**운영 DB 변경·운영 배포·GitHub Push는 수행하지 않았다.** 운영 반영 시 신규 코드 SQL도 함께 반영해야 한다. 코드 롤백이 필요하면 신규 분류를 사용 중지하고 이력·기존 기준정보를 보존하며 물리 삭제하지 않는다.

## 수정 파일

제품: public/app.js, clinical-ui.js, clinical.css, help.js, repairs.js / src/application.mjs, store.mjs, help-context.mjs / migrations/015_large_mfp_code.sql.

시험: compact-help-manager.test.mjs, compact-help-manager-browser.test.mjs 신규. 기존 메뉴·IP·장비분류 개수 조건이 바뀐 browser, clinical-navigation, clinical-workspace, foundation, help-context, help-context-browser, phase2-browser, weekly-report 시험 갱신.

작업 브랜치: feature/help-manager-compact-ui. 기존의 다른 미커밋 작업은 유지했다.

## 검증

- 수리팀 부서 생성 → HELP 검색 → 복합기대형 선택 → IP 누락 시 브라우저 차단 → 정상 신청 → MANAGER 표시 흐름 검증.
- 서버 IP 누락·오류 거절, IPv4·IPv6 정상 저장 검증.
- 수리팀 부서 중복 차단, 기존 부서 수정·다른 관리자 API 차단, 비로그인 등록 차단, 기존 조회 권한 미발급, 감사 이력 검증.
- 장비 분류 추가 재실행, 기존 NETWORK·BARCODE_READER 마스터 활성·과거 자료 보존 확인.
- 1920×1080, 1366×768, 1280×720, 768×1024, 390×844, 360×800 화면 및 한 줄 조회조건·가로 넘침·필수 IP 노출 검증.
- 기존 Delphi 7 실제 WinHTTP·CP949 연계 브라우저 시험 통과.

최종 전체 시험 **529건 통과 / 실패 0 / 제외 0 / 취소 0**. 실행시간 317.9초. Netlify용 로컬 산출물 빌드 성공(386파일·운영 의존 패키지 14개), 제품 8파일이 최종 소스와 바이트 단위로 일치했다. 100·125·150% Edge 확대·키보드·명암 대비 기존 검증도 포함한다. [검증 요약](compact-help-manager/verification.json).

## 화면

[부서 등록 화면](compact-help-manager/department-register.png) · [부서 목록](compact-help-manager/departments.png) · [MANAGER PC](compact-help-manager/manager-1366.png) · [MANAGER 모바일](compact-help-manager/manager-390.png) · [HELP PC](compact-help-manager/help-1366.png) · [HELP 모바일](compact-help-manager/help-390.png)

모든 화면은 로컬 가상 데이터이며 실제 병원 업무나 개인정보가 아니다. .local/ui-compact의 로그에 실행 결과를 기록한다.


## 로컬 재검증 명령

앱 폴더에서 기존 Playwright 모듈 경로를 ONCARE_BROWSER_MODULE에 설정한 뒤 node --test --test-concurrency=1 tests/*.test.mjs, node scripts/build-netlify.mjs .local/ui-compact/deploy-artifact로 실행했다. 최종 로그는 .local/ui-compact/final-regression.log다. 운영 검증·운영 반영은 이 작업에서 수행하지 않았다.

## 배포 승인 후 최종 통합검증

부서 관리·HELP·MANAGER UI·월간 조회를 합친 전체 회귀시험 **537건 통과 / 실패0 / 제외0**. 기존 업무·알림·Delphi·구매·재고·임원 대시보드·주간보고와 새 월간 조회를 포함한다. 운영 반영 결과는 배포 완료 보고서로 별도 기록한다.
