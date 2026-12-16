-- 7단계 승인된 개발환경 비파괴 확장. 기존 입고 자동 전환·8/9단계 자동화 없음.
DO $$ BEGIN IF (SELECT name FROM app_environment WHERE singleton) NOT IN ('LOCAL','TEST') THEN RAISE EXCEPTION 'Development database required'; END IF; END $$;CREATE TABLE inventory_locations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code varchar(48) NOT NULL UNIQUE CHECK(code ~ '^[A-Z0-9][A-Z0-9_-]{0,47}$'),
 name varchar(100) NOT NULL CHECK(length(btrim(name))>0),active boolean NOT NULL DEFAULT true,is_default boolean NOT NULL DEFAULT false,
 notes varchar(1000) NOT NULL DEFAULT '',created_by uuid NOT NULL REFERENCES users(id),updated_by uuid NOT NULL REFERENCES users(id),
 version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),CHECK(NOT is_default OR active)
);
CREATE UNIQUE INDEX inventory_one_default ON inventory_locations(is_default) WHERE is_default AND active;
CREATE TABLE inventory_policies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),item_id uuid NOT NULL REFERENCES item_master(id),location_id uuid REFERENCES inventory_locations(id),
 quantity_scale smallint NOT NULL DEFAULT 0 CHECK(quantity_scale BETWEEN 0 AND 3),safety_quantity numeric(18,3) CHECK(safety_quantity>=0),
 notes varchar(1000) NOT NULL DEFAULT '',created_by uuid NOT NULL REFERENCES users(id),updated_by uuid NOT NULL REFERENCES users(id),version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),CHECK(location_id IS NULL OR quantity_scale=0)
);
CREATE UNIQUE INDEX inventory_policy_item ON inventory_policies(item_id) WHERE location_id IS NULL;
CREATE UNIQUE INDEX inventory_policy_location ON inventory_policies(item_id,location_id) WHERE location_id IS NOT NULL;
CREATE TABLE inventory_import_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text NOT NULL CHECK(kind IN ('OPENING','LEGACY_RECEIPTS')),cutover_on date NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED','APPLIED','REJECTED')),manifest jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(manifest)='array'),
 source_sha256 char(64),manifest_sha256 char(64),notes varchar(2000) NOT NULL DEFAULT '',approved_by uuid REFERENCES users(id),approved_at timestamptz,
 created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),version integer NOT NULL DEFAULT 1,
 CHECK(status NOT IN ('APPROVED','APPLIED') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND manifest_sha256 IS NOT NULL))
);
CREATE TABLE inventory_stocktakes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),stocktake_on date NOT NULL,status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','CONFIRMED','CANCELLED')),
 notes varchar(2000) NOT NULL DEFAULT '',created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 confirmed_by uuid REFERENCES users(id),confirmed_at timestamptz,version integer NOT NULL DEFAULT 1,
 CHECK(status<>'CONFIRMED' OR (confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL))
);
CREATE TABLE inventory_stocktake_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),stocktake_id uuid NOT NULL REFERENCES inventory_stocktakes(id),item_id uuid NOT NULL REFERENCES item_master(id),
 location_id uuid NOT NULL REFERENCES inventory_locations(id),snapshot_quantity numeric(18,3) NOT NULL CHECK(snapshot_quantity>=0),snapshot_version integer NOT NULL CHECK(snapshot_version>=0),
 counted_quantity numeric(18,3) NOT NULL CHECK(counted_quantity>=0),reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),
 asset_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,UNIQUE(stocktake_id,item_id,location_id)
);
CREATE TABLE inventory_returns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),origin_transaction_id uuid NOT NULL,item_id uuid NOT NULL REFERENCES item_master(id),location_id uuid REFERENCES inventory_locations(id),
 returned_on date NOT NULL,normal_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(normal_quantity>=0),rejected_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(rejected_quantity>=0),
 inspection text NOT NULL CHECK(inspection IN ('UNUSED_NORMAL','MIXED','USED_WASTE','FAULTY')),reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),
 department_id uuid REFERENCES departments(id),created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 cancelled_at timestamptz,cancelled_by uuid REFERENCES users(id),cancel_reason varchar(1000),
 CHECK(normal_quantity+rejected_quantity>0),CHECK(normal_quantity=0 OR location_id IS NOT NULL),
 CHECK(inspection NOT IN ('USED_WASTE','FAULTY') OR normal_quantity=0),CHECK(inspection<>'UNUSED_NORMAL' OR rejected_quantity=0),
 CHECK(cancelled_at IS NULL OR (cancelled_by IS NOT NULL AND length(btrim(cancel_reason))>0))
);
CREATE TABLE inventory_transactions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ledger_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,group_id uuid NOT NULL DEFAULT gen_random_uuid(),
 occurred_on date NOT NULL,kind text NOT NULL CHECK(kind IN ('OPENING','PURCHASE_IN','MANUAL_IN','EXCHANGE_IN','ISSUE_OUT','RETURN_IN','TRANSFER_OUT','TRANSFER_IN','ADJUST_IN','ADJUST_OUT','DISPOSAL_OUT','REVERSAL')),
 item_id uuid NOT NULL REFERENCES item_master(id),location_id uuid NOT NULL REFERENCES inventory_locations(id),
 in_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(in_quantity>=0),out_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(out_quantity>=0),
 reference_unit_cost numeric(18,4) CHECK(reference_unit_cost>=0),reference_amount numeric(24,4) CHECK(reference_amount>=0),cost_basis text NOT NULL DEFAULT 'UNKNOWN' CHECK(cost_basis IN ('UNKNOWN','SUPPLY_EXCLUSIVE_REFERENCE')),
 vendor_id uuid REFERENCES vendors(id),department_id uuid REFERENCES departments(id),source_type varchar(48) NOT NULL,source_document_id uuid REFERENCES purchase_documents(id),
 source_receipt_item_id uuid REFERENCES goods_receipt_items(id),source_detail_key varchar(150) NOT NULL DEFAULT '',related_work_id uuid REFERENCES repair_requests(id),
 origin_transaction_id uuid REFERENCES inventory_transactions(id),return_id uuid REFERENCES inventory_returns(id),stocktake_item_id uuid REFERENCES inventory_stocktake_items(id),
 import_batch_id uuid REFERENCES inventory_import_batches(id),reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),notes varchar(2000) NOT NULL DEFAULT '',
 posted_by uuid NOT NULL REFERENCES users(id),posted_at timestamptz NOT NULL DEFAULT now(),command_id uuid NOT NULL,
 CHECK((in_quantity>0 AND out_quantity=0) OR (out_quantity>0 AND in_quantity=0)),
 CHECK((kind IN ('OPENING','PURCHASE_IN','MANUAL_IN','EXCHANGE_IN','RETURN_IN','TRANSFER_IN','ADJUST_IN') AND in_quantity>0) OR
 (kind IN ('ISSUE_OUT','TRANSFER_OUT','ADJUST_OUT','DISPOSAL_OUT') AND out_quantity>0) OR kind='REVERSAL'),
 CHECK((kind='REVERSAL')=(origin_transaction_id IS NOT NULL AND return_id IS NULL)),
 CHECK((kind='RETURN_IN')=(return_id IS NOT NULL)),
 CHECK((kind IN ('PURCHASE_IN','EXCHANGE_IN'))=(source_receipt_item_id IS NOT NULL)),
 CHECK((reference_unit_cost IS NULL AND reference_amount IS NULL AND cost_basis='UNKNOWN') OR (reference_unit_cost IS NOT NULL AND reference_amount IS NOT NULL AND cost_basis='SUPPLY_EXCLUSIVE_REFERENCE')),
 UNIQUE(id,item_id),UNIQUE(posted_by,command_id,source_detail_key)
);
ALTER TABLE inventory_returns ADD FOREIGN KEY(origin_transaction_id,item_id) REFERENCES inventory_transactions(id,item_id);
CREATE UNIQUE INDEX inventory_one_receipt ON inventory_transactions(source_receipt_item_id) WHERE source_receipt_item_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_one_reversal ON inventory_transactions(origin_transaction_id) WHERE kind='REVERSAL';
CREATE UNIQUE INDEX inventory_one_return ON inventory_transactions(return_id) WHERE return_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_one_stocktake ON inventory_transactions(stocktake_item_id) WHERE stocktake_item_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_one_opening ON inventory_transactions(item_id,location_id) WHERE kind='OPENING';
CREATE UNIQUE INDEX inventory_work_detail ON inventory_transactions(related_work_id,source_detail_key,item_id,kind) WHERE related_work_id IS NOT NULL AND source_type='WORK_USE';
CREATE TABLE inventory_balances (
 item_id uuid NOT NULL REFERENCES item_master(id),location_id uuid NOT NULL REFERENCES inventory_locations(id),quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(quantity>=0),
 version integer NOT NULL DEFAULT 0,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(item_id,location_id)
);
CREATE TABLE inventory_transaction_assets (
 transaction_id uuid NOT NULL REFERENCES inventory_transactions(id),asset_id uuid NOT NULL REFERENCES equipment_assets(id),PRIMARY KEY(transaction_id,asset_id)
);
CREATE TABLE inventory_asset_positions (
 asset_id uuid PRIMARY KEY REFERENCES equipment_assets(id),item_id uuid NOT NULL REFERENCES item_master(id),location_id uuid REFERENCES inventory_locations(id),
 custody text NOT NULL CHECK(custody IN ('IN_STOCK','ISSUED','QUARANTINED','DISPOSED','OUTSIDE','IN_TRANSIT')),
 last_transaction_id uuid NOT NULL REFERENCES inventory_transactions(id),version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((custody='IN_STOCK')=(location_id IS NOT NULL))
);
CREATE TABLE inventory_return_assets (
 return_id uuid NOT NULL REFERENCES inventory_returns(id),asset_id uuid NOT NULL REFERENCES equipment_assets(id),inspection text NOT NULL CHECK(inspection IN ('NORMAL','REJECTED')),
 PRIMARY KEY(return_id,asset_id)
);
CREATE TABLE inventory_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,transaction_id uuid REFERENCES inventory_transactions(id),stocktake_id uuid REFERENCES inventory_stocktakes(id),
 import_batch_id uuid REFERENCES inventory_import_batches(id),action varchar(48) NOT NULL,note varchar(2000) NOT NULL DEFAULT '',
 before_value jsonb,after_value jsonb NOT NULL,actor_id uuid NOT NULL REFERENCES users(id),correlation_id uuid NOT NULL,occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_ledger_lookup ON inventory_transactions(item_id,location_id,occurred_on,ledger_no);
