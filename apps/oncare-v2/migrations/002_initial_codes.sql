-- 계정·실제 병원 부서·업무 데이터는 생성하지 않습니다. 기존 수정값은 덮어쓰지 않습니다.
INSERT INTO roles(code,name) VALUES ('DEPARTMENT','부서'),('TECHNICIAN','수리팀'),('ADMIN','관리자') ON CONFLICT DO NOTHING;
INSERT INTO work_statuses(code,name,sort_order) VALUES
 ('REQUESTED','신청',10),('ACCEPTED','접수',20),('IN_PROGRESS','처리 중',30),('COMPLETED','완료',40),('CANCELLED','취소',50) ON CONFLICT DO NOTHING;
INSERT INTO work_types(code,name,sort_order) VALUES
 ('01','장애 수리',10),('02','장비 교체',20),('03','신규 설치',30),('04','장비 이전',40),('05','환경설정',50),
 ('06','소프트웨어 지원',60),('07','외부 수리의뢰',70),('08','소모품 지급',80),('09','장비 점검',90),('99','기타',100) ON CONFLICT DO NOTHING;
INSERT INTO equipment_types(code,name,icon_id,sort_order) VALUES
 ('PC','PC','pc',10),('MONITOR','모니터','monitor',20),('PRINTER','프린터','printer',30),('MFP','복합기','printer',40),
 ('BARCODE_PRINTER','바코드프린터','label',50),('BARCODE_READER','바코드리더기','barcode',60),
 ('LAPTOP','노트북','laptop',70),('TABLET','태블릿','tablet',80),('NETWORK','네트워크 장비','network',90),
 ('KEYBOARD','키보드','keyboard',100),('MOUSE','마우스','mouse',110),('OTHER','기타','device',120) ON CONFLICT DO NOTHING;
INSERT INTO progress_codes(code,name,sort_order) VALUES
 ('VISIT_PLANNED','방문 예정',10),('DIAGNOSING','원인 확인 중',20),('WAITING_PARTS','부품 입고 대기',30),
 ('WAITING_REPLACEMENT','대체 장비 대기',40),('EXTERNAL_REPAIR','외부 업체 수리 중',50),('WAITING_DELIVERY','수리 후 전달 대기',60),
 ('VERIFYING','정상작동 확인 중',70),('OTHER_HOLD','기타 보류',80) ON CONFLICT DO NOTHING;
INSERT INTO symptom_templates(code,name,body,equipment_type_id,sort_order)
SELECT v.code,v.body,v.body,e.id,v.ord FROM (VALUES
 ('PC_BOOT','부팅 불가','PC',10),('PC_FREEZE','사용 중 멈춤','PC',20),('PC_REBOOT','재부팅 반복','PC',30),('PC_SLOW','속도 저하','PC',40),
 ('PRINT_FAIL','출력 불가','PRINTER',50),('PRINT_JAM','용지 걸림','PRINTER',60),('PRINT_SMEAR','출력 번짐','PRINTER',70),('PRINT_NOISE','소음 발생','PRINTER',80),
 ('MONITOR_NONE','화면 출력 불가','MONITOR',90),('MONITOR_FLICKER','화면 깜빡임','MONITOR',100),('MONITOR_DISTORT','화면 깨짐','MONITOR',110)
) AS v(code,body,equipment_code,ord) JOIN equipment_types e ON e.code=v.equipment_code ON CONFLICT DO NOTHING;
INSERT INTO resolution_templates(code,name,body,sort_order) VALUES
 ('CHECKED','정상작동 확인','정상작동 확인',10),('DRIVER','드라이버 재설치','드라이버 재설치',20),('PART','부품 교체','부품 교체',30),
 ('CABLE','케이블 재연결','케이블 재연결',40),('CONFIG','환경설정 변경','환경설정 변경',50),('OUTSOURCE','외부 업체 수리의뢰','외부 업체 수리의뢰',60) ON CONFLICT DO NOTHING;
INSERT INTO system_settings(key,value,locked) VALUES
 ('time_zone','"Asia/Seoul"'::jsonb,true),('notification_poll_seconds','30'::jsonb,true),
 ('reminder_minutes','null'::jsonb,false),('long_pending_days','null'::jsonb,false),('maintenance_banner','""'::jsonb,false) ON CONFLICT DO NOTHING;
