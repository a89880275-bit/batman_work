WITH p AS(SELECT $1::jsonb f,($1::jsonb->>'from')::date d1,($1::jsonb->>'to_exclusive')::date d2),
eligible_lines AS(SELECT l.*,doc.vendor_id,doc.delivered_on,doc.is_test FROM purchase_document_items l JOIN purchase_documents doc ON doc.id=l.document_id CROSS JOIN p
WHERE doc.status='REGISTERED' AND NOT l.removed AND doc.delivered_on>=d1 AND doc.delivered_on<d2
AND (p.f->>'vendor_id' IS NULL OR doc.vendor_id::text=p.f->>'vendor_id')
AND (p.f->>'department_id' IS NULL OR l.department_id::text=p.f->>'department_id')
AND (p.f->>'item_class' IS NULL OR l.item_snapshot->>'item_class'=p.f->>'item_class'))
SELECT count(DISTINCT document_id)::int document_count,count(*)::int source_lines,
sum(supply_amount)::text known_supply,sum(vat_amount)::text known_vat,sum(total_amount)::text known_total,
count(*) FILTER(WHERE supply_amount IS NULL OR vat_amount IS NULL OR total_amount IS NULL)::int incomplete_amount_rows,
count(*) FILTER(WHERE is_test)::int test_source_lines FROM eligible_lines;
