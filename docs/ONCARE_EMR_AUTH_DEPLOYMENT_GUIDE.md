# 환경설정·운영 반영 전 안내

2026-12-15. 운영 DB/배포/GitHub push 없음. 기존 도메인·저장소·Neon·Netlify 유지 원칙을 바꾸지 않았다. 기존 루트 netlify.toml은 무변경. `/help`·`/manager`는 개발서버/v2 전용 설정에 구현했으며 운영 ilsancha.site에 적용됐다고 판단하면 안 된다.

## 실행

앱 `apps/oncare-v2`에서:

```powershell
node --env-file-if-exists=.env src/server.mjs
# 개발 Neon: http://127.0.0.1:4273/ichacare911/help
# 관리자: http://127.0.0.1:4273/ichacare911/manager
node scripts/emr-demo.mjs
# 격리 모의 EMR: http://127.0.0.1:4486
# 격리 OnCare: http://127.0.0.1:4485/ichacare911/help
```

개발서버에는 병원 어댑터가 없어 EMR 발급이 차단된다. 모의 서버는 LOCAL·loopback·메모리DB 전용이다. 실제.env는 수정하지 않았다. `.env.example`에 EMR_TOKEN_TTL=60(10~120초),EMR_SESSION_TTL=3600(60~28800초)을 추가했다. 기존 전체 세션 기한도 적용된다. 실제 인증 규격/키를 프런트엔드·Delphi·TXT·INI에 넣지 않는다.

## 검증 명령

```powershell
$nodeRoot=Split-Path (Split-Path (Get-Command node).Source)
$env:ONCARE_BROWSER_MODULE=Join-Path $nodeRoot 'node_modules/playwright'
node --test --test-concurrency=1 tests/*.test.mjs
# 가상 기록이 추가되므로 개발DB 확인 후 실행
node --env-file-if-exists=.env scripts/emr-neon-verify.mjs --confirm-environment LOCAL
# 읽기전용 백업·격리복구
node --env-file-if-exists=.env scripts/exact-backup.mjs --confirm-environment LOCAL
```

기록용 emr-migrate-verify/final-audit 스크립트는 이번 private 백업/분석자료에 의존한다. 다른 실제 DB에 무작정 반복 적용하는 일반 배포 도구가 아니다.

## 운영 전 필수

- 실제 병원 인증 API·서버 인증·허용기관·EMR 허가·부서/단말 계약 확정 및 어댑터 구현.
- 내부 게이트웨이/프록시/출구정책·복사 토큰/외부 세션 차단·EMR 로그아웃 실기기 검증.
- 병원 클라우드·내부 PC/IP 저장 승인,보관기간·백업 ACL/암호화·복구 승인.
- 기존 사이트의 v2 경로/API/정적자원 통합안과 개발/운영 DB 분리. v2 전용 Netlify 설정을 기존 사이트에 무심코 덮어쓰지 않음.
- 실제 Delphi EMR 반영·UI 대기·실패/장애 영향 검수.
- 실제 HTTPS·쿠키·같은출처·새로고침·로그의 토큰 미노출·공개 결과 확인.
- 사용자 검수 후 별도 운영 배포/운영 DB 승인.

8단계 자동연계는 업무협의 후 개발 예정(보류),9단계는 설계 완료·본 구현 승인 대기 유지.
