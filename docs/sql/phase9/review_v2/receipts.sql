WITH p AS(SELECT $1::jsonb f,($1::jsonb->>'from')::date d1,($1::jsonb->>'to_exclusive')::date d2)
SELECT l.unit,count(*)::int receipt_lines,sum(i.received_quantity)::text physical_received,
sum(i.good_quantity)::text normal_received,sum(i.bad_quantity)::text bad_occurrences,
COALESCE(sum(i.received_quantity) FILTER(WHERE i.kind='INITIAL'),0)::text initial_received,
COALESCE(sum(i.received_quantity) FILTER(WHERE i.kind='EXCHANGE'),0)::text exchange_physical_received,
COALESCE(sum(i.good_quantity) FILTER(WHERE i.kind='EXCHANGE'),0)::text exchange_good_received
FROM goods_receipt_items i JOIN goods_receipts r ON r.id=i.receipt_id JOIN purchase_document_items l ON l.id=i.document_item_id JOIN purchase_documents doc ON doc.id=l.document_id CROSS JOIN p
WHERE r.status='CONFIRMED' AND doc.status='REGISTERED' AND NOT l.removed AND r.received_on>=d1 AND r.received_on<d2
AND(p.f->>'vendor_id' IS NULL OR doc.vendor_id::text=p.f->>'vendor_id')
GROUP BY l.unit ORDER BY l.unit;