CREATE INDEX inventory_ledger_source ON inventory_transactions(source_document_id,source_receipt_item_id);
CREATE INDEX inventory_ledger_department ON inventory_transactions(department_id,occurred_on);
CREATE INDEX inventory_asset_location ON inventory_asset_positions(item_id,location_id,custody);
CREATE INDEX inventory_returns_origin ON inventory_returns(origin_transaction_id) WHERE cancelled_at IS NULL;
CREATE INDEX inventory_history_lookup ON inventory_history(transaction_id,occurred_at,id);

-- 전체 수불을 동일 advisory lock으로 직렬화합니다. 서비스도 장비→재고 순서로 잠급니다.
CREATE FUNCTION inventory_lock_review() RETURNS void LANGUAGE sql AS $$ SELECT pg_advisory_xact_lock(22400701) $$;
CREATE FUNCTION inventory_before_post_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m item_master%ROWTYPE; origin inventory_transactions%ROWTYPE; ret inventory_returns%ROWTYPE; scale_value integer; src record; batch inventory_import_batches%ROWTYPE; cfg jsonb;
BEGIN
 PERFORM inventory_lock_review();SELECT * INTO m FROM item_master WHERE id=NEW.item_id FOR SHARE;
 IF NOT m.inventory_enabled OR m.management_mode='NON_STOCK' THEN RAISE EXCEPTION 'Item not inventory enabled' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM inventory_locations WHERE id=NEW.location_id AND active) THEN RAISE EXCEPTION 'Active location required' USING ERRCODE='23514'; END IF;
 SELECT quantity_scale INTO scale_value FROM inventory_policies WHERE item_id=NEW.item_id AND location_id IS NULL;
 scale_value:=COALESCE(scale_value,0);IF m.management_mode='INDIVIDUAL' THEN scale_value:=0; END IF;
 IF NEW.in_quantity<>round(NEW.in_quantity,scale_value) OR NEW.out_quantity<>round(NEW.out_quantity,scale_value) THEN RAISE EXCEPTION 'Quantity unit precision mismatch' USING ERRCODE='23514'; END IF;
 IF NEW.kind='REVERSAL' THEN
  SELECT * INTO origin FROM inventory_transactions WHERE id=NEW.origin_transaction_id;
  IF origin.id IS NULL OR origin.kind='REVERSAL' OR origin.item_id<>NEW.item_id OR origin.location_id<>NEW.location_id OR origin.in_quantity<>NEW.out_quantity OR origin.out_quantity<>NEW.in_quantity OR NEW.occurred_on<origin.occurred_on THEN RAISE EXCEPTION 'Invalid reversal' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM inventory_returns WHERE origin_transaction_id=origin.id AND cancelled_at IS NULL) THEN RAISE EXCEPTION 'Return dependency blocks reversal' USING ERRCODE='23514'; END IF;
 IF origin.in_quantity>0 AND EXISTS(SELECT 1 FROM inventory_transactions later WHERE later.item_id=origin.item_id AND later.location_id=origin.location_id AND later.ledger_no>origin.ledger_no AND later.out_quantity>0 AND later.kind<>'REVERSAL' AND NOT EXISTS(SELECT 1 FROM inventory_transactions rev WHERE rev.origin_transaction_id=later.id AND rev.kind='REVERSAL')) THEN RAISE EXCEPTION 'Subsequent outbound dependency' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.kind='RETURN_IN' THEN
  SELECT * INTO ret FROM inventory_returns WHERE id=NEW.return_id;
  IF ret.id IS NULL OR ret.cancelled_at IS NOT NULL OR ret.item_id<>NEW.item_id OR ret.location_id<>NEW.location_id OR ret.normal_quantity<>NEW.in_quantity THEN RAISE EXCEPTION 'Return inspection mismatch' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.source_receipt_item_id IS NOT NULL THEN
  SELECT i.*,r.status receipt_status,r.received_on,r.confirmed_at,r.created_at receipt_created_at,l.item_id mapped_item,l.management_mode source_mode,l.unit source_unit,l.quantity ordered_quantity,l.supply_amount,p.is_test
  INTO src FROM goods_receipt_items i JOIN goods_receipts r ON r.id=i.receipt_id JOIN purchase_document_items l ON l.id=i.document_item_id JOIN purchase_documents p ON p.id=i.document_id WHERE i.id=NEW.source_receipt_item_id;
  IF src.id IS NULL OR src.receipt_status<>'CONFIRMED' OR src.good_quantity<=0 OR src.mapped_item<>NEW.item_id OR src.source_mode<>m.management_mode OR src.source_unit<>m.unit OR src.good_quantity<>NEW.in_quantity OR NEW.occurred_on<>src.received_on OR NEW.source_document_id IS DISTINCT FROM src.document_id OR (src.kind='INITIAL' AND NEW.kind<>'PURCHASE_IN') OR (src.kind='EXCHANGE' AND NEW.kind<>'EXCHANGE_IN') THEN RAISE EXCEPTION 'Confirmed good receipt required' USING ERRCODE='23514'; END IF;
  IF src.supply_amount IS NOT NULL AND (NEW.cost_basis<>'SUPPLY_EXCLUSIVE_REFERENCE' OR NEW.reference_unit_cost IS DISTINCT FROM round(src.supply_amount/src.ordered_quantity,4) OR NEW.reference_amount IS DISTINCT FROM round(NEW.in_quantity*NEW.reference_unit_cost,4)) THEN RAISE EXCEPTION 'Source supply reference amount mismatch' USING ERRCODE='23514'; END IF;
  SELECT value INTO cfg FROM system_settings WHERE key='inventory_cutover_policy';
  IF cfg IS NULL OR cfg->>'status'<>'APPROVED' THEN RAISE EXCEPTION 'Approved cutover policy required' USING ERRCODE='23514'; END IF;
  IF src.receipt_created_at<(cfg->>'enabled_at')::timestamptz OR src.confirmed_at<(cfg->>'enabled_at')::timestamptz OR src.received_on<(cfg->>'cutover_on')::date THEN
   SELECT * INTO batch FROM inventory_import_batches WHERE id=NEW.import_batch_id;
   IF batch.id IS NULL OR batch.kind<>'LEGACY_RECEIPTS' OR batch.status NOT IN ('APPROVED','APPLIED') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(batch.manifest) e WHERE e->>'receipt_item_id'=src.id::text AND e->>'decision'='INCLUDE' AND (e->>'good_quantity')::numeric=src.good_quantity AND e->>'item_id'=m.id::text AND e->>'location_id'=NEW.location_id::text) THEN RAISE EXCEPTION 'Legacy receipt requires approved exact manifest' USING ERRCODE='23514'; END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM inventory_import_batches b CROSS JOIN LATERAL jsonb_array_elements(b.manifest) e WHERE b.kind='OPENING' AND b.status IN ('APPROVED','APPLIED') AND COALESCE(e->'covered_receipt_ids','[]'::jsonb)?src.id::text) THEN RAISE EXCEPTION 'Receipt already covered by opening' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.kind='OPENING' THEN
  SELECT * INTO batch FROM inventory_import_batches WHERE id=NEW.import_batch_id;
  IF batch.id IS NULL OR batch.kind<>'OPENING' OR batch.status NOT IN ('APPROVED','APPLIED') OR NEW.occurred_on<>batch.cutover_on OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(batch.manifest) e WHERE e->>'item_id'=NEW.item_id::text AND e->>'location_id'=NEW.location_id::text AND (e->>'quantity')::numeric=NEW.in_quantity AND e->>'row_key'=NEW.source_detail_key) THEN RAISE EXCEPTION 'Approved opening batch/manifest required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inventory_before_post BEFORE INSERT ON inventory_transactions FOR EACH ROW EXECUTE FUNCTION inventory_before_post_review();
