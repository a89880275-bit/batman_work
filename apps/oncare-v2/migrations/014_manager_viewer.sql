ALTER TABLE roles DROP CONSTRAINT roles_code_check;
ALTER TABLE roles ADD CONSTRAINT roles_code_check CHECK (code IN ('DEPARTMENT','TECHNICIAN','ADMIN','MANAGER_VIEWER'));
INSERT INTO roles(code,name) VALUES ('MANAGER_VIEWER','팀장·임원');
ALTER TABLE users ADD COLUMN is_assignable boolean NOT NULL DEFAULT false,
  ADD COLUMN receives_new_repair_alerts boolean NOT NULL DEFAULT false;
UPDATE users SET is_assignable=true,receives_new_repair_alerts=true WHERE user_type IN ('ADMIN','TECHNICIAN');
ALTER TABLE users ALTER COLUMN is_assignable DROP DEFAULT,
  ALTER COLUMN receives_new_repair_alerts DROP DEFAULT;
CREATE FUNCTION set_new_user_operational_flags() RETURNS trigger LANGUAGE plpgsql AS $oncare$
BEGIN
  NEW.is_assignable := COALESCE(NEW.is_assignable,NEW.user_type IN ('ADMIN','TECHNICIAN'));
  NEW.receives_new_repair_alerts := COALESCE(NEW.receives_new_repair_alerts,NEW.user_type IN ('ADMIN','TECHNICIAN'));
  RETURN NEW;
END;
$oncare$;
CREATE TRIGGER set_new_user_operational_flags BEFORE INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION set_new_user_operational_flags();
ALTER TABLE users ADD CONSTRAINT users_operational_flags_role_check
  CHECK (user_type IN ('ADMIN','TECHNICIAN') OR (NOT is_assignable AND NOT receives_new_repair_alerts));
