# EMR 자동 로그인·외부 조회 전용 구현 보고

작성일: 2026-12-15. 제품 구현·개발환경 검증 보고이며 실제 병원 EMR 연계·운영 배포 완료 보고가 아니다.

## 1. 전체 완료 여부

공통 인증 인터페이스, 개발 모의 인증, 자동 부서·PC·장소, 현장·관리 URL, 조회 전용 서버 권한, 관리자 기능, Delphi7 예제와 개발 검증을 구현했다. **실제 병원 인증 API·내부망 검증 어댑터는 미연계**이며 기본 서버는 인증 실패 시 권한을 허용하지 않는다. 병원 보안 승인과 실기기 검수 전 운영에 사용할 수 없다.

## 2. A~H 단계별 결과

| 단계 | 결과 |
|---|---|
| A 기존 구조 확인 | 완료. 기존 users/roles/auth_sessions/departments/repair_requests 재사용. 9단계는9-A~D 설계 완료 상태 |
| B 개발DB | 완료.010_emr_auth.sql 적용·재실행0,63→69테이블 |
| C 인증·세션 | 공통 인터페이스/원자적 토큰/개발 모의 구현. 실제 병원 인증은 미연계 |
| D 자동 부서·로그인 | 개발환경 완료. 사전 계정 없이 자동 부서 등록·허용 부서 선택 |
| E 내부·외부 권한 | 개발환경 완료. 일반 로그인 쓰기403, 신뢰 네트워크 미검증 EMR도403. 병원 환경은 미검증 |
| F 관리자 | 기존 부서/사용자 관리 재사용. EMR 부서현황·PC·장소·인증이력·잠금해제 보완 |
| G Delphi7 | 독립 모듈/데모/자동시험 제공. 실제 Delphi7 컴파일 성공, 파일시험18건 통과. 원본 EMR 미수정 |
| H 통합검증 | 자동·Edge·실제 Neon 가상 API·보존·백업복구 수행. 실제 병원/운영 검증 제외 |

## 3. 이전 설계와의 차이

이전의 신규 부서 관리자 사전승인 정책을 이번 지시서에 따라 **신뢰 EMR 검증 후 자동 사용**으로 대체했다. 관리자가 중지한 부서는 자동 재활성화하지 않는다. 기존 부서ID/코드를 재사용하며 기관별 외부코드 충돌은 매핑으로 분리한다. 검증된 새 명칭은 매핑에 기록하고 관리자 부서명을 무조건 덮어쓰지 않는다.

기존 제품에는 현장 신청 수정 API가 없었다. 기존 취소와 같은 접수 전 REQUESTED 경계에서 이름·장소·증상만 수정하도록 추가했다. 부서·장비 변경은 허용하지 않으며 버전 검사·이력을 적용했다.

기존 이력의 actor_id FK를 유지하기 위해 부서별 내부 기록용 주체를 자동 생성한다. `users.emr_only=true`로 일반 비밀번호 로그인을 차단하고 난수 암호는 해시만 보관하며 원문은 폐기한다. 직원 회원가입·현장 계정 사전등록·부서 공용 비밀번호 발급은 필요 없다. 외부 조회 계정은 필요한 부서에만 관리자가 별도로 발급한다.

## 4. 실제 구현

- 현장 `/ichacare911/help`, 수리팀·관리자 `/ichacare911/manager`, EMR `/ichacare911/help/emr-auth`. 기존 `/ichacare911/`는 현장으로302. 로컬 및 v2 전용 Netlify 경로 설정에 적용했다.
- help/manager 쿠키 공간과 로그인 역할 분리. 서버가 인증유형·부서·권한을 결정한다. 일반 부서는 내부 PC에서도 조회 전용이며 직접 쓰기403이다.
- 난수 일회 토큰, 기본60초·설정 가능, HMAC 해시만 저장, 행 잠금으로 동시 소비 한 건만 성공. 인증 요청 제한·실패/만료/재사용 감사.
- EMR 추가 만료 기본1시간, 기존 유휴 기본30분·절대8시간과 함께 더 이른 기한 적용. 부서 전환 시 기존 세션 회수·EMR 추가 만료는 연장하지 않음.
- 부서 자동 등록, 허용 부서 최근 사용일, PC 다대다·정보변경 관측 이력, 신청 PC와 장애 장비 분리. 안정 ID가 없으면 다른 접속의 PC를 임의 병합하지 않음.
- 정상 신청 시 장소 누적, 공백/NFC 정규화·중복 방지·최근 장소, 관리자 수정/중지/동일부서 통합. 과거 장소 원문 보존.
- 명시적 공개 응답. 내부 메모·구매·재고·구조화 IP/컴퓨터명은 외부 조회에 미반환. EMR 세션이 외부로 이동해도 쓰기를 차단하고 PC정보를 숨김.

## 5. DB 변경·보존

변경 전63테이블/3,829행 백업 및 격리복구 성공(177FK/14시퀀스). 개발DB 이름·환경을 다시 확인한 뒤010만 비파괴 적용했다. 기존001~009와 실제.env/SESSION_SECRET은 무변경이다.

마이그레이션 직후와 가상 API 시험 종료 후 기존63테이블의 원래3,829행·원래 컬럼값이 모두 보존됐음을 대조했다. 최종69테이블/3,936행의 증가분은 마이그레이션 이력과 `[EMR 검증전용 가상]`/`EMRV_` 자료다. 실패 시도도 삭제하지 않았다. 이번 검증 계정은 전부 중지·세션 회수했다. 실제 내부 IP·PC정보는 Neon 시험에서 보내지 않았다.

