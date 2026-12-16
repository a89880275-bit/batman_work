> 6단계 실제 구현 완료(2026-12-07). 거래명세서·입고·불량/교환·장비연결을 개발 DB에서 검증했습니다. [완료 보고](../../docs/ONCARE_PHASE6_REPORT.md) · [검수 안내](../../docs/ONCARE_PHASE6_USER_GUIDE.md). 운영배포·push·6.5 URL분리·7단계는 하지 않았습니다.

# OnCare 2.0 5단계 장비 업무관리

Vanilla JavaScript + Node.js API + PostgreSQL. 기존 v1과 별도 실행하며 기존 Netlify 설정·localStorage를 변경하지 않습니다.

```powershell
cd apps/oncare-v2
pnpm install --frozen-lockfile
pnpm start
```

Node.js 22 이상과 pnpm이 필요합니다. LOCAL URL은 http://127.0.0.1:4273 입니다. DB 설정/마이그레이션/최초 관리자 또는 가상 계정 초기화 전에는 로그인할 수 없습니다. 시연 로그인으로 대체하지 않습니다.

- [환경 설정](../../docs/ONCARE_ENV_SETUP.md)
- [DB 준비와 초기 계정](../../docs/ONCARE_DATABASE_SETUP.md)
- [1단계 결과](../../docs/ONCARE_PHASE1_REPORT.md)

테스트: `pnpm test`. PGlite 테스트와 실제 Neon 검증을 구분합니다. 실제 브라우저 검증은 `ONCARE_BROWSER_MODULE`에 사용 가능한 Playwright 모듈 경로를 지정해야 하며, 없으면 해당 테스트가 미실행으로 표시됩니다. 운영 배포·운영 마이그레이션·Push/Windows Agent·구매·재고 업무는 포함하지 않습니다.

- [2단계 결과](../../docs/ONCARE_PHASE2_REPORT.md)
- [2단계 사용자 안내](../../docs/ONCARE_PHASE2_USER_GUIDE.md)

- [3단계 결과](../../docs/ONCARE_PHASE3_REPORT.md)
- [현장·수리팀 사용자 안내](../../docs/ONCARE_PHASE3_USER_GUIDE.md)

- [웹 알림 설계](../../docs/ONCARE_NOTIFICATION_DESIGN.md)
- [4단계 결과](../../docs/ONCARE_PHASE4_REPORT.md)
- [4단계 사용자 안내](../../docs/ONCARE_PHASE4_USER_GUIDE.md)


- [5단계 완료 보고서](../../docs/ONCARE_PHASE5_REPORT.md)
- [5단계 사용자 검수 안내](../../docs/ONCARE_PHASE5_USER_GUIDE.md)
- [장비 업무 설계·백업 복구](../../docs/ONCARE_EQUIPMENT_MANAGEMENT_DESIGN.md)

장비 등록·설치/교체/이동/회수·외부수리·대체지급/반납·점검을 기존 통합일지에서 관리합니다. 007은 전용 개발 DB에 명시 승인 후 적용하며, 자동 운영배포·재고수량 변경은 하지 않습니다. 기존 작업 데이터와 SQL 체크섬은 보존합니다.


## Windows에서 Netlify 테스트 배포 산출물

`pnpm run build`는 `.netlify/deploy-artifact`에 기존 화면·API와 운영 의존성을 일반 파일로 복사한다. pnpm Windows 링크가 Linux Functions에서 끊기는 문제를 방지한다. `.env`,검수 계정,모의 서버,테스트,개발용 DB 도구는 포함하지 않는다. 산출물 폴더에서 `netlify deploy --no-build --functions netlify/functions --dir public --site <기존 사이트ID> --alias <테스트 별칭>`을 사용한다. 운영 플래그는 사용하지 않는다. 테스트별 서버 환경변수는 명시 승인된 개발 DB와 별도 세션 키만 사용한다. 실제값은 Git·문서·명령 예시에 넣지 않는다.
