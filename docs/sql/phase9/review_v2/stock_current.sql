WITH p AS(SELECT $1::jsonb f),
scope AS(SELECT m.id item_id,l.id location_id,m.item_class,m.unit,COALESCE(b.quantity,0) quantity,
COALESCE(local.safety_quantity,global.safety_quantity) safety_quantity,b.version,
(SELECT count(*) FROM inventory_transactions t WHERE t.item_id=m.id AND t.location_id=l.id) ledger_rows
FROM item_master m CROSS JOIN inventory_locations l
LEFT JOIN inventory_balances b ON b.item_id=m.id AND b.location_id=l.id
LEFT JOIN inventory_policies local ON local.item_id=m.id AND local.location_id=l.id
LEFT JOIN inventory_policies global ON global.item_id=m.id AND global.location_id IS NULL CROSS JOIN p
WHERE m.inventory_enabled AND m.management_mode<>'NON_STOCK' AND(l.active OR COALESCE(b.quantity,0)<>0)
AND(p.f->>'item_id' IS NULL OR m.id::text=p.f->>'item_id')
AND(p.f->>'location_id' IS NULL OR l.id::text=p.f->>'location_id')
AND(p.f->>'item_class' IS NULL OR m.item_class=p.f->>'item_class'))
SELECT *,safety_quantity IS NOT NULL AND quantity<safety_quantity shortage,
CASE WHEN ledger_rows=0 THEN 'NO_MOVEMENTS_REVIEW_COVERAGE' WHEN quantity=0 THEN 'OBSERVED_ZERO' ELSE 'OBSERVED_BALANCE' END coverage FROM scope ORDER BY item_id,location_id;
