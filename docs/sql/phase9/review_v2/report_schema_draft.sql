-- 9-C/9-D isolated TEST review only. NOT an application migration.
DO $$ BEGIN IF (SELECT name FROM app_environment WHERE singleton) IS DISTINCT FROM 'TEST'
 OR current_setting('oncare.phase9_review',true) IS DISTINCT FROM 'ISOLATED_DESIGN_ONLY'
 THEN RAISE EXCEPTION 'Isolated TEST design review only'; END IF; END $$;
CREATE TABLE management_reports(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),report_type text NOT NULL CHECK(report_type IN('DAILY','WEEKLY','MONTHLY','ANNUAL')),
 period_from date NOT NULL,period_to date NOT NULL CHECK(period_to>=period_from),scope_hash char(64) NOT NULL,
 current_version_id uuid,confirmed_version_id uuid,created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(report_type,period_from,period_to,scope_hash)
);
CREATE TABLE management_report_versions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),report_id uuid NOT NULL REFERENCES management_reports(id),
 version_no integer NOT NULL CHECK(version_no>0),status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN('DRAFT','READY','CONFIRMED')),
 previous_version_id uuid REFERENCES management_report_versions(id),correction_reason varchar(1000),
 content_json jsonb NOT NULL CHECK(jsonb_typeof(content_json)='object'),metric_definition_version varchar(40) NOT NULL,
 template_version varchar(40) NOT NULL,as_of timestamptz NOT NULL,known_at timestamptz NOT NULL,created_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),confirmed_by uuid REFERENCES users(id),confirmed_at timestamptz,
 version integer NOT NULL DEFAULT 1,UNIQUE(report_id,version_no),UNIQUE(id,report_id),
 CHECK(status<>'CONFIRMED' OR(confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)),
 CHECK(version_no=1 OR(previous_version_id IS NOT NULL AND length(btrim(correction_reason))>0))
);
ALTER TABLE management_reports ADD FOREIGN KEY(current_version_id,id) REFERENCES management_report_versions(id,report_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE management_reports ADD FOREIGN KEY(confirmed_version_id,id) REFERENCES management_report_versions(id,report_id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE management_report_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,report_id uuid NOT NULL REFERENCES management_reports(id),
 report_version_id uuid NOT NULL REFERENCES management_report_versions(id),action varchar(48) NOT NULL,reason varchar(1000) NOT NULL DEFAULT '',
 actor_id uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION phase9_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' AND NEW.status<>'DRAFT' THEN RAISE EXCEPTION 'New report version must start as draft' USING ERRCODE='23514';END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status='CONFIRMED' OR NEW.report_id<>OLD.report_id OR NEW.version_no<>OLD.version_no OR NEW.previous_version_id IS DISTINCT FROM OLD.previous_version_id THEN RAISE EXCEPTION 'Confirmed report/version identity immutable' USING ERRCODE='23514';END IF;
  IF OLD.status='DRAFT' AND NEW.status='CONFIRMED' THEN RAISE EXCEPTION 'Ready review required' USING ERRCODE='23514';END IF;
  NEW.version:=OLD.version+1;
 END IF;
 IF NEW.status='CONFIRMED' AND NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.confirmed_by AND active AND user_type='ADMIN') THEN RAISE EXCEPTION 'Administrator confirmation required' USING ERRCODE='23514';END IF;
 IF NEW.version_no>1 AND NOT EXISTS(SELECT 1 FROM management_report_versions p WHERE p.id=NEW.previous_version_id AND p.report_id=NEW.report_id AND p.status='CONFIRMED' AND p.version_no<NEW.version_no) THEN RAISE EXCEPTION 'Valid previous confirmed version required' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER phase9_version_guard BEFORE INSERT OR UPDATE ON management_report_versions FOR EACH ROW EXECUTE FUNCTION phase9_version_guard();
CREATE TRIGGER phase9_reports_no_delete BEFORE DELETE ON management_reports FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE TRIGGER phase9_versions_no_delete BEFORE DELETE ON management_report_versions FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE TRIGGER phase9_events_no_delete BEFORE DELETE ON management_report_events FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE TRIGGER phase9_events_no_update BEFORE UPDATE ON management_report_events FOR EACH ROW EXECUTE FUNCTION prevent_audit_update();
CREATE FUNCTION phase9_header_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.report_type<>OLD.report_type OR NEW.period_from<>OLD.period_from OR NEW.period_to<>OLD.period_to OR NEW.scope_hash<>OLD.scope_hash OR NEW.created_by<>OLD.created_by THEN RAISE EXCEPTION 'Report period and scope identity immutable' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER phase9_header_guard BEFORE UPDATE ON management_reports FOR EACH ROW EXECUTE FUNCTION phase9_header_guard();
CREATE FUNCTION phase9_confirmed_pointer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.confirmed_version_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM management_report_versions v WHERE v.id=NEW.confirmed_version_id AND v.report_id=NEW.id AND v.status='CONFIRMED') THEN RAISE EXCEPTION 'Confirmed pointer must reference confirmed version' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER phase9_confirmed_pointer AFTER INSERT OR UPDATE ON management_reports DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION phase9_confirmed_pointer_guard();

