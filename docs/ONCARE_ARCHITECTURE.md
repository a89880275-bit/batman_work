# OnCare 2.0 통합 시스템 아키텍처

최종 설계 변경 2026-12-07. 아래 초기 설계와 단계별 구현 경과를 함께 보존한다. 운영 서비스 구성은 최신 [6.5단계 서비스 분리 설계](ONCARE_SERVICE_SEPARATION_DESIGN.md)를 우선한다.

## 1. 계층과 기술 방향

```mermaid
flowchart LR
  U[부서 PC와 모바일] --> W[OnCare 웹]
  T[수리팀과 관리자] --> W
  W --> A[인증과 업무 API]
  A --> R[수리와 장비]
  A --> P[구매와 입고]
  A --> I[재고와 토너]
  A --> S[세션과 서버 인가]
  R --> D[(PostgreSQL)]
  P --> D
  I --> D
  S --> D
  J[재알림 작업자] --> D
  W -->|30초 폴링| A
  X[향후 업무일지 API] -. 읽기 전용 .-> A
```

Netlify 정적 웹+Node Functions+Neon PostgreSQL을 우선 검토한다. 초기부터 마이크로서비스로 나눠 업무 완료/출고를 분산 트랜잭션으로 만들지 않고 하나의 DB 내 모듈형 API로 원자성을 지킨다. 승인·리전·플랜·성능·비용·백업·연결 제한은 미확인이다. 외부 저장 불가 시 동일 논리 모듈의 승인 서버+PostgreSQL 대안을 검토한다.

## 2. 모듈 제안

인증/인가, 기준정보·계정/코드·문구/공지, 통합 수리·가이드, 장비/설치/외주, 구매/부분입고, 재고원장·잔액, 토너선지급/반납, 통계/출력·이관, 알림/outbox·감사로 나눈다. 파일/디렉터리는 1단계 확정하며 이번에는 scaffold를 만들지 않는다. 기존 전역 data와 DOM/업무 결합을 API 클라이언트·검증·서비스·화면 모듈로 분리하고 주요 업무 로직에 한국어 주석을 둔다.

## 3. DB 연결과 원자성

브라우저는 API만 접근하고 DB 연결정보를 받지 않는다. 업무완료+부품출고, 입고+원장+잔액, 토너지급+출고는 하나의 transaction이다. Neon은 단일 client에서 BEGIN/COMMIT·SELECT FOR UPDATE 가능한 연결을 PoC한다. 독립 HTTP query 여러 개를 한 transaction이라고 가정하지 않는다. 풀의 세션 상태에 권한을 의존하지 않으며 필요 시 transaction-local 문맥을 쓴다.

멱등키·고유 확정키·version·일정한 잠금 순서로 재전송/경합을 막는다. 외부 알림 실패는 outbox에서 재시도하고 저장된 업무를 되돌리지 않는다. 실제/등록 시각과 이벤트 유효시각을 분리한다.

## 4. 인증과 초기 첨부 제외

서버 세션·검증된 암호 해시/복구·실패제한, HttpOnly/Secure 쿠키, 정확한 Origin/CSRF 검사, 서버 부서/역할 인가를 적용한다. 관리자는 전체 기능을 가진다. 인증 제공자/구현체는 1단계 확정이다.

초기 현장 사진을 수집하지 않으며 첨부 저장소를 MVP 선행조건으로 만들지 않는다. 명세서 첨부·OCR은 정책확정 후 별도 확장이다. 기존 v1 사진은 삭제하지 않는다.

## 5. 알림

활성 수리팀 웹에서 30초마다 cursor 기반 수신함을 조회한다. 이벤트ID·사용자 확인·여러 탭 억제로 중복 음/팝업을 막는다. 알림음은 브라우저 정책에 따라 사용자 활성화가 필요하다. 확인=접수가 아니다. 재알림은 REQUESTED/accepted_at null·관리자 정책·회차별 고유키·발송 직전 상태 재검사로 처리한다. 웹 종료 중 기본 알림은 동작하지 않는다. Agent/Push/메신저는 단계12다.

Netlify 예약 작업은 UTC cron·실행 제한·published deploy 조건을 확인한다. Preview만으로 자동 예약 검증을 완료했다고 하지 않는다.

