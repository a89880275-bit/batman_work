-- 기존 수리업무를 재사용하며 현장에 공개할 정보는 별도 필드로 분리합니다.
ALTER TABLE repair_requests ADD COLUMN public_resolution varchar(2000) NOT NULL DEFAULT '';
ALTER TABLE repair_requests ADD COLUMN urgent boolean NOT NULL DEFAULT false;
ALTER TABLE repair_requests ADD COLUMN selfcare_result text CHECK(selfcare_result IN ('RESOLVED','UNRESOLVED','SKIPPED','NO_GUIDE'));
CREATE TABLE selfcare_guides (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), equipment_type_id uuid NOT NULL REFERENCES equipment_types(id),
 title varchar(150) NOT NULL CHECK(length(btrim(title))>0), symptom varchar(1000) NOT NULL,
 steps varchar(6000) NOT NULL CHECK(length(btrim(steps))>0), precautions varchar(2000) NOT NULL DEFAULT '',
 contact_when varchar(1000) NOT NULL DEFAULT '', sort_order integer NOT NULL DEFAULT 0 CHECK(sort_order BETWEEN 0 AND 100000),
 active boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1,
 created_by uuid NOT NULL REFERENCES users(id), updated_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE selfcare_guide_versions (
 guide_id uuid NOT NULL REFERENCES selfcare_guides(id), version integer NOT NULL,
 snapshot jsonb NOT NULL, created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(guide_id,version)
);
CREATE TABLE selfcare_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), department_id uuid NOT NULL REFERENCES departments(id),
 actor_id uuid NOT NULL REFERENCES users(id), equipment_type_id uuid NOT NULL REFERENCES equipment_types(id),
 guide_id uuid, guide_version integer, guide_snapshot jsonb,
 result text NOT NULL CHECK(result IN ('RESOLVED','UNRESOLVED','SKIPPED','NO_GUIDE')),
 reason varchar(1000) NOT NULL DEFAULT '', checked_at timestamptz NOT NULL DEFAULT now(),
 repair_id uuid UNIQUE REFERENCES repair_requests(id), linked_at timestamptz,
 FOREIGN KEY(guide_id,guide_version) REFERENCES selfcare_guide_versions(guide_id,version),
 CHECK((result='NO_GUIDE' AND guide_id IS NULL AND guide_version IS NULL AND guide_snapshot IS NULL) OR
 (result<>'NO_GUIDE' AND guide_id IS NOT NULL AND guide_version IS NOT NULL AND guide_snapshot IS NOT NULL)),
 CHECK(result<>'RESOLVED' OR repair_id IS NULL), CHECK((repair_id IS NULL)=(linked_at IS NULL))
);
CREATE TABLE portal_rate_windows (
 department_id uuid NOT NULL REFERENCES departments(id), operation text NOT NULL,
 window_start timestamptz NOT NULL, requests integer NOT NULL CHECK(requests>0), PRIMARY KEY(department_id,operation)
);
CREATE INDEX guides_equipment ON selfcare_guides(equipment_type_id,active,sort_order,id);
CREATE INDEX selfcare_department ON selfcare_logs(department_id,checked_at DESC);
CREATE INDEX portal_repairs ON repair_requests(department_id,requested_at DESC) WHERE request_source='WEB';
CREATE INDEX pending_web ON repair_requests(requested_at,id) WHERE request_source='WEB' AND status='REQUESTED';
CREATE TRIGGER guides_touch BEFORE UPDATE ON selfcare_guides FOR EACH ROW EXECUTE FUNCTION touch_foundation_row();
CREATE TRIGGER guides_no_delete BEFORE DELETE ON selfcare_guides FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE TRIGGER guide_versions_no_update BEFORE UPDATE ON selfcare_guide_versions FOR EACH ROW EXECUTE FUNCTION prevent_audit_update();
CREATE TRIGGER guide_versions_no_delete BEFORE DELETE ON selfcare_guide_versions FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE TRIGGER selfcare_no_delete BEFORE DELETE ON selfcare_logs FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete();
CREATE FUNCTION protect_selfcare_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.repair_id IS NOT NULL OR NEW.repair_id IS NULL OR NEW.linked_at IS NULL OR
 (to_jsonb(NEW)-'repair_id'-'linked_at') IS DISTINCT FROM (to_jsonb(OLD)-'repair_id'-'linked_at') THEN
 RAISE EXCEPTION 'Selfcare evidence is immutable' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER selfcare_link_once BEFORE UPDATE ON selfcare_logs FOR EACH ROW EXECUTE FUNCTION protect_selfcare_log();