CREATE FUNCTION inventory_apply_quantity_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO inventory_balances(item_id,location_id) VALUES(NEW.item_id,NEW.location_id) ON CONFLICT DO NOTHING;
 UPDATE inventory_balances SET quantity=quantity+NEW.in_quantity-NEW.out_quantity,version=version+1,updated_at=now() WHERE item_id=NEW.item_id AND location_id=NEW.location_id;
 IF EXISTS(SELECT 1 FROM (SELECT sum(in_quantity-out_quantity) OVER(ORDER BY occurred_on,ledger_no) q FROM inventory_transactions WHERE item_id=NEW.item_id AND location_id=NEW.location_id) p WHERE q<0) THEN RAISE EXCEPTION 'Historical negative stock' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inventory_apply_quantity AFTER INSERT ON inventory_transactions FOR EACH ROW EXECUTE FUNCTION inventory_apply_quantity_review();
CREATE FUNCTION inventory_return_guard_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE origin inventory_transactions%ROWTYPE;
BEGIN
 PERFORM inventory_lock_review();SELECT * INTO origin FROM inventory_transactions WHERE id=NEW.origin_transaction_id FOR SHARE;
 IF origin.id IS NULL OR origin.kind<>'ISSUE_OUT' OR origin.item_id<>NEW.item_id OR NEW.returned_on<origin.occurred_on OR EXISTS(SELECT 1 FROM inventory_transactions WHERE origin_transaction_id=origin.id AND kind='REVERSAL') THEN RAISE EXCEPTION 'Valid issue origin required' USING ERRCODE='23514'; END IF;
 IF (SELECT COALESCE(sum(normal_quantity+rejected_quantity),0) FROM inventory_returns WHERE origin_transaction_id=origin.id AND cancelled_at IS NULL)>origin.out_quantity THEN RAISE EXCEPTION 'Return exceeds issued quantity' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER inventory_return_guard AFTER INSERT OR UPDATE ON inventory_returns DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_return_guard_review();
