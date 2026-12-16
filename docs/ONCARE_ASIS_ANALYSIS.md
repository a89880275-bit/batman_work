# OnCare 2.0 기존 프로젝트와 업무일지 분석

작성일 2026-12-04. 최신 통합 개발지시서 기준의 0단계 분석이며 제품 변경은 없다.

## 1. 근거와 확인 범위

- 저장소 https://github.com/a89880275-bit/batman_work.git . 로컬 HEAD와 원격 main은 모두 `497131270aef0b9a178d2138e92eefdd0879de82`다.
- 체크아웃은 `C:/Users/user/.codex/visualizations/2026/10/28/01a1811f-401d-73d1-90ab-9315c63079a6/oncare-doc-source`다. 원래 Downloads/ONCARE_backup 폴더는 현재 없다.
- 별도 로컬 브랜치 `docs/oncare2-stage0-integrated-management`에서 docs만 작성한다. capture.cjs/make_doc.py/presentation-doc는 이전 미추적 산출물이며 제품 소스가 아니다.
- 운영 주소 https://ilsancha.site/ichacare911/ 는 앞선 동일 일자 분석에서 읽기 전용 GET 200/제목을 확인했다. 배포 SHA와 Netlify 관리자 설정은 미확인이다. 이번에는 운영 화면을 조작하지 않는다.
- 실제 Excel: `C:/Users/user/Downloads/한울정보넷 26년12월 업무일지  .xlsx`. 이름에 공백 두 개가 포함된다. 읽기 전용 분석으로 저장하지 않았다. SHA-256 `f59e6edaef85872fc87ff0b5dd3bc408aaa0ca18d0692bc009d8394c95fac7b5`.
- 실제 거래명세서·재고대장·클라우드 승인·계정 목록·브라우저 실데이터는 미확인이다.

## 2. 구조와 스택

```text
package.json / netlify.toml / .gitignore / README.md
work/portal/index.html                   도메인 루트 포털
work/resume-tools/build.cjs              인라인 HTML·배포경로 생성
work/check-today-demo.cjs                기존 VM 기반 생성 검증
work/sites-oncare/
  index.html, app.js, style.css          진입·전역 상태·화면·업무
  intro.js, glass-login.js               홈페이지·시연 로그인
  devices.js, catalog-manager.js         종류·제조사·모델
  guide-editor.js, default-step-images.js, assets/guide-steps/
  toner.js, toner-history.js             토너·재고·가상 이력
  sample-requests.js, today-demo.js       가상 데이터 자동 주입
  metric-trends.js, reports.js, reports.css, xlsx.js
  model-images.js, assets/, dist/        이미지와 생성물
outputs/hospital-helpdesk/server.cjs     로컬 정적 서버
outputs/web/                            Netlify 게시용 포털과 앱
```

프런트는 일반 HTML/CSS/JavaScript·DOM 문자열·SVG다. React/Vue가 없고 package.json에 dependencies/devDependencies 선언도 없다. Node 내장 fs/path/http와 자체 XLSX 코드를 쓴다. 로컬 서버는 127.0.0.1:4173의 정적 서버이며 업무 API가 아니다. style.css 약943 KB, model-images.js 약291 KB로 인라인 이미지가 크다. 반응형 CSS는 있지만 실기기 검수 완료를 뜻하지 않는다.

## 3. 기존 기능과 데이터

홈페이지·대시보드·가이드·신청목록/상세·토너 신청/재고/입출고·통계·주월보고·가이드 편집·제조사/모델 관리가 있다. 별도 관리자·사용자관리·공지·통합 업무일지·자산/설치·외주·구매·일반 부품재고·토너 선지급 반납은 미발견이다.

`app.js:37–43`, `glass-login.js`는 역할 선택 시연 로그인이다. 고정 사용자/부서/담당자이고 서버 인증·인가가 없다. 두 전산 역할은 모두 admin()을 통과한다. signedIn은 메모리 변수다.

`app.js:30–40,84`는 `localStorage['oncare-v1']` 한 JSON에 장애·가이드·사진·토너·알림을 저장한다. 사진은 base64다. 서버 DB·업무 API·SQL·Netlify Functions·Service Worker·Push/Agent는 저장소에서 미발견이다. 같은 origin의 탭 storage 이벤트는 기기간 공유나 DB 동시성 보호가 아니다.

기본 장애8+추가160+고정일15와 초기/6개월 토너180·고정일15 등이 자동 주입된다. 일부 sampleBatch/demo 표식이 있지만 태그 없는 행을 실데이터로 확정할 수 없다. 운영 브라우저 데이터를 읽거나 초기화하지 않았다.

가이드 미해결·불가·긴급 흐름은 있지만 가이드 없는 일반 신청이 부족하다. 해결은 누적 숫자만 있다. 장애 상태는 접수→처리 중→완료이며 전화/사후 등록·신청/취소 구분이 없다. 번호는 브라우저 최대값+1, 담당 지정·상태는 클라이언트 갱신이다. 알림은 같은 JSON의 역할별 벨 목록으로 30초 서버 폴링/재알림이 아니다. 토너 revision/중복 출고 검사는 개념 재사용 가능하나 서버 원자성을 보장하지 않는다.

