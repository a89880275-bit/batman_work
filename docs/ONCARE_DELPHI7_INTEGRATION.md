# Delphi7 EMR 연계 및 독립 검증

2026-12-15. 실제 병원 EMR 소스는 수정하지 않았다. `apps/oncare-v2/integrations/delphi7` 제공 파일:

| 파일 | 용도 |
|---|---|
| OnCareDeptInfo.pas | 참고 TXT 생성/갱신·잠금·보관기간·안전한 교체 |
| OnCareEmrLink.pas | PC명/IP 후보·WinHTTP 연계 예제·ShellExecute |
| OnCareEmrConfig.ini | 경로/30일 보관/IP 후보 prefix/웹 origin. 비밀값 없음 |
| OnCareEmrDemo.dpr / OnCareEmrDemoMain.pas | 가상 입력·파일 확인·모의 인증 창 실행 |
| OnCareDeptInfoTest.dpr | 파일 안전성18건 자동시험 |

## 컴파일·파일 처리

현재 PC의 Borland Delphi7 DCC32(7.0.4.453)로 두 DPR 모두 컴파일 성공. 파일시험18 PASS/0 FAIL. 실제 EMR 프로젝트 링크·병원 HTTPS 인증은 미검증이다. EXE/DCU는 로컬 검수용으로 Git 제외.

기본 파일 `C:\DEV\TEMP\DEPT_INFO.txt`,UTF-8 BOM+CRLF, `DEPTCD|DEPTNM|IPADDR|PCNAME|LASTLOGIN`. LASTLOGIN은 병원 PC 현지시각 yyyyMMddhhmmss. D7 ANSI 입력은 Windows ACP949 확인 후 UTF8Encode/UTF8Decode로 변환한다. 다른 코드페이지·무BOM·손상 파일은 추정 덮어쓰기하지 않고 실패 반환한다. 자동시험 DPR의 한글 리터럴은 CP949 소스,제공 PAS는 ASCII다.

동일코드 갱신·신규추가·30일 정리(설정1~3650일),1MiB 제한,구분자/개행 주입 거절,손상/미래 일시 거절,배타 .lock,임시파일 flush·MoveFileEx 원자적 교체를 적용했다. 잠금 충돌은 실패 반환하며 기존 EMR 업무를 중단시키는 예외를 외부로 전달하지 않는다. TXT는 인증 근거가 아니다.

## 실제 EMR 호출 위치

1. 로그인 완료/부서 변경: `UpdateDeptInfo(Path,DeptCode,DeptName,IP,PCName,RetentionDays)` 호출. 실패는 로컬 안내만 하고 EMR 업무 계속.
2. 전산수리 메뉴: 병원 서버가 검증 가능한 해당 요청용 EMR 허가 확보 후 `LaunchOnCare(InternalAPI,OneRequestEMRGrant,WebOrigin,ErrorText)` 호출. 비밀번호/고정 비밀키를 넘기지 않음.
3. `ComputerName`, `ListHospitalIPs(Prefix,List)`는 참고값. 루프백 제외·기관 prefix 필터·중복 제거. 복수 후보면 임의 첫 주소 선택 금지. 안정 장비ID·실제 활성 어댑터·권한은 병원 서버와 별도 확인.

HTTPS/octet-stream 요청→text/plain 접속URL 응답은 **승인된 실제 규격으로 교체할 예시 계약**이다. 실제 병원 API가 아니다. WinHTTP 타임아웃·인증서 검증 유지·리다이렉트 금지·응답 origin/경로 검증 후 ShellExecute한다. COM 스레드 CoInitialize/CoUninitialize 필요. 동기통신은 기한까지 대기하므로 실제 EMR 메뉴에는 작업 스레드·중복클릭 방지·실패 안내를 연결해 UI 영향을 검수한다.

## 독립 실행

앱에서 `node scripts/emr-demo.mjs` 실행. 데모 EXE는 가상 부서/PC/IP를 받아 참고파일을 갱신하고 http://127.0.0.1:4486 을 연다. 모의 창에서 가상 정보로 토큰→부서선택→자동로그인을 확인한다. 브라우저가 로컬 TXT를 직접 읽지 않는다. 동일 부서 갱신·복수 부서 추가는 데모를 반복 실행해 확인한다. 실제 환자/내부 PC정보를 사용하지 않는다.