CREATE FUNCTION inventory_consistency_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE grouped record;
BEGIN
 IF EXISTS(SELECT 1 FROM inventory_balances b WHERE b.quantity<>(SELECT COALESCE(sum(t.in_quantity-t.out_quantity),0) FROM inventory_transactions t WHERE t.item_id=b.item_id AND t.location_id=b.location_id)) THEN RAISE EXCEPTION 'Ledger balance mismatch' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM inventory_transactions t JOIN item_master m ON m.id=t.item_id WHERE m.management_mode='INDIVIDUAL' AND (SELECT count(*) FROM inventory_transaction_assets a WHERE a.transaction_id=t.id)<>t.in_quantity+t.out_quantity) THEN RAISE EXCEPTION 'Individual asset count mismatch' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM inventory_balances b JOIN item_master m ON m.id=b.item_id WHERE m.management_mode='INDIVIDUAL' AND b.quantity<>(SELECT count(*) FROM inventory_asset_positions p WHERE p.item_id=b.item_id AND p.location_id=b.location_id AND p.custody='IN_STOCK')) THEN RAISE EXCEPTION 'Asset balance mismatch' USING ERRCODE='23514'; END IF;
 FOR grouped IN SELECT group_id FROM inventory_transactions WHERE kind IN ('TRANSFER_IN','TRANSFER_OUT') GROUP BY group_id LOOP
  IF (SELECT count(*) FROM inventory_transactions WHERE group_id=grouped.group_id)<>2 OR (SELECT count(DISTINCT item_id) FROM inventory_transactions WHERE group_id=grouped.group_id)<>1 OR (SELECT count(DISTINCT location_id) FROM inventory_transactions WHERE group_id=grouped.group_id)<>2 OR (SELECT sum(in_quantity-out_quantity) FROM inventory_transactions WHERE group_id=grouped.group_id)<>0 OR (SELECT count(*) FROM inventory_transactions WHERE group_id=grouped.group_id AND kind='TRANSFER_IN')<>1 THEN RAISE EXCEPTION 'Atomic transfer pair required' USING ERRCODE='23514'; END IF;
  IF EXISTS((SELECT a.asset_id FROM inventory_transaction_assets a JOIN inventory_transactions t ON t.id=a.transaction_id WHERE t.group_id=grouped.group_id AND t.kind='TRANSFER_OUT' EXCEPT SELECT a.asset_id FROM inventory_transaction_assets a JOIN inventory_transactions t ON t.id=a.transaction_id WHERE t.group_id=grouped.group_id AND t.kind='TRANSFER_IN') UNION ALL (SELECT a.asset_id FROM inventory_transaction_assets a JOIN inventory_transactions t ON t.id=a.transaction_id WHERE t.group_id=grouped.group_id AND t.kind='TRANSFER_IN' EXCEPT SELECT a.asset_id FROM inventory_transaction_assets a JOIN inventory_transactions t ON t.id=a.transaction_id WHERE t.group_id=grouped.group_id AND t.kind='TRANSFER_OUT')) THEN RAISE EXCEPTION 'Transfer asset sets differ' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM inventory_returns r WHERE cancelled_at IS NULL AND r.normal_quantity>0 AND NOT EXISTS(SELECT 1 FROM inventory_transactions t WHERE t.return_id=r.id AND t.kind='RETURN_IN')) THEN RAISE EXCEPTION 'Normal return must post atomically' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['inventory_transactions','inventory_balances','inventory_transaction_assets','inventory_asset_positions','inventory_returns'] LOOP
  EXECUTE format('CREATE CONSTRAINT TRIGGER inventory_consistency AFTER INSERT OR UPDATE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_consistency_review()',t);
 END LOOP;
