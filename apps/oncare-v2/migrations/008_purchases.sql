-- 6단계 사용자 승인: LOCAL/TEST 개발 환경에서만 비파괴 확장합니다.
DO $$ BEGIN IF (SELECT name FROM app_environment WHERE singleton) NOT IN ('LOCAL','TEST') THEN RAISE EXCEPTION 'Development database required'; END IF; END $$;
ALTER TABLE vendors ADD COLUMN business_no varchar(10) NOT NULL DEFAULT '' CHECK(business_no='' OR business_no ~ '^[0-9]{10}$');
ALTER TABLE vendors ADD COLUMN business_address varchar(500) NOT NULL DEFAULT '';
ALTER TABLE vendors ADD COLUMN vendor_kind text NOT NULL DEFAULT 'UNCLASSIFIED' CHECK(vendor_kind IN ('UNCLASSIFIED','SUPPLIER','REPAIR','BOTH'));
-- 기존 업체의 분류·코드·이름을 자동으로 변경하지 않습니다.
CREATE SEQUENCE purchase_document_number_seq;
CREATE SEQUENCE goods_receipt_number_seq;
CREATE TABLE item_master (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code varchar(48) NOT NULL UNIQUE CHECK(code ~ '^[A-Z0-9][A-Z0-9_-]{0,47}$'),
 item_class text NOT NULL CHECK(item_class IN ('EQUIPMENT','TONER','PART','CONSUMABLE','OTHER')),equipment_type_id uuid REFERENCES equipment_types(id),
 name varchar(200) NOT NULL CHECK(length(btrim(name))>0),manufacturer varchar(100) NOT NULL DEFAULT '',model_name varchar(100) NOT NULL DEFAULT '',specification varchar(500) NOT NULL DEFAULT '',unit varchar(24) NOT NULL,
 management_mode text NOT NULL CHECK(management_mode IN ('INDIVIDUAL','QUANTITY','NON_STOCK')),inventory_enabled boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true,notes varchar(1000) NOT NULL DEFAULT '',created_by uuid NOT NULL REFERENCES users(id),updated_by uuid NOT NULL REFERENCES users(id),version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(item_class<>'EQUIPMENT' OR equipment_type_id IS NOT NULL),CHECK(management_mode<>'NON_STOCK' OR NOT inventory_enabled)
);
CREATE TABLE purchase_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),document_no text NOT NULL UNIQUE DEFAULT ('PD-'||lpad(nextval('purchase_document_number_seq')::text,10,'0')),
 supplier_document_no varchar(100),vendor_id uuid REFERENCES vendors(id),vendor_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,source_supplier jsonb NOT NULL DEFAULT '{}'::jsonb,
 ordered_on date,delivered_on date,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','NEEDS_REVIEW','REGISTERED','CANCELLED')),
 declared_quantity numeric(18,3),declared_supply numeric(18,2),declared_vat numeric(18,2),declared_total numeric(18,2),source_row_count integer CHECK(source_row_count BETWEEN 0 AND 500),
 parser_profile varchar(80),parser_version varchar(40),review_notes varchar(2000) NOT NULL DEFAULT '',notes varchar(2000) NOT NULL DEFAULT '',
 registered_at timestamptz,registered_by uuid REFERENCES users(id),cancelled_at timestamptz,cancelled_by uuid REFERENCES users(id),cancel_reason varchar(1000),
 is_test boolean NOT NULL DEFAULT false,created_by uuid NOT NULL REFERENCES users(id),updated_by uuid NOT NULL REFERENCES users(id),version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(status<>'REGISTERED' OR (vendor_id IS NOT NULL AND delivered_on IS NOT NULL AND registered_at IS NOT NULL AND registered_by IS NOT NULL)),
 CHECK(status<>'CANCELLED' OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND length(btrim(cancel_reason))>0))
);
CREATE TABLE purchase_document_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),document_id uuid NOT NULL REFERENCES purchase_documents(id),source_sequence integer NOT NULL CHECK(source_sequence>0),display_order integer NOT NULL CHECK(display_order>0),
 item_id uuid REFERENCES item_master(id),original_name varchar(500) NOT NULL DEFAULT '',original_specification varchar(500) NOT NULL DEFAULT '',source_values jsonb NOT NULL DEFAULT '{}'::jsonb,source_bbox jsonb,
 original_department varchar(300) NOT NULL DEFAULT '',department_id uuid REFERENCES departments(id),allocation_mode text NOT NULL DEFAULT 'UNMAPPED' CHECK(allocation_mode IN ('UNMAPPED','DEPARTMENT','GENERAL_STOCK')),planned_location varchar(200) NOT NULL DEFAULT '',
 quantity numeric(18,3) CHECK(quantity>0),unit varchar(24),unit_price numeric(18,4) CHECK(unit_price>=0),supply_amount numeric(18,2) CHECK(supply_amount>=0),vat_amount numeric(18,2) CHECK(vat_amount>=0),total_amount numeric(18,2) CHECK(total_amount>=0),
 price_basis text NOT NULL DEFAULT 'EXCLUSIVE' CHECK(price_basis IN ('EXCLUSIVE','INCLUSIVE','MANUAL')),tax_treatment text NOT NULL DEFAULT 'TAXABLE' CHECK(tax_treatment IN ('TAXABLE','EXEMPT','ZERO_RATE','CUSTOM')),
 management_mode text CHECK(management_mode IN ('INDIVIDUAL','QUANTITY','NON_STOCK')),equipment_type_id uuid REFERENCES equipment_types(id),inventory_enabled boolean NOT NULL DEFAULT false,item_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
 reviewed boolean NOT NULL DEFAULT false,removed boolean NOT NULL DEFAULT false,notes varchar(2000) NOT NULL DEFAULT '',
 UNIQUE(document_id,source_sequence),UNIQUE(id,document_id),
 CHECK(allocation_mode<>'DEPARTMENT' OR department_id IS NOT NULL),CHECK(allocation_mode<>'GENERAL_STOCK' OR department_id IS NULL),
 CHECK(management_mode<>'INDIVIDUAL' OR (quantity=trunc(quantity) AND equipment_type_id IS NOT NULL)),
 CHECK(total_amount IS NULL OR supply_amount IS NULL OR vat_amount IS NULL OR total_amount=supply_amount+vat_amount)
);
-- 동일 item_id 반복행에 UNIQUE를 걸지 않습니다. 원본 순번은 유지합니다.
CREATE TABLE purchase_attachments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),document_id uuid NOT NULL REFERENCES purchase_documents(id),original_filename varchar(255) NOT NULL,size_bytes integer NOT NULL CHECK(size_bytes>0 AND size_bytes<=4194304),mime_type text NOT NULL CHECK(mime_type='application/pdf'),sha256 char(64) NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 storage_backend text NOT NULL DEFAULT 'LOCAL_PRIVATE' CHECK(storage_backend='LOCAL_PRIVATE'),storage_key varchar(200) NOT NULL UNIQUE,
 scan_status text NOT NULL CHECK(scan_status IN ('PENDING','CLEAN','REJECTED','OFFLINE_REVIEW')),created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(document_id,sha256)
);
CREATE TABLE goods_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),receipt_no text NOT NULL UNIQUE DEFAULT ('GR-'||lpad(nextval('goods_receipt_number_seq')::text,10,'0')),
 document_id uuid NOT NULL REFERENCES purchase_documents(id),kind text NOT NULL DEFAULT 'INITIAL' CHECK(kind IN ('INITIAL','EXCHANGE')),received_on date NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','CONFIRMED','CANCELLED')),inspection_notes varchar(2000) NOT NULL DEFAULT '',notes varchar(2000) NOT NULL DEFAULT '',
 confirmed_at timestamptz,confirmed_by uuid REFERENCES users(id),cancelled_at timestamptz,cancelled_by uuid REFERENCES users(id),cancel_reason varchar(1000),created_by uuid NOT NULL REFERENCES users(id),updated_by uuid NOT NULL REFERENCES users(id),version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,document_id,kind),CHECK(status<>'CONFIRMED' OR (confirmed_at IS NOT NULL AND confirmed_by IS NOT NULL)),CHECK(status<>'CANCELLED' OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND length(btrim(cancel_reason))>0))
);
CREATE TABLE goods_receipt_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),receipt_id uuid NOT NULL,document_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('INITIAL','EXCHANGE')),document_item_id uuid NOT NULL,
 received_quantity numeric(18,3) NOT NULL CHECK(received_quantity>0),bad_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(bad_quantity>=0 AND bad_quantity<=received_quantity),
 good_quantity numeric(18,3) GENERATED ALWAYS AS(received_quantity-bad_quantity) STORED,exchange_dispatch_id uuid,
 storage_location varchar(200) NOT NULL DEFAULT '',serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(serial_numbers)='array'),inspection_notes varchar(2000) NOT NULL DEFAULT '',
 UNIQUE(id,document_id,document_item_id),FOREIGN KEY(receipt_id,document_id,kind) REFERENCES goods_receipts(id,document_id,kind),FOREIGN KEY(document_item_id,document_id) REFERENCES purchase_document_items(id,document_id),
 CHECK((kind='INITIAL' AND exchange_dispatch_id IS NULL) OR (kind='EXCHANGE' AND exchange_dispatch_id IS NOT NULL))
);
CREATE TABLE goods_receipt_defects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),document_id uuid NOT NULL,document_item_id uuid NOT NULL,receipt_item_id uuid NOT NULL UNIQUE,
 defect_on date NOT NULL,quantity numeric(18,3) NOT NULL CHECK(quantity>0),reason varchar(2000) NOT NULL CHECK(length(btrim(reason))>0),serial_numbers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(serial_numbers)='array'),evidence_note varchar(1000) NOT NULL DEFAULT '',
 created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(id,document_id,document_item_id),FOREIGN KEY(receipt_item_id,document_id,document_item_id) REFERENCES goods_receipt_items(id,document_id,document_item_id)
);
CREATE TABLE goods_defect_dispatches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),defect_id uuid NOT NULL,document_id uuid NOT NULL,document_item_id uuid NOT NULL,quantity numeric(18,3) NOT NULL CHECK(quantity>0),shipped_on date NOT NULL,
 status text NOT NULL DEFAULT 'DISPATCHED' CHECK(status IN ('DISPATCHED','CANCELLED')),evidence_note varchar(1000) NOT NULL DEFAULT '',notes varchar(2000) NOT NULL DEFAULT '',
 cancelled_at timestamptz,cancelled_by uuid REFERENCES users(id),cancel_reason varchar(1000),created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,document_id,document_item_id),FOREIGN KEY(defect_id,document_id,document_item_id) REFERENCES goods_receipt_defects(id,document_id,document_item_id),
 CHECK(status<>'CANCELLED' OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND length(btrim(cancel_reason))>0))
);
ALTER TABLE goods_receipt_items ADD FOREIGN KEY(exchange_dispatch_id,document_id,document_item_id) REFERENCES goods_defect_dispatches(id,document_id,document_item_id);
CREATE TABLE purchase_asset_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),document_id uuid NOT NULL,document_item_id uuid NOT NULL,receipt_item_id uuid NOT NULL,asset_id uuid NOT NULL UNIQUE REFERENCES equipment_assets(id),unit_index integer NOT NULL CHECK(unit_index>0),created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(receipt_item_id,unit_index),FOREIGN KEY(receipt_item_id,document_id,document_item_id) REFERENCES goods_receipt_items(id,document_id,document_item_id)
);
CREATE TABLE purchase_document_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,document_id uuid NOT NULL REFERENCES purchase_documents(id),receipt_id uuid REFERENCES goods_receipts(id),action varchar(48) NOT NULL,
 before_value jsonb,after_value jsonb NOT NULL,note varchar(2000) NOT NULL DEFAULT '',actor_id uuid NOT NULL REFERENCES users(id),occurred_at timestamptz NOT NULL DEFAULT now(),correlation_id uuid NOT NULL
);

