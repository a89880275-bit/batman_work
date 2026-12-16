-- 2단계: 동일 업무는 복사하지 않고 상태와 추가 이력으로 관리합니다.
CREATE SEQUENCE repair_number_seq;
CREATE TABLE repair_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 repair_no text NOT NULL UNIQUE DEFAULT ('OC-' || lpad(nextval('repair_number_seq')::text,10,'0')),
 request_source text NOT NULL CHECK(request_source IN ('PHONE','DIRECT','WEB')),
 registration_type text NOT NULL CHECK(registration_type IN ('NORMAL','QUICK_COMPLETE')),
 department_id uuid NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
 requester_name varchar(100) NOT NULL DEFAULT '',
 work_type_id uuid NOT NULL REFERENCES work_types(id) ON DELETE RESTRICT,
 equipment_type_id uuid NOT NULL REFERENCES equipment_types(id) ON DELETE RESTRICT,
 equipment_location varchar(200) NOT NULL DEFAULT '', manufacturer varchar(100) NOT NULL DEFAULT '',
 model_name varchar(100) NOT NULL DEFAULT '', asset_no varchar(100) NOT NULL DEFAULT '',
 symptom varchar(3000) NOT NULL CHECK(length(btrim(symptom))>0), resolution varchar(5000) NOT NULL DEFAULT '',
 status text NOT NULL REFERENCES work_statuses(code), detail_status_id uuid REFERENCES progress_codes(id) ON DELETE RESTRICT,
 cost_type text NOT NULL DEFAULT 'UNKNOWN' CHECK(cost_type IN ('UNKNOWN','PAID','FREE')),
 assigned_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
 requested_at timestamptz NOT NULL, accepted_at timestamptz, started_at timestamptz,
 completed_at timestamptz, completed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
 cancelled_at timestamptz, cancelled_by uuid REFERENCES users(id) ON DELETE RESTRICT, cancel_reason varchar(1000),
 reopen_count integer NOT NULL DEFAULT 0, remarks varchar(2000) NOT NULL DEFAULT '',
 created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, updated_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1,
 CHECK(completed_at IS NULL OR completed_at>=requested_at),
 CHECK(status<>'COMPLETED' OR (completed_at IS NOT NULL AND completed_by IS NOT NULL AND length(btrim(resolution))>0)),
 CHECK(status<>'CANCELLED' OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND length(btrim(cancel_reason))>0)),
 CHECK(status NOT IN ('COMPLETED','CANCELLED') OR detail_status_id IS NULL)
);
CREATE TABLE repair_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, repair_id uuid NOT NULL REFERENCES repair_requests(id) ON DELETE RESTRICT,
 action_type varchar(32) NOT NULL, previous_status text, new_status text NOT NULL,
 previous_assigned_user_id uuid REFERENCES users(id), new_assigned_user_id uuid REFERENCES users(id),
 change_summary jsonb NOT NULL, work_note varchar(1000) NOT NULL DEFAULT '',
 snapshot jsonb NOT NULL, changed_by uuid NOT NULL REFERENCES users(id), changed_at timestamptz NOT NULL DEFAULT now()
);
-- 성공한 명령의 응답을 보존하여 네트워크 재시도가 같은 업무를 다시 만들지 않게 합니다.
CREATE TABLE repair_commands (
 actor_id uuid NOT NULL REFERENCES users(id), command_id uuid NOT NULL, payload_hash char(64) NOT NULL,
 response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor_id,command_id)
);
CREATE INDEX repair_requested ON repair_requests(requested_at DESC,id);
CREATE INDEX repair_completed ON repair_requests(completed_at DESC) WHERE status='COMPLETED';
CREATE INDEX repair_pending ON repair_requests(requested_at,id) WHERE status IN ('REQUESTED','ACCEPTED','IN_PROGRESS');
CREATE INDEX repair_department ON repair_requests(department_id,requested_at DESC);
CREATE INDEX repair_equipment ON repair_requests(equipment_type_id,requested_at DESC);
CREATE INDEX repair_assigned ON repair_requests(assigned_user_id,status);
CREATE INDEX repair_history_time ON repair_history(repair_id,changed_at,id);
CREATE TRIGGER repair_touch BEFORE UPDATE ON repair_requests FOR EACH ROW EXECUTE FUNCTION touch_foundation_row();
CREATE TRIGGER repair_no_delete BEFORE DELETE ON repair_requests FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE TRIGGER repair_history_no_delete BEFORE DELETE ON repair_history FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE TRIGGER repair_history_no_update BEFORE UPDATE ON repair_history FOR EACH ROW EXECUTE FUNCTION prevent_audit_update();
CREATE TRIGGER repair_commands_no_delete BEFORE DELETE ON repair_commands FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE TRIGGER repair_commands_no_update BEFORE UPDATE ON repair_commands FOR EACH ROW EXECUTE FUNCTION prevent_audit_update();
-- 지시서에서 승인된 개발 기준만 설정하며 기존 사용자 설정은 덮어쓰지 않습니다.
UPDATE system_settings SET value='7'::jsonb WHERE key='long_pending_days' AND value='null'::jsonb;