END $$;
CREATE FUNCTION inventory_master_guard_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.management_mode<>OLD.management_mode OR NEW.unit<>OLD.unit OR NEW.equipment_type_id IS DISTINCT FROM OLD.equipment_type_id OR NEW.code<>OLD.code) AND EXISTS(SELECT 1 FROM inventory_transactions WHERE item_id=OLD.id) THEN RAISE EXCEPTION 'Posted inventory identity change requires reviewed conversion' USING ERRCODE='23514'; END IF;
 IF (NOT NEW.inventory_enabled OR NOT NEW.active) AND EXISTS(SELECT 1 FROM inventory_balances WHERE item_id=OLD.id AND quantity<>0) THEN RAISE EXCEPTION 'Cannot disable item with stock' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inventory_master_guard BEFORE UPDATE ON item_master FOR EACH ROW EXECUTE FUNCTION inventory_master_guard_review();
CREATE VIEW inventory_reconciliation AS SELECT b.item_id,b.location_id,b.quantity balance_quantity,COALESCE(sum(t.in_quantity-t.out_quantity),0) ledger_quantity,b.quantity-COALESCE(sum(t.in_quantity-t.out_quantity),0) difference FROM inventory_balances b LEFT JOIN inventory_transactions t ON t.item_id=b.item_id AND t.location_id=b.location_id GROUP BY b.item_id,b.location_id,b.quantity;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['inventory_locations','inventory_policies'] LOOP
  EXECUTE format('CREATE TRIGGER touch_row BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_foundation_row()',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['inventory_locations','inventory_policies','inventory_import_batches','inventory_stocktakes','inventory_stocktake_items','inventory_returns','inventory_transactions','inventory_balances','inventory_transaction_assets','inventory_asset_positions','inventory_return_assets','inventory_history'] LOOP
  EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete()',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['inventory_transactions','inventory_transaction_assets','inventory_return_assets','inventory_history'] LOOP
  EXECUTE format('CREATE TRIGGER no_update BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_foundation_delete()',t);
 END LOOP;
END $$;

-- 기존 입고함수의 자산 취소 조건만, 검증된 재고 역분개/OUTSIDE 증거가 있을 때 확장합니다.
CREATE OR REPLACE FUNCTION phase6_validate_quantities() RETURNS trigger LANGUAGE plpgsql AS $$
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
  WHERE a.document_id=doc AND ((r.status<>'CONFIRMED' AND NOT (r.status='CANCELLED' AND EXISTS(SELECT 1 FROM inventory_transactions orig JOIN inventory_transactions rev ON rev.origin_transaction_id=orig.id AND rev.kind='REVERSAL' JOIN inventory_transaction_assets ra ON ra.transaction_id=rev.id AND ra.asset_id=a.asset_id JOIN inventory_asset_positions pos ON pos.asset_id=a.asset_id AND pos.last_transaction_id=rev.id AND pos.custody='OUTSIDE' WHERE orig.source_receipt_item_id=a.receipt_item_id))) OR l.management_mode<>'INDIVIDUAL' OR a.unit_index>i.good_quantity OR e.equipment_type_id<>l.equipment_type_id))
 THEN RAISE EXCEPTION 'Asset link exceeds confirmed good units' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION inventory_receipt_link_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cfg jsonb;