CREATE VIEW purchase_line_receipt_totals AS
 WITH received AS(
  SELECT i.document_item_id,sum(i.received_quantity) FILTER(WHERE i.kind='INITIAL') initial_received,sum(i.received_quantity) FILTER(WHERE i.kind='EXCHANGE') exchange_received,
   sum(i.good_quantity) good_received,sum(i.bad_quantity) bad_occurrences
  FROM goods_receipt_items i JOIN goods_receipts r ON r.id=i.receipt_id WHERE r.status='CONFIRMED' GROUP BY i.document_item_id
 ), dispatched AS(
  SELECT d.document_item_id,sum(d.quantity) dispatched FROM goods_defect_dispatches d JOIN goods_receipt_defects f ON f.id=d.defect_id JOIN goods_receipt_items i ON i.id=f.receipt_item_id JOIN goods_receipts r ON r.id=i.receipt_id
  WHERE d.status='DISPATCHED' AND r.status='CONFIRMED' GROUP BY d.document_item_id
 )
 SELECT l.id document_item_id,l.document_id,l.quantity ordered_quantity,COALESCE(r.initial_received,0) initial_received,COALESCE(r.exchange_received,0) exchange_received,
  COALESCE(r.initial_received,0)+COALESCE(r.exchange_received,0) cumulative_physical_received,COALESCE(r.good_received,0) good_received,COALESCE(r.bad_occurrences,0) bad_occurrences,
  l.quantity-COALESCE(r.initial_received,0) ordinary_undelivered,COALESCE(r.initial_received,0)-COALESCE(r.good_received,0) exchange_waiting,
  COALESCE(r.bad_occurrences,0)-COALESCE(d.dispatched,0) bad_waiting_dispatch,COALESCE(d.dispatched,0)-COALESCE(r.exchange_received,0) dispatched_waiting_exchange,
  l.quantity-COALESCE(r.good_received,0) normal_outstanding
 FROM purchase_document_items l LEFT JOIN received r ON r.document_item_id=l.id LEFT JOIN dispatched d ON d.document_item_id=l.id WHERE NOT l.removed;

