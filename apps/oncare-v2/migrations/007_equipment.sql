-- 기존 숫자 코드·명칭·업무행은 보존하며 처리 유형을 연결합니다.
ALTER TABLE work_types ADD COLUMN operation_kind text NOT NULL DEFAULT 'OTHER' CHECK(operation_kind IN ('REPAIR','INSTALL','REPLACE','MOVE','COLLECT','EXTERNAL_REPAIR','LOAN','RETURN','INSPECTION','OTHER'));
UPDATE work_types SET operation_kind=CASE code WHEN '01' THEN 'REPAIR' WHEN '02' THEN 'REPLACE' WHEN '03' THEN 'INSTALL' WHEN '04' THEN 'MOVE' WHEN '07' THEN 'EXTERNAL_REPAIR' WHEN '09' THEN 'INSPECTION' ELSE 'OTHER' END;
INSERT INTO work_types(code,name,sort_order,operation_kind) VALUES ('COLLECT','장비 회수',110,'COLLECT'),('LOAN','대체 장비 지급',120,'LOAN'),('RETURN','대체 장비 반납',130,'RETURN') ON CONFLICT DO NOTHING;
CREATE TABLE vendors (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name varchar(100) NOT NULL CHECK(length(btrim(name))>0),category varchar(100) NOT NULL DEFAULT '',equipment_notes varchar(300) NOT NULL DEFAULT '',business_phone varchar(50) NOT NULL DEFAULT '',business_email varchar(150) NOT NULL DEFAULT '',active boolean NOT NULL DEFAULT true,notes varchar(1000) NOT NULL DEFAULT '',
 created_by uuid NOT NULL REFERENCES users(id),updated_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1
);
CREATE TABLE equipment_assets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),equipment_type_id uuid NOT NULL REFERENCES equipment_types(id),name varchar(100) NOT NULL CHECK(length(btrim(name))>0),manufacturer varchar(100) NOT NULL DEFAULT '',model_name varchar(100) NOT NULL DEFAULT '',serial_no varchar(100) NOT NULL DEFAULT '',asset_no varchar(100) NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'STANDBY' CHECK(status IN ('INSTALLED','STANDBY','UNDER_REPAIR','EXTERNAL_REPAIR','LOANED','COLLECTED','RETIRED')),department_id uuid REFERENCES departments(id),location varchar(200) NOT NULL DEFAULT '',installed_on date,warranty_until date,supplier_id uuid REFERENCES vendors(id),notes varchar(2000) NOT NULL DEFAULT '',is_test boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL REFERENCES users(id),updated_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1,
 CHECK((status IN ('INSTALLED','LOANED') AND department_id IS NOT NULL) OR (status NOT IN ('INSTALLED','LOANED') AND department_id IS NULL))
);
ALTER TABLE repair_requests ADD COLUMN equipment_asset_id uuid REFERENCES equipment_assets(id);
CREATE INDEX repair_asset ON repair_requests(equipment_asset_id,requested_at DESC);
CREATE TABLE equipment_jobs (
 repair_id uuid PRIMARY KEY REFERENCES repair_requests(id),kind text NOT NULL CHECK(kind IN ('INSTALL','REPLACE','MOVE','COLLECT','EXTERNAL_REPAIR','LOAN','RETURN','INSPECTION')),asset_id uuid REFERENCES equipment_assets(id),second_asset_id uuid REFERENCES equipment_assets(id),plan jsonb NOT NULL,applied_at timestamptz,
 CHECK(second_asset_id IS NULL OR asset_id IS NULL OR second_asset_id<>asset_id)
);
CREATE TABLE equipment_movements (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,asset_id uuid NOT NULL REFERENCES equipment_assets(id),repair_id uuid NOT NULL REFERENCES repair_requests(id),kind text NOT NULL,previous_status text NOT NULL,new_status text NOT NULL,from_department_id uuid REFERENCES departments(id),to_department_id uuid REFERENCES departments(id),from_location varchar(200) NOT NULL,to_location varchar(200) NOT NULL,effective_at timestamptz NOT NULL,changed_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE equipment_replacements (
 repair_id uuid PRIMARY KEY REFERENCES repair_requests(id),old_asset_id uuid REFERENCES equipment_assets(id),new_asset_id uuid NOT NULL REFERENCES equipment_assets(id),old_identity varchar(500) NOT NULL DEFAULT '',needs_verification boolean NOT NULL,reason varchar(1000) NOT NULL,disposition text NOT NULL CHECK(disposition IN ('COLLECTED','STANDBY','UNDER_REPAIR','EXTERNAL_REPAIR','REVIEW')),CHECK(old_asset_id IS NULL OR old_asset_id<>new_asset_id),CHECK(old_asset_id IS NOT NULL OR length(btrim(old_identity))>0)
);
CREATE SEQUENCE external_repair_number_seq;
CREATE TABLE external_repairs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),external_no text NOT NULL UNIQUE DEFAULT ('EX-'||lpad(nextval('external_repair_number_seq')::text,8,'0')),repair_id uuid NOT NULL UNIQUE REFERENCES repair_requests(id),asset_id uuid NOT NULL REFERENCES equipment_assets(id),vendor_id uuid NOT NULL REFERENCES vendors(id),
 status text NOT NULL DEFAULT 'REQUESTED' CHECK(status IN ('REQUESTED','SENT','DIAGNOSING','QUOTED','REPAIRING','REPAIR_COMPLETED','RECEIVED','CLOSED','UNREPAIRABLE','CANCELLED')),requested_on date NOT NULL,sent_on date,expected_on date,completed_on date,received_on date,expected_cost numeric(14,2) CHECK(expected_cost>=0),actual_cost numeric(14,2) CHECK(actual_cost>=0),warranty boolean NOT NULL DEFAULT false,result varchar(3000) NOT NULL DEFAULT '',notes varchar(2000) NOT NULL DEFAULT '',original_department_id uuid REFERENCES departments(id),original_location varchar(200) NOT NULL DEFAULT '',
 created_by uuid NOT NULL REFERENCES users(id),updated_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1,
 CHECK(sent_on IS NULL OR sent_on>=requested_on),CHECK(completed_on IS NULL OR completed_on>=COALESCE(sent_on,requested_on)),CHECK(received_on IS NULL OR received_on>=COALESCE(completed_on,sent_on,requested_on))
);
CREATE UNIQUE INDEX external_one_active ON external_repairs(asset_id) WHERE status NOT IN ('CLOSED','CANCELLED');
CREATE TABLE external_repair_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,external_id uuid NOT NULL REFERENCES external_repairs(id),previous_status text,new_status text NOT NULL,snapshot jsonb NOT NULL,changed_by uuid NOT NULL REFERENCES users(id),changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE equipment_loans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),issue_repair_id uuid NOT NULL UNIQUE REFERENCES repair_requests(id),return_repair_id uuid UNIQUE REFERENCES repair_requests(id),related_repair_id uuid REFERENCES repair_requests(id),faulty_asset_id uuid REFERENCES equipment_assets(id),asset_id uuid NOT NULL REFERENCES equipment_assets(id),department_id uuid NOT NULL REFERENCES departments(id),location varchar(200) NOT NULL DEFAULT '',issued_on date NOT NULL,due_on date,returned_on date,issued_by uuid NOT NULL REFERENCES users(id),returned_by uuid REFERENCES users(id),return_status text CHECK(return_status IN ('STANDBY','UNDER_REPAIR','COLLECTED')),notes varchar(2000) NOT NULL DEFAULT '',version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now(),created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(due_on IS NULL OR due_on>=issued_on),CHECK(returned_on IS NULL OR returned_on>=issued_on),CHECK(faulty_asset_id IS NULL OR faulty_asset_id<>asset_id),CHECK((returned_on IS NULL)=(return_repair_id IS NULL))
);
CREATE UNIQUE INDEX loan_one_active ON equipment_loans(asset_id) WHERE returned_on IS NULL;
CREATE TABLE equipment_inspections (
 repair_id uuid PRIMARY KEY REFERENCES repair_requests(id),asset_id uuid NOT NULL REFERENCES equipment_assets(id),inspection_type varchar(100) NOT NULL,result text NOT NULL CHECK(result IN ('NORMAL','RECHECK','REPAIR_NEEDED','REPLACE_REVIEW')),content varchar(3000) NOT NULL,followup_needed boolean NOT NULL DEFAULT false,followup_repair_id uuid UNIQUE REFERENCES repair_requests(id)
);
CREATE TABLE equipment_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,asset_id uuid NOT NULL REFERENCES equipment_assets(id),repair_id uuid REFERENCES repair_requests(id),action varchar(40) NOT NULL,effective_at timestamptz NOT NULL,before_value jsonb,after_value jsonb NOT NULL,changed_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX equipment_department ON equipment_assets(department_id,equipment_type_id,status);
CREATE INDEX equipment_identifiers ON equipment_assets(asset_no,serial_no);
CREATE INDEX equipment_history_asset ON equipment_history(asset_id,effective_at,id);
CREATE INDEX movements_asset ON equipment_movements(asset_id,effective_at,id);
CREATE INDEX external_state ON external_repairs(status,expected_on);
CREATE INDEX loans_due ON equipment_loans(due_on) WHERE returned_on IS NULL;
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['vendors','equipment_assets','external_repairs','equipment_loans'] LOOP
  EXECUTE format('CREATE TRIGGER touch_row BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_foundation_row()',tbl);
 END LOOP;
 FOREACH tbl IN ARRAY ARRAY['vendors','equipment_assets','equipment_jobs','equipment_movements','equipment_replacements','external_repairs','external_repair_history','equipment_loans','equipment_inspections','equipment_history'] LOOP
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete()',tbl);
 END LOOP;
 FOREACH tbl IN ARRAY ARRAY['equipment_movements','equipment_replacements','external_repair_history','equipment_history'] LOOP
  EXECUTE format('CREATE TRIGGER no_update BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_audit_update()',tbl);
 END LOOP;
END $$;