BEGIN
 IF NEW.status='CANCELLED' AND EXISTS(SELECT 1 FROM inventory_transactions t JOIN goods_receipt_items i ON i.id=t.source_receipt_item_id WHERE i.receipt_id=NEW.id AND NOT EXISTS(SELECT 1 FROM inventory_transactions rev WHERE rev.kind='REVERSAL' AND rev.origin_transaction_id=t.id)) THEN RAISE EXCEPTION 'Receipt cancellation requires stock reversal' USING ERRCODE='23514'; END IF;
 SELECT value INTO cfg FROM system_settings WHERE key='inventory_cutover_policy';
 IF NEW.status='CONFIRMED' AND cfg->>'status'='APPROVED' AND NEW.created_at>=(cfg->>'enabled_at')::timestamptz AND NEW.confirmed_at>=(cfg->>'enabled_at')::timestamptz AND NEW.received_on>=(cfg->>'cutover_on')::date AND EXISTS(
 SELECT 1 FROM goods_receipt_items i JOIN purchase_document_items l ON l.id=i.document_item_id JOIN item_master m ON m.id=l.item_id WHERE i.receipt_id=NEW.id AND m.inventory_enabled AND m.management_mode<>'NON_STOCK' AND l.management_mode<>'NON_STOCK' AND i.good_quantity>0 AND NOT EXISTS(SELECT 1 FROM inventory_transactions t WHERE t.source_receipt_item_id=i.id AND t.in_quantity=i.good_quantity)) THEN RAISE EXCEPTION 'Receipt and stock must confirm atomically' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER inventory_receipt_link AFTER UPDATE ON goods_receipts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_receipt_link_review();