## 6. 환경 분리와 운영 보호

| 환경 | 호스팅 | 데이터·인증·알림 |
|---|---|---|
| 기존 v1 | main/현재 Netlify 유지 | 기존 브라우저 데이터 보존 |
| v2 개발 | 승인 브랜치·독립 앱 | 신규 가상 데이터 전용 PostgreSQL |
| v2 테스트/Preview | 별도 Netlify 사이트 | 별도 DB/역할/키/세션·가상 계정·수신처 |
| 예약 검증 staging | 별도 published 테스트 배포 | 테스트 스케줄만 실행 |
| v2 운영 후보 | 검수 후 별도 명시 승인 | 승인된 운영DB·백업·접근통제 |

일반 Neon branch가 운영 데이터를 복제할 수 있으므로 무심코 운영 branch를 복제하지 않는다. 독립 테스트 프로젝트 또는 schema-only+합성 fixture를 사용한다. branch 이름/환경변수 이름이 아닌 실제 DB·역할·origin 접근 차단을 검증한다.

현재 배포는 변경하지 않는다. 후속 6.5단계 운영 목표는 기존 사이트의 `/ichacare911/help`와 `/ichacare911/manager`이며 기존 진입 경로는 HELP로 연결하는 안이다. 같은 도메인의 `/cars/` 등과 경로만 나누면 스크립트/스토리지 보안 경계가 아니므로 서버 권한·세션 용도 검증을 적용한다. D19의 현재 방향은 하위 경로 유지로 확정하고 향후 독립 origin 전환 가능성만 남긴다. 기존 Netlify main에 push하면 배포가 발생할 수 있으므로 이번에는 commit/push/deploy하지 않는다.

## 7. 설계 검토 자료

- [Neon driver](https://neon.com/docs/serverless/serverless-driver), [pooling](https://neon.com/docs/connect/connection-pooling), [schema-only](https://neon.com/docs/guides/branching-schema-only)
- [Netlify Functions](https://docs.netlify.com/build/functions/overview/), [예약 실행](https://docs.netlify.com/build/functions/scheduled-functions/)

위 자료는 후보 기술의 검토 근거다. 실제 연결·병원 승인·비용/성능 검증 완료를 뜻하지 않는다.


## 2026-12-07 — 6.5단계 서비스 분리 설계 변경

기존 ilsancha.site·GitHub 저장소·Netlify 사이트·공통 API·Neon을 유지한다. 서비스는 /ichacare911/help(현장), /ichacare911/manager(직원)로 분리한다. 개발/운영 DB는 계속 분리한다. 이전 전용 origin/별도 운영 사이트 제안보다 이 지시를 우선한다. 세션 audience·쿠키·UI를 분리하고 업무 모듈/DB를 공유한다.

상세 기준: [서비스 분리 설계](ONCARE_SERVICE_SEPARATION_DESIGN.md). 미구현 제안이며 사용자 소스 변경 승인 전 적용하지 않는다.


## 2026-12-14 EMR 인증·외부 조회 정책 추가

같은 도메인과 공통 API를 유지하며 EMR 신뢰경계 및 세션 audience 분리 방안을 검토한다. 내부 연결 가능 여부 미확인. 상세 기준은 [EMR 인증 설계 및 영향도](ONCARE_EMR_AUTH_DESIGN.md)를 참조한다. 기존 일반 부서 신청 허용에 관한 설명은 향후 승인된 정책 적용 시 이 설계로 대체되며, 현재 제품은 아직 변경 전이다.


## 2026-12-15 EMR 실제 구현 반영

같은 프로젝트/공통API 유지,현장 /ichacare911/help·관리 /ichacare911/manager와 별도 쿠키 공간 구현. 루트 운영 배포 설정은 무변경. 실제 병원 연계는 서버 전용 emrTrust 인터페이스로 분리하고 기본 차단한다.

상세: [구현·완료 보고](ONCARE_EMR_AUTH_IMPLEMENTATION.md), [API](ONCARE_EMR_AUTH_API.md), [DB](ONCARE_EMR_AUTH_DB.md), [시험](ONCARE_EMR_AUTH_TEST_REPORT.md).
