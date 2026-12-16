WITH p AS(SELECT $1::jsonb f,($1::jsonb->>'from')::date d1,($1::jsonb->>'to_exclusive')::date d2,($1::jsonb->>'known_at')::timestamptz known_at),
scope AS(SELECT t.*,m.unit,m.item_class,(t.kind IN('TRANSFER_IN','TRANSFER_OUT') OR (t.kind='REVERSAL' AND orig.kind IN('TRANSFER_IN','TRANSFER_OUT'))) internal_move FROM inventory_transactions t
JOIN item_master m ON m.id=t.item_id LEFT JOIN inventory_transactions orig ON orig.id=t.origin_transaction_id CROSS JOIN p
WHERE t.occurred_on<p.d2 AND t.posted_at<p.known_at
AND(p.f->>'item_id' IS NULL OR t.item_id::text=p.f->>'item_id')
AND(p.f->>'location_id' IS NULL OR t.location_id::text=p.f->>'location_id')
AND(p.f->>'item_class' IS NULL OR m.item_class=p.f->>'item_class'))
SELECT item_id,location_id,unit,item_class,
COALESCE(sum(in_quantity-out_quantity) FILTER(WHERE occurred_on<p.d1),0)::text opening,
COALESCE(sum(in_quantity) FILTER(WHERE occurred_on>=p.d1),0)::text location_in,
COALESCE(sum(out_quantity) FILTER(WHERE occurred_on>=p.d1),0)::text location_out,
COALESCE(sum(in_quantity) FILTER(WHERE occurred_on>=p.d1 AND NOT internal_move),0)::text external_in,
COALESCE(sum(out_quantity) FILTER(WHERE occurred_on>=p.d1 AND NOT internal_move),0)::text external_out,
COALESCE(sum(in_quantity) FILTER(WHERE occurred_on>=p.d1 AND kind='OPENING'),0)::text opening_entries,
COALESCE(sum(in_quantity-out_quantity),0)::text closing,
count(*)::int source_rows FROM scope CROSS JOIN p GROUP BY item_id,location_id,unit,item_class ORDER BY item_id,location_id;