CREATE FUNCTION inventory_reversal_source_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='REVERSAL' AND EXISTS(SELECT 1 FROM inventory_transactions orig JOIN goods_receipt_items i ON i.id=orig.source_receipt_item_id JOIN goods_receipts r ON r.id=i.receipt_id WHERE orig.id=NEW.origin_transaction_id AND r.status<>'CANCELLED') THEN RAISE EXCEPTION 'Purchase reversal requires source receipt cancellation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER inventory_reversal_source AFTER INSERT ON inventory_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_reversal_source_review();
CREATE FUNCTION inventory_asset_origin_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM inventory_transaction_assets a JOIN inventory_transactions t ON t.id=a.transaction_id JOIN item_master m ON m.id=t.item_id JOIN equipment_assets e ON e.id=a.asset_id WHERE m.management_mode<>'INDIVIDUAL' OR m.equipment_type_id<>e.equipment_type_id) THEN RAISE EXCEPTION 'Asset identity/type mismatch' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM inventory_asset_positions p WHERE NOT EXISTS(SELECT 1 FROM inventory_transaction_assets a JOIN inventory_transactions t ON t.id=a.transaction_id WHERE a.asset_id=p.asset_id AND t.id=p.last_transaction_id AND t.item_id=p.item_id) OR p.last_transaction_id IS DISTINCT FROM (SELECT t.id FROM inventory_transaction_assets a JOIN inventory_transactions t ON t.id=a.transaction_id WHERE a.asset_id=p.asset_id ORDER BY t.ledger_no DESC LIMIT 1) OR p.custody='IN_TRANSIT') THEN RAISE EXCEPTION 'Asset position requires latest ledger evidence' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER inventory_asset_origin AFTER INSERT OR UPDATE ON inventory_asset_positions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_asset_origin_review();
CREATE FUNCTION inventory_asset_sequence_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM (
  SELECT a.asset_id,t.kind,t.in_quantity>0 incoming,row_number() OVER(PARTITION BY a.asset_id ORDER BY t.ledger_no) n,
   lag(t.in_quantity>0) OVER(PARTITION BY a.asset_id ORDER BY t.ledger_no) previous_in
  FROM inventory_transaction_assets a JOIN inventory_transactions t ON t.id=a.transaction_id
 ) p WHERE (n=1 AND (NOT incoming OR kind IN ('RETURN_IN','TRANSFER_IN','REVERSAL'))) OR (n>1 AND incoming=previous_in) OR (n>1 AND kind IN ('OPENING','MANUAL_IN','PURCHASE_IN','EXCHANGE_IN')))
 THEN RAISE EXCEPTION 'Duplicate/invalid individual asset movement' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM inventory_asset_positions p JOIN inventory_transactions t ON t.id=p.last_transaction_id JOIN equipment_assets e ON e.id=p.asset_id WHERE
  (p.custody='IN_STOCK' AND (t.in_quantity=0 OR p.location_id<>t.location_id OR e.status NOT IN ('STANDBY','COLLECTED') OR e.department_id IS NOT NULL)) OR
  (p.custody IN ('ISSUED','DISPOSED','OUTSIDE') AND t.out_quantity=0))
 THEN RAISE EXCEPTION 'Inventory custody/direction/business state mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER inventory_asset_sequence AFTER INSERT ON inventory_transaction_assets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_asset_sequence_review();
CREATE FUNCTION inventory_equipment_guard_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.status IN ('INSTALLED','LOANED') OR NEW.department_id IS NOT NULL) AND EXISTS(SELECT 1 FROM inventory_asset_positions WHERE asset_id=NEW.id AND custody<>'ISSUED') THEN RAISE EXCEPTION 'Manual inventory issue required before installation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inventory_equipment_guard BEFORE UPDATE ON equipment_assets FOR EACH ROW EXECUTE FUNCTION inventory_equipment_guard_review();
CREATE FUNCTION inventory_batch_guard_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.status IN ('APPROVED','APPLIED') AND (NEW.manifest IS DISTINCT FROM OLD.manifest OR NEW.kind<>OLD.kind OR NEW.cutover_on<>OLD.cutover_on OR NEW.manifest_sha256 IS DISTINCT FROM OLD.manifest_sha256 OR NEW.status<>'APPLIED') THEN RAISE EXCEPTION 'Approved manifest immutable' USING ERRCODE='23514'; END IF;
  NEW.version:=OLD.version+1;
 END IF;
 IF NEW.status IN ('APPROVED','APPLIED') AND (NEW.manifest_sha256 IS DISTINCT FROM encode(sha256(convert_to(NEW.manifest::text,'UTF8')),'hex') OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.approved_by AND active AND user_type='ADMIN')) THEN RAISE EXCEPTION 'Approved manifest hash/admin mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inventory_batch_guard BEFORE INSERT OR UPDATE ON inventory_import_batches FOR EACH ROW EXECUTE FUNCTION inventory_batch_guard_review();