-- 집계의 cross-row 무결성 검토안. 실제 API도 같은 문서행을 먼저 잠가야 합니다.
CREATE FUNCTION phase6_validate_quantities() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE doc uuid;
BEGIN
 doc:=NEW.document_id;
 PERFORM 1 FROM purchase_documents WHERE id=doc FOR UPDATE;
 IF EXISTS(SELECT 1 FROM purchase_line_receipt_totals WHERE document_id=doc AND
  (initial_received>ordered_quantity OR good_received>ordered_quantity OR good_received>initial_received OR bad_waiting_dispatch<0 OR dispatched_waiting_exchange<0))
 THEN RAISE EXCEPTION 'Receipt quantities exceed valid entitlement' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM goods_receipt_defects f JOIN goods_receipt_items i ON i.id=f.receipt_item_id JOIN goods_receipts r ON r.id=i.receipt_id
  WHERE f.document_id=doc AND (f.quantity<>i.bad_quantity OR f.defect_on<>r.received_on OR
   (r.status<>'CONFIRMED' AND EXISTS(SELECT 1 FROM goods_defect_dispatches d WHERE d.defect_id=f.id AND d.status='DISPATCHED'))))
 THEN RAISE EXCEPTION 'Invalid defect origin or active dispatch' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM goods_receipt_items i JOIN goods_receipts r ON r.id=i.receipt_id WHERE i.document_id=doc AND r.status='CONFIRMED' AND i.bad_quantity>0
  AND NOT EXISTS(SELECT 1 FROM goods_receipt_defects f WHERE f.receipt_item_id=i.id AND f.quantity=i.bad_quantity))
 THEN RAISE EXCEPTION 'Defect details required' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM goods_defect_dispatches d JOIN goods_receipt_defects f ON f.id=d.defect_id WHERE d.document_id=doc AND d.status='DISPATCHED' AND
  (d.shipped_on<f.defect_on OR (SELECT COALESCE(sum(x.quantity),0) FROM goods_defect_dispatches x WHERE x.defect_id=f.id AND x.status='DISPATCHED')>f.quantity))
 THEN RAISE EXCEPTION 'Defect dispatch exceeds origin' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM goods_defect_dispatches d WHERE d.document_id=doc AND
  (SELECT COALESCE(sum(i.received_quantity),0) FROM goods_receipt_items i JOIN goods_receipts r ON r.id=i.receipt_id WHERE i.exchange_dispatch_id=d.id AND r.status='CONFIRMED')>
   CASE WHEN d.status='DISPATCHED' THEN d.quantity ELSE 0 END)
 THEN RAISE EXCEPTION 'Exchange receipt exceeds dispatch' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM goods_receipt_items i JOIN goods_receipts r ON r.id=i.receipt_id JOIN purchase_document_items l ON l.id=i.document_item_id JOIN purchase_documents p ON p.id=l.document_id
  LEFT JOIN goods_defect_dispatches d ON d.id=i.exchange_dispatch_id WHERE i.document_id=doc AND r.status='CONFIRMED' AND
   (p.status<>'REGISTERED' OR l.removed OR (l.management_mode='INDIVIDUAL' AND (i.received_quantity<>trunc(i.received_quantity) OR i.bad_quantity<>trunc(i.bad_quantity))) OR (i.kind='EXCHANGE' AND r.received_on<d.shipped_on)))
 THEN RAISE EXCEPTION 'Receipt source/date invalid' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM purchase_asset_links a JOIN goods_receipt_items i ON i.id=a.receipt_item_id JOIN goods_receipts r ON r.id=i.receipt_id JOIN purchase_document_items l ON l.id=i.document_item_id JOIN equipment_assets e ON e.id=a.asset_id
  WHERE a.document_id=doc AND (r.status<>'CONFIRMED' OR l.management_mode<>'INDIVIDUAL' OR a.unit_index>i.good_quantity OR e.equipment_type_id<>l.equipment_type_id))
 THEN RAISE EXCEPTION 'Asset link exceeds confirmed good units' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['purchase_document_items','goods_receipts','goods_receipt_items','goods_receipt_defects','goods_defect_dispatches','purchase_asset_links'] LOOP
  EXECUTE format('CREATE CONSTRAINT TRIGGER quantity_consistency AFTER INSERT OR UPDATE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION phase6_validate_quantities()',t);
 END LOOP;
