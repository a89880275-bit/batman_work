# EMR DB 확장·보존·복구

2026-12-15. LOCAL 개발 Neon에010_emr_auth.sql만 적용. 기존001~009 무변경. migrate 실행기의 버전·체크섬·잠금·단일 트랜잭션으로 재실행 중복0건이다. 적용 SQL을 직접 다시 실행하지 않는다.

| 기존 테이블 | 추가 필드 |
|---|---|
| departments | registration_source(MANUAL 기본),emr_first_seen_at,emr_last_seen_at |
| users | emr_only(false 기본) |
| auth_sessions | auth_method(LEGACY 기본),emr_context,emr_valid_until |
| repair_requests | portal_auth_method,request_device_id,request_pc_snapshot,department_location_id |

| 신규 테이블 | 관계·제약 |
|---|---|
| emr_departments | PK(issuer,external_code),기존 department_id FK·검증명·접속일 |
| emr_devices | UUID PK,UNIQUE(issuer,stable_id),단말명/IP/활성/설치장소·접속일 |
| emr_device_departments | PK(device_id,department_id),양쪽 FK,다대다 |
| emr_device_history | identity PK,device FK,당시 이름/IP 관측 |
| emr_tokens | 해시 PK,기관·검증 문맥·만료/소비 시각,원문 토큰 없음 |
| department_locations | UUID PK,부서FK,UNIQUE(부서,정규명),통합 대상 자기FK·활성·사용횟수 |

기존 코드 정확 일치는 내부 부서ID 재사용. 다른 기관에 귀속된 코드는 기관별 해시 내부코드/외부코드 매핑으로 분리한다. 유사 문자열 추정은 하지 않는다. 내부 기록용 사용자는 비밀번호 로그인이 차단되며 직원/외부계정 사전등록과 다르다.

토큰 잠금/소비/부서 생성/세션 발급은 같은 트랜잭션. 부서 기관/코드 잠금·고유키,PC 기관/안정ID 고유키,장소 부서/정규명 UPSERT 적용. 신청 실패 시 장소·이력도 롤백한다. 안정ID가 없으면 새 접속 PC를 추정 병합하지 않으며 같은 서버 세션의 부서전환은 기존 PC 참조를 유지한다.

장소 수정/통합은 과거 신청의 원래 장소 문자열과 장비 이동이력을 바꾸지 않는다. 통합 대상에는 사용횟수/최근시각을 누적하고 원본 장소는 중지·통합 참조를 유지한다.

## 보존·복구 증거

- 변경 전:63테이블/3,829행,177FK/14시퀀스 격리복구 해시 일치.
- 변경 후:69테이블/3,936행,185FK/15시퀀스 격리복구 해시 일치.
- API 가상시험 후에도 기존3,829행의 원래 컬럼값 모두 존재. 증가분은 마이그레이션 이력·가상시험 기록이며 삭제하지 않았다. 과거 입고 자동 반영 없음.
- 이전 백업 `.local/backups/oncare-2026-12-14T08-23-48-710Z.private.json`,이후 `oncare-2026-12-14T23-35-58-309Z.private.json`. SQL NULL/JSON null·고정소수점 원문·FK·시퀀스까지 대조. 비밀 백업은 Git 제외.

## 복구 방법

검증 복구는 새 메모리 PostgreSQL 엔진에서만 수행했다. 실제 DB TRUNCATE/삭제/초기화/복원 없음. SQL 적용 실패는 migrate 트랜잭션 롤백. 적용 후 장애는 쓰기를 중지하고 별도 격리 DB에 백업을 복구·대조한 뒤 복구계획을 승인받는다. 즉시 DROP하는 다운 마이그레이션은 제공하지 않는다.

읽기전용 백업/격리복구 명령: `node --env-file-if-exists=.env scripts/exact-backup.mjs --confirm-environment LOCAL`. 실제 DB명·DB_DATABASE_NAME·app_environment가 개발용으로 확인되어야 한다.


## 011_external_department_login.sql (개발 DB만, 2026-12-16)

기존 departments에 `external_view_allowed boolean NOT NULL DEFAULT false`, `external_login_user_id uuid REFERENCES users(id)`를 추가합니다. 허용 시 연결계정 필수 CHECK와 계정 중복 연결 방지 UNIQUE 부분 인덱스를 적용합니다. 신규 테이블·중복 계정 테이블 없음. users/user_roles/login_throttles/auth_sessions/audit_logs/emr_departments 재사용. 001~010 수정 없음. 마이그레이션 장부·체크섬·트랜잭션으로 재실행 중복 적용 방지.

적용 전 69개 테이블3,984행의 정밀 백업 및 격리 복구 검증 완료: 해시 일치, SQL NULL/JSON 보존, 외래키185개·시퀀스15개 검증. 비밀 백업은 .local/backups에만 보관하며 Git/Netlify 공개 산출물에서 제외합니다. 복원은 격리 DB에서 검증하며 기존 개발/운영 DB 삭제·초기화는 수행하지 않습니다.