CREATE FUNCTION inventory_stocktake_guard_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status<>'DRAFT' THEN RAISE EXCEPTION 'Final stocktake immutable' USING ERRCODE='23514'; END IF;
 IF NEW.status='CONFIRMED' THEN
  PERFORM inventory_lock_review();
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.confirmed_by AND active AND user_type='ADMIN') THEN RAISE EXCEPTION 'Stocktake admin approval required' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM inventory_stocktake_items WHERE stocktake_id=NEW.id) OR EXISTS(SELECT 1 FROM inventory_stocktake_items i LEFT JOIN inventory_balances b ON b.item_id=i.item_id AND b.location_id=i.location_id WHERE i.stocktake_id=NEW.id AND (COALESCE(b.version,0)<>i.snapshot_version OR COALESCE(b.quantity,0)<>i.snapshot_quantity)) THEN RAISE EXCEPTION 'Stocktake stale snapshot' USING ERRCODE='23514'; END IF;
 END IF;
 NEW.version:=OLD.version+1;RETURN NEW;
END $$;
CREATE TRIGGER inventory_stocktake_guard BEFORE UPDATE ON inventory_stocktakes FOR EACH ROW EXECUTE FUNCTION inventory_stocktake_guard_review();
CREATE FUNCTION inventory_stocktake_post_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='CONFIRMED' AND EXISTS(SELECT 1 FROM inventory_stocktake_items i WHERE i.stocktake_id=NEW.id AND i.counted_quantity<>i.snapshot_quantity AND NOT EXISTS(SELECT 1 FROM inventory_transactions t WHERE t.stocktake_item_id=i.id AND t.in_quantity-t.out_quantity=i.counted_quantity-i.snapshot_quantity)) THEN RAISE EXCEPTION 'Stocktake adjustment must post atomically' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER inventory_stocktake_post AFTER UPDATE ON inventory_stocktakes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_stocktake_post_review();
CREATE FUNCTION inventory_stocktake_line_guard_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM inventory_stocktakes WHERE id=NEW.stocktake_id AND status='DRAFT') OR (TG_OP='UPDATE' AND (NEW.stocktake_id<>OLD.stocktake_id OR NEW.item_id<>OLD.item_id OR NEW.location_id<>OLD.location_id)) THEN RAISE EXCEPTION 'Final stocktake lines immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inventory_stocktake_line_guard BEFORE INSERT OR UPDATE ON inventory_stocktake_items FOR EACH ROW EXECUTE FUNCTION inventory_stocktake_line_guard_review();



-- 제품 경로의 반납·이동 취소 불변성 및 자산 연결을 DB에서도 보호합니다.
CREATE FUNCTION inventory_return_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.cancelled_at IS NOT NULL OR (to_jsonb(NEW)-ARRAY['cancelled_at','cancelled_by','cancel_reason']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['cancelled_at','cancelled_by','cancel_reason']) OR NEW.cancelled_at IS NULL THEN RAISE EXCEPTION 'Return inspection immutable except cancellation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER inventory_return_immutable BEFORE UPDATE ON inventory_returns FOR EACH ROW EXECUTE FUNCTION inventory_return_immutable();
CREATE FUNCTION inventory_extended_consistency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM inventory_transactions t WHERE t.kind IN ('TRANSFER_IN','TRANSFER_OUT') AND EXISTS(SELECT 1 FROM inventory_transactions r WHERE r.origin_transaction_id=t.id AND r.kind='REVERSAL') AND (SELECT count(*) FROM inventory_transactions o JOIN inventory_transactions r ON r.origin_transaction_id=o.id AND r.kind='REVERSAL' WHERE o.group_id=t.group_id)<>2) THEN RAISE EXCEPTION 'Transfer reversal pair required' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM inventory_returns r JOIN item_master m ON m.id=r.item_id WHERE m.management_mode='INDIVIDUAL' AND ((SELECT count(*) FROM inventory_return_assets a WHERE a.return_id=r.id AND a.inspection='NORMAL')<>r.normal_quantity OR (SELECT count(*) FROM inventory_return_assets a WHERE a.return_id=r.id AND a.inspection='REJECTED')<>r.rejected_quantity)) THEN RAISE EXCEPTION 'Return asset inspection counts mismatch' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM inventory_return_assets a JOIN inventory_returns r ON r.id=a.return_id WHERE NOT EXISTS(SELECT 1 FROM inventory_transaction_assets source WHERE source.transaction_id=r.origin_transaction_id AND source.asset_id=a.asset_id)) THEN RAISE EXCEPTION 'Return asset not in source issue' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM inventory_returns r WHERE r.cancelled_at IS NOT NULL AND EXISTS(SELECT 1 FROM inventory_transactions t WHERE t.return_id=r.id AND NOT EXISTS(SELECT 1 FROM inventory_transactions rev WHERE rev.origin_transaction_id=t.id AND rev.kind='REVERSAL'))) THEN RAISE EXCEPTION 'Return cancellation requires reversal' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER inventory_extended_consistency AFTER INSERT ON inventory_transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_extended_consistency();
CREATE CONSTRAINT TRIGGER inventory_extended_returns AFTER INSERT OR UPDATE ON inventory_returns DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_extended_consistency();