END $$;

CREATE INDEX purchase_dates ON purchase_documents(delivered_on,vendor_id,status);
CREATE INDEX purchase_items_lookup ON purchase_document_items(item_id,department_id,document_id);
CREATE INDEX purchase_attachments_hash ON purchase_attachments(sha256);
CREATE INDEX receipts_document ON goods_receipts(document_id,status,received_on);
CREATE INDEX receipt_items_line ON goods_receipt_items(document_item_id,receipt_id);
CREATE INDEX defects_origin ON goods_receipt_defects(document_id,receipt_item_id);
CREATE INDEX dispatches_defect ON goods_defect_dispatches(defect_id,status);
CREATE INDEX receipt_exchange ON goods_receipt_items(exchange_dispatch_id);
CREATE INDEX purchase_history_document ON purchase_document_history(document_id,occurred_at,id);
CREATE FUNCTION phase6_guard_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status text; delta boolean;
BEGIN
 IF TG_TABLE_NAME='purchase_documents' THEN
  IF TG_OP='UPDATE' AND OLD.status='CANCELLED' THEN RAISE EXCEPTION 'Cancelled document is immutable' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.status='REGISTERED' THEN
   delta:=(to_jsonb(NEW)-ARRAY['status','cancelled_at','cancelled_by','cancel_reason','updated_at','updated_by','version']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','cancelled_at','cancelled_by','cancel_reason','updated_at','updated_by','version']);
  END IF;
  IF TG_OP='UPDATE' AND OLD.status='REGISTERED' AND (NEW.status NOT IN ('REGISTERED','CANCELLED') OR delta) THEN RAISE EXCEPTION 'Registered source is immutable' USING ERRCODE='23514'; END IF;
  IF NEW.status='REGISTERED' THEN
   IF NOT EXISTS(SELECT 1 FROM purchase_document_items WHERE document_id=NEW.id AND NOT removed) OR EXISTS(
    SELECT 1 FROM purchase_document_items WHERE document_id=NEW.id AND NOT removed AND
     (item_id IS NULL OR quantity IS NULL OR unit IS NULL OR unit_price IS NULL OR supply_amount IS NULL OR vat_amount IS NULL OR total_amount IS NULL OR management_mode IS NULL OR allocation_mode='UNMAPPED' OR NOT reviewed))
   THEN RAISE EXCEPTION 'Review and item/department mapping required' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.status='CANCELLED' AND EXISTS(SELECT 1 FROM goods_receipts WHERE document_id=NEW.id AND status='CONFIRMED') THEN RAISE EXCEPTION 'Active receipts block document cancellation' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='purchase_document_items' THEN
  SELECT status INTO parent_status FROM purchase_documents WHERE id=NEW.document_id;
  IF parent_status NOT IN ('DRAFT','NEEDS_REVIEW') OR (TG_OP='UPDATE' AND (NEW.document_id<>OLD.document_id OR NEW.source_sequence<>OLD.source_sequence)) THEN RAISE EXCEPTION 'Original line identity/final lines immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='goods_receipts' THEN
  IF OLD.status IN ('CONFIRMED','CANCELLED') THEN
   IF OLD.status='CANCELLED' OR NEW.status NOT IN ('CONFIRMED','CANCELLED') OR
    (to_jsonb(NEW)-ARRAY['status','cancelled_at','cancelled_by','cancel_reason','updated_at','updated_by','version']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','cancelled_at','cancelled_by','cancel_reason','updated_at','updated_by','version'])
   THEN RAISE EXCEPTION 'Confirmed receipt immutable except cancellation' USING ERRCODE='23514'; END IF;
  END IF;
 ELSIF TG_TABLE_NAME='goods_receipt_items' THEN
  SELECT status INTO parent_status FROM goods_receipts WHERE id=NEW.receipt_id;
  IF parent_status<>'DRAFT' OR (TG_OP='UPDATE' AND (NEW.receipt_id<>OLD.receipt_id OR NEW.document_id<>OLD.document_id)) THEN RAISE EXCEPTION 'Final receipt items immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='goods_defect_dispatches' THEN
  IF OLD.status='CANCELLED' OR NEW.status NOT IN ('DISPATCHED','CANCELLED') OR
   (to_jsonb(NEW)-ARRAY['status','cancelled_at','cancelled_by','cancel_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','cancelled_at','cancelled_by','cancel_reason'])
  THEN RAISE EXCEPTION 'Dispatch immutable except cancellation' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_lifecycle BEFORE INSERT OR UPDATE ON purchase_documents FOR EACH ROW EXECUTE FUNCTION phase6_guard_lifecycle();
CREATE TRIGGER guard_lifecycle BEFORE INSERT OR UPDATE ON purchase_document_items FOR EACH ROW EXECUTE FUNCTION phase6_guard_lifecycle();
CREATE TRIGGER guard_lifecycle BEFORE UPDATE ON goods_receipts FOR EACH ROW EXECUTE FUNCTION phase6_guard_lifecycle();
CREATE TRIGGER guard_lifecycle BEFORE INSERT OR UPDATE ON goods_receipt_items FOR EACH ROW EXECUTE FUNCTION phase6_guard_lifecycle();
CREATE TRIGGER guard_lifecycle BEFORE UPDATE ON goods_defect_dispatches FOR EACH ROW EXECUTE FUNCTION phase6_guard_lifecycle();
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['item_master','purchase_documents','goods_receipts'] LOOP
  EXECUTE format('CREATE TRIGGER touch_row BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_foundation_row()',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['item_master','purchase_documents','purchase_document_items','purchase_attachments','goods_receipts','goods_receipt_items','goods_receipt_defects','goods_defect_dispatches','purchase_asset_links','purchase_document_history'] LOOP
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete()',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['goods_receipt_defects','purchase_asset_links','purchase_document_history'] LOOP
  EXECUTE format('CREATE TRIGGER no_update BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_audit_update()',t);
 END LOOP;
END $$;
-- 권한·검수 경고/원본금액 확인·멱등·날짜·등록자·동시 저장 순서는 승인 후 API와 함께 검증해야 합니다.
-- 이 초안만으로 운영용 기능이나 동시 처리 검증이 완료된 것은 아닙니다.


ALTER TABLE purchase_documents ADD COLUMN source_sha256 char(64) CHECK(source_sha256 ~ '^[0-9a-f]{64}$');
ALTER TABLE purchase_documents ADD COLUMN registration_fingerprint char(64);
CREATE UNIQUE INDEX purchase_source_hash ON purchase_documents(source_sha256) WHERE source_sha256 IS NOT NULL;
CREATE UNIQUE INDEX purchase_registration_fingerprint ON purchase_documents(registration_fingerprint) WHERE registration_fingerprint IS NOT NULL;
CREATE UNIQUE INDEX purchase_supplier_number ON purchase_documents(vendor_id,supplier_document_no) WHERE supplier_document_no IS NOT NULL AND supplier_document_no<>'';