변경 후69테이블/3,936행,185FK/15시퀀스 전체 격리복구도 성공했다. 실제 DB 삭제/초기화/복원은 하지 않았다. [DB·복구 상세](ONCARE_EMR_AUTH_DB.md).

## 6. 검증 결과

최종 전체 자동·브라우저 시험 **358건 통과/0실패/0생략**. 상세는 [시험 보고서](ONCARE_EMR_AUTH_TEST_REPORT.md)에 기록했다. 추가 격리 PC·장소·EMR만료7건도 통과했다. 실제 Neon 가상 API·SQL22건 통과/0실패, Delphi7 참고파일18건 통과/0실패. Edge에서 EMR 자동 로그인·신청/수정/취소·모바일 일반 조회전용·관리자 화면·동시 서비스 세션을 검증했다.

기존0~7단계 전화접수·완료 간편등록·자가조치·알림·장비·외부수리·거래명세서·검수·재고·Excel 회귀를 수행했다. 기존58개 시연 파일 보존, 재고 잔액 무변경을 확인했다. 9단계 설계 집계 SQL11종은 실제 개발DB에서 읽기전용 실행 성공했다. 실제9단계 대시보드는 아직 미구현이므로 UI 정상 동작을 주장하지 않는다.

## 7. 메뉴와 직접 검수

관리자: 기존 **부서 관리 / 사용자 관리**, 추가 **EMR 부서 현황 / PC 현황관리 / 장소관리 / EMR 인증이력**. 계정 발급·암호 초기화·중지·세션 종료는 기존 기능, 로그인 잠금 해제는 기존 사용자 관리에 추가했다. 관리 목록은 전체 자료 검색 후 최신200건을 표시한다.

앱 폴더에서 `node scripts/emr-demo.mjs` 실행 → http://127.0.0.1:4486 에서 가상 정보 입력. 격리 현장 http://127.0.0.1:4485/ichacare911/help, 격리 관리자 http://127.0.0.1:4485/ichacare911/manager. 데모 임시 계정은 `.local/emr-implementation/demo-accounts.private.json`에만 저장한다. 실제 비밀번호를 채팅에 보내지 않는다. 종료하면 메모리 업무자료는 사라진다.

실제 Neon 개발서버: `node --env-file-if-exists=.env src/server.mjs`, http://127.0.0.1:4273/ichacare911/help 및 /manager. 병원 어댑터 미설정이므로 EMR 발급은 차단된다. [현장 안내](ONCARE_FIELD_LOGIN_USER_GUIDE.md)·[관리자 안내](ONCARE_DEPARTMENT_ADMIN_GUIDE.md).

## 8. 실제 병원 연계·운영에 남은 작업

병원 API 규격·서버 간 인증·발급기관·현재 EMR 허가·단말/부서 바인딩·내부 게이트웨이 검증·로그아웃 회수를 확정해야 한다. 클라우드의 내부 PC/IP 저장 승인·보관기간·호스팅 로그 검수 후 실제 Delphi EMR 프로젝트와 내/외부 실기기에서 검증한다.

운영 DB 변경·운영 배포·GitHub push·실제 EMR 무단 수정은 하지 않았다. 8단계 자동연계는 보류,9단계 본 구현도 착수하지 않았다. [운영 전 안내](ONCARE_EMR_AUTH_DEPLOYMENT_GUIDE.md)·[보안 체크리스트](ONCARE_EMR_AUTH_SECURITY_CHECKLIST.md).

## 9. 소스 목록

앱 기준 신규16개·변경17개. 아래 목록과 `.local/emr-implementation/source-manifest.json`을 기준으로 한다. Delphi EXE/DCU는 로컬 검수 산출물로 Git 제외했다.

신규 파일:

- `integrations/delphi7/OnCareDeptInfo.pas`
- `integrations/delphi7/OnCareDeptInfoTest.dpr`
- `integrations/delphi7/OnCareEmrConfig.ini`
- `integrations/delphi7/OnCareEmrDemo.dpr`
- `integrations/delphi7/OnCareEmrDemoMain.pas`
- `integrations/delphi7/OnCareEmrLink.pas`
- `migrations/010_emr_auth.sql`
- `public/emr.js`
- `scripts/emr-demo.mjs`
- `scripts/emr-final-audit.mjs`
- `scripts/emr-migrate-verify.mjs`
- `scripts/emr-neon-verify.mjs`
- `src/emr.mjs`
- `tests/emr-admin-browser.test.mjs`
- `tests/emr-browser.test.mjs`
- `tests/emr.test.mjs`

변경 파일:

- `.env.example`
- `.gitignore`
- `netlify.toml`
- `public/app.js`
- `public/portal.js`
- `src/application.mjs`
- `src/auth.mjs`
- `src/config.mjs`
- `src/portal.mjs`
- `src/server.mjs`
- `tests/browser.test.mjs`
- `tests/helpers.mjs`
- `tests/phase3-browser.mjs`
- `tests/phase3-scenarios.mjs`
- `tests/phase4-browser.mjs`
- `tests/phase4-scenarios.mjs`
- `tests/phase7-backup.test.mjs`
