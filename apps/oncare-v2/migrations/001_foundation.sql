-- 1단계 공통 기반만 생성합니다. 수리·구매·재고 업무 테이블은 만들지 않습니다.
CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(48) NOT NULL UNIQUE,
  name varchar(100) NOT NULL CHECK (length(btrim(name)) > 0),
  category varchar(32) NOT NULL CHECK (category IN ('WARD','OUTPATIENT','CLINICAL_SUPPORT','ADMINISTRATION','OTHER')),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100000),
  active boolean NOT NULL DEFAULT true, notes varchar(500) NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 1,
  created_by uuid, updated_by uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,47}$')
);
CREATE TABLE roles (code varchar(16) PRIMARY KEY CHECK (code IN ('DEPARTMENT','TECHNICIAN','ADMIN')), name varchar(50) NOT NULL);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), login_id varchar(64) NOT NULL UNIQUE,
  display_name varchar(100) NOT NULL CHECK (length(btrim(display_name)) > 0),
  user_type varchar(16) NOT NULL REFERENCES roles(code), department_id uuid REFERENCES departments(id) ON DELETE RESTRICT,
  password_hash text NOT NULL, must_change_password boolean NOT NULL DEFAULT true, active boolean NOT NULL DEFAULT true,
  credential_version integer NOT NULL DEFAULT 1, last_login_at timestamptz,
  version integer NOT NULL DEFAULT 1, created_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id,user_type), CHECK (login_id ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  CHECK (user_type <> 'DEPARTMENT' OR department_id IS NOT NULL)
);
ALTER TABLE departments ADD FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE departments ADD FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE RESTRICT;
CREATE TABLE user_roles (
  user_id uuid PRIMARY KEY, role_code varchar(16) NOT NULL REFERENCES roles(code),
  FOREIGN KEY (user_id,role_code) REFERENCES users(id,user_type) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE auth_sessions (
  token_hash char(64) PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  credential_version integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX auth_sessions_user ON auth_sessions(user_id) WHERE revoked_at IS NULL;
CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);
CREATE TABLE login_throttles (
  key_hash char(64) PRIMARY KEY, failures integer NOT NULL DEFAULT 0 CHECK (failures >= 0),
  locked_until timestamptz, updated_at timestamptz NOT NULL DEFAULT now()
);
-- 마지막 관리자 변경을 모든 서버 인스턴스에서 동일하게 직렬화합니다.
CREATE TABLE security_mutex (key varchar(64) PRIMARY KEY);
INSERT INTO security_mutex(key) VALUES ('admin-membership');

CREATE TABLE work_statuses (
  code varchar(24) PRIMARY KEY CHECK (code IN ('REQUESTED','ACCEPTED','IN_PROGRESS','COMPLETED','CANCELLED')),
  name varchar(30) NOT NULL, sort_order integer NOT NULL
);
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['work_types','equipment_types','progress_codes'] LOOP
    EXECUTE format('CREATE TABLE %I (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(48) NOT NULL UNIQUE CHECK (code ~ ''^[A-Z0-9][A-Z0-9_-]{0,47}$''),
      name varchar(100) NOT NULL CHECK (length(btrim(name)) > 0), icon_id varchar(32),
      sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100000), active boolean NOT NULL DEFAULT true,
      notes varchar(500) NOT NULL DEFAULT '''', version integer NOT NULL DEFAULT 1,
      created_by uuid REFERENCES users(id) ON DELETE RESTRICT, updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())', tbl);
  END LOOP;
  FOREACH tbl IN ARRAY ARRAY['symptom_templates','resolution_templates'] LOOP
    EXECUTE format('CREATE TABLE %I (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(48) NOT NULL UNIQUE CHECK (code ~ ''^[A-Z0-9][A-Z0-9_-]{0,47}$''),
      name varchar(100) NOT NULL CHECK (length(btrim(name)) > 0), body varchar(1000) NOT NULL CHECK (length(btrim(body)) > 0),
      equipment_type_id uuid REFERENCES equipment_types(id) ON DELETE RESTRICT,
      sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 100000), active boolean NOT NULL DEFAULT true,
      notes varchar(500) NOT NULL DEFAULT '''', version integer NOT NULL DEFAULT 1,
      created_by uuid REFERENCES users(id) ON DELETE RESTRICT, updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())', tbl);
  END LOOP;
END $$;
CREATE TABLE system_settings (
  key varchar(64) PRIMARY KEY, value jsonb NOT NULL, locked boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1, updated_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  action varchar(64) NOT NULL, target_type varchar(48) NOT NULL, target_id varchar(100),
  before_value jsonb, after_value jsonb, result varchar(16) NOT NULL CHECK (result IN ('SUCCESS','FAILURE')),
  correlation_id uuid NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_time ON audit_logs(occurred_at DESC,id DESC);
CREATE INDEX audit_logs_actor ON audit_logs(actor_id,occurred_at DESC);
CREATE INDEX departments_list ON departments(active,sort_order,name);
CREATE INDEX users_department ON users(department_id,active);
CREATE INDEX symptom_templates_equipment ON symptom_templates(equipment_type_id,active,sort_order);
CREATE INDEX resolution_templates_equipment ON resolution_templates(equipment_type_id,active,sort_order);

CREATE FUNCTION touch_foundation_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); NEW.version = OLD.version + 1; RETURN NEW; END $$;
DO $$ DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['departments','users','work_types','equipment_types','progress_codes','symptom_templates','resolution_templates','system_settings'] LOOP
    EXECUTE format('CREATE TRIGGER touch_row BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_foundation_row()',tbl);
  END LOOP;
END $$;
CREATE FUNCTION prevent_foundation_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Physical deletion is not supported' USING ERRCODE = '42501'; END $$;
DO $$ DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['users','departments','roles','work_statuses','work_types','equipment_types','progress_codes','symptom_templates','resolution_templates','system_settings','audit_logs'] LOOP
    EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete()',tbl);
  END LOOP;
END $$;
CREATE FUNCTION prevent_audit_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Audit is append-only' USING ERRCODE = '42501'; END $$;
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_audit_update();
CREATE TRIGGER status_no_update BEFORE UPDATE ON work_statuses FOR EACH ROW EXECUTE FUNCTION prevent_audit_update();
