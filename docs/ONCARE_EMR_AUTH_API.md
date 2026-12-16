# EMR 인증 및 현장 권한 API

2026-12-15. 기존 `/api/v1` 경로·오류 형식·CSRF·감사 재사용. 모든 권한은 서버에서 검증한다.

| 메서드·경로 | 권한·기능 |
|---|---|
| POST /auth/emr/token | 신뢰 서버 어댑터만 발급. 기본 미설정503. 브라우저의 부서정보만으로 발급하지 않음 |
| POST /auth/emr/exchange | CSRF+토큰+신뢰 네트워크. body token,선택 department_code. 성공 시 세션 회전 |
| GET /auth/emr/departments | EMR의 허용 부서만,활성/최근사용일 |
| POST /auth/emr/select-department | EMR·내부접속·부서권한 재검증,이전 세션 회수 |
| GET /auth/me | 서버 인증유형·capabilities·공개 사용자 정보 |
| POST /auth/login 및 /auth/logout | 기존 비밀번호 로그인/세션 폐기 재사용 |
| GET /portal/locations | 자기 부서 활성 장소 |
| POST /portal/selfcare-results | EMR만 결과 저장. 가이드 GET은 일반 부서도 허용 |
| POST /portal/repairs | EMR만 신청. 부서·PC·시각 서버 설정 |
| PATCH /portal/repairs/:id | EMR·REQUESTED·버전 일치. 이름/장소/증상만 수정 |
| POST /portal/repairs/:id/cancel | EMR·기존 접수 전 취소 규칙 |
| GET /portal/repairs 및 /:id | 자기 부서 WEB 신청·공개 필드만 |
| GET /admin/emr/departments | 관리자 자동등록·접속·연결 수 현황 |
| GET /admin/emr/devices 및 /:id/history | 관리자 PC 현황·IP 관측·신청 이력 |
| PATCH /admin/emr/devices/:id | 관리자 사용 여부·설치장소 |
| GET /admin/emr/locations | 관리자 장소 현황 |
| PATCH /admin/emr/locations/:id | 관리자 이름·사용 여부 |
| POST /admin/emr/locations/merge | 같은 부서 source_id→target_id,원래 이력 유지 |
| GET /admin/emr/auth-logs | 관리자 성공/실패·만료/재사용 사유 |
| POST /admin/emr/accounts/:id/unlock | 관리자 로그인 실패 제한 초기화·감사 |

관리 목록은 `?q=` 전체 검색 후 최신200건. 부서 수정·외부 조회 계정 발급·암호 초기화·중지·세션회수는 기존 `/admin/departments`, `/admin/users`, `/admin/users/:id/reset-password`, `/revoke-sessions`를 재사용한다.

쓰기 command_id 멱등키, 변경 expected_version 검사. 일반부서 쓰기403,타부서 객체 존재는 기존404,미인증/만료401,과다요청429,미연계503. 토큰 만료/재사용403과 EMR_TOKEN_EXPIRED/EMR_TOKEN_REUSED. help/manager 헤더는 쿠키 공간만 선택하고 권한을 부여하지 않는다.

## 서버 전용 병원 어댑터 계약

`createApplication({emrTrust})`로 주입한다. 운영 프런트엔드나 환경변수 플래그로 가짜 인증을 켜는 기능은 없다.

- `verifyIssue(request,body)`: 호출한 내부 연계 서버 자체와 현재 EMR 로그인·허용 부서를 검증한 결과만 반환한다. 임의 클라이언트의 부서/IP를 그대로 복사하면 안 된다.
- 반환: issuer, 비밀이 아닌 요청 참조 grant_id, departments(code/name), current_department, 검증된 device(stable_id/이름/IP). grant_id에 재사용 가능한 EMR 토큰을 넣지 않는다.
- `verifyNetwork(request,context)`: 코드 교환·부서 전환·매 쓰기에서 실제 병원 네트워크/단말 바인딩을 확인한다. 필요 시 현재 EMR 허가도 재검증한다. 신고한 사설 IP나 임의 HTTP 헤더를 신뢰하지 않는다.
- 실제 어댑터는 병원 승인 후 mode=HOSPITAL, 내부정보 저장 승인 후 allowInternalMetadata=true로 연결한다. 기본 null은 발급503/쓰기 차단. PRODUCTION의 MOCK는 애플리케이션 생성부터 거절한다.

실제 병원 계약은 미제공이므로 인증 API가 준비됐다고 주장하지 않는다. 개발 모의 서버는 운영 진입점과 분리한다.


## 외부 부서 선택 로그인 추가 (2026-12-16)

- `GET /api/v1/auth/department/options?q=정확한코드`: 미인증 조회, 기본 정확한 코드만 허용. `{directory_enabled,departments:[{id,code,name}]}`. 빈 검색은 빈 목록. 공개 검색 승인 설정 시 부서명/코드 부분검색 최대20개. 계정ID·로그인ID·PC·IP·장소 미반환.
- `POST /api/v1/auth/department/login`: `{department_id,password}` + 기존 CSRF. 자격 검증 후 내부 계정으로 기존 login() 비밀번호/실패제한 로직을 재사용. DEPT_LOGIN 조회 세션. 임의 권한 필드 거절. 기존 ID 로그인도 외부 허용/연결 계정을 서버 검증하므로 우회 불가.
- `GET /api/v1/admin/departments/:id/external-login`: 관리자만, 부서 버전·허용상태·기존 일반 부서 계정과 최종 로그인일시.
- `PATCH /api/v1/admin/departments/:id/external-login`: `{expected_version,allowed,user_id}`. 관리자 재검증, mutex/행잠금·낙관 버전, 감사기록.
- `POST /api/v1/admin/departments/:id/external-login/account`: `{login_id,password}`. 기존 사용자 발급 모듈 재사용, 기존 일반 계정 존재 시409, 동시 발급 직렬화. 계정 사용중지/암호초기화/잠금해제는 기존 관리자 API 유지.

세션 인증 시에도 외부 허용/현재 연결계정을 재검증합니다. 역할·부서·사용 여부를 클라이언트 입력으로 결정하지 않습니다.