## 4. 배포 확인

netlify.toml은 base `.`, command `npm run build`, publish `outputs/web`, NODE_VERSION `22`, `/ichacare911`→`/ichacare911/` 301이다. 빌드는 `/` 포털과 하위 앱을 생성한다. npm start 로컬 서버는 앱을 루트로 보여 Netlify 경로와 다르다. 실제 팀·플랜·환경변수·보안 헤더·연결 서비스·배포 SHA·백업은 미확인이다. 설정·비밀값·DNS를 변경하거나 노출하지 않았다.

## 5. 실제 Excel 구조와 집계

| 시트 | 범위 | 확인한 헤더 |
|---|---|---|
| 1201 | A1:H52 | A3:H3 No., 장애 접수일, 완료/미완료, 부서명, 모델명, 접수[의뢰]내역, 처리내역, 비고 |
| 1202 | A1:H60 | 같은 헤더 |
| 1203 | A1:H60 | 같은 헤더 |
| 26년 노후 신규장비설치 | A1:H45 | A3:F3 No., 설치일, 완료/미완료, 부서명, 모델명, 제조사 |
| 토너 선지급 부서 | A1:H45 | A3:F3 No., 설치일, 반납/미반납, 부서명, 모델명, 토너드럼 |

일별 제목 A1:H1/A2:H2, 설치·토너 제목 A1:E1/A2:E2가 병합되어 있다. max_row를 데이터 건수로 쓰지 않았다.

- 각 일별 시트 4~45행에서 숫자 No.+내용 기준 작성 후보42행, F 의뢰42행, G 처리내용24행을 확인했다.
- 각 시트 C는 미완료15행·공란27행, B 접수일도 공란27행이다. 날짜가 있는15행은 월/일 문자열이며 셀 자체에 연도가 없다.
- B/D/E/F(접수일·부서·모델·의뢰내용)를 공백 정규화하면 126행 위치가 42개 반복 후보 그룹이다. 모든 그룹이 일별3시트에 나타난다. 확정 업무42건 또는 자동 병합 승인이라는 뜻이 아니다.
- 설치 시트 작성 후보2개, 토너 시트1개를 확인했다. 지급/반납수량·담당자 등 새 요구 필드가 모두 구조화되어 있다고 확인하지 않았다.
- 1202의 일부 공란행과 머리글·양식 영역을 제외했다. 상태 공란의 의미와 모델셀의 복합 이름/위치 의미는 작성자 확인이 필요하다.

처리내용 있음=완료, 시트명1201=접수일12월1일, 파일명연도=누락연도라는 자동 추정은 금지한다. 원본 행 연결과 후보 staging·담당자 검수·확정 반입이 필요하다. 원본 내용·개인 이름·장비 정보는 문서에 복사하지 않았다.

## 6. 유지·변경·신규 분류

| 분류 | 대상 | 방향 |
|---|---|---|
| 유지 후보 | CI·장비 아이콘·가이드 설명/그림·목록·필터·보고/XLSX | 업무용 테이블 중심·안전 렌더링·API 연결 |
| 개념 재사용 | 가이드 버전 스냅샷·토너 원장 | 서버 검증과 트랜잭션으로 재구현 |
| 교체 | 시연 로그인·전체 JSON 저장·브라우저 번호/권한/상태/알림 | 서버 인증·PostgreSQL·멱등키·history/outbox |
| 변경 | 3상태→5상태·가이드 없는 신청·이름 필수·초기 사진 제외 | 최신 통합 지시서 적용 |
| 신규 핵심 | 전화·완료 간편 등록·실제/등록 시각·미완료 자동 조회·문구·공지 | 수리팀 업무일지 우선 |
| 신규 후속 | 자산·설치/회수/대체·외주·구매/부분입고·일반재고·부품·토너반납 | 단계5~8, 자료확인 후 |
| 후속 확장 | QR·Push·Agent·메신저·OCR·업무일지 API | 단계12 |

## 7. 위험과 검증 범위

기기간 데이터 불일치, 권한 부재, 동시 접수/출고, 미완료 복사·재처리·조인의 중복 실적, 실제/등록 시각 혼동, 날짜/상태 누락, 가상 데이터 혼입, 세금/원가/반납 정책 미확정이 주요 위험이다. innerHTML·URL 삽입은 위험 경로지만 원격 악용 입증은 아니다. 같은 도메인 하위 폴더만으로 origin 보안 격리가 되지 않는다.

이번 작업은 소스·Excel 읽기, Git 상태/원격 비교, 문서 설계다. 신규 코드/DB/seed/이관/빌드/운영 조작은 하지 않는다. 기존 순수 함수 테스트 PASS는 새 통합 기능 통과가 아니다. 변경 전후 추적 소스58개·Excel hash와 문서 링크를 최종 검사한다. 세부 설계는 [통합 요구사항](ONCARE_MASTER_REQUIREMENTS.md), [미결정 목록](ONCARE_PENDING_DECISIONS.md)을 따른다.
