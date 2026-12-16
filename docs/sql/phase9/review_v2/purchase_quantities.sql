WITH p AS(SELECT $1::jsonb f,($1::jsonb->>'from')::date d1,($1::jsonb->>'to_exclusive')::date d2)
SELECT l.unit,count(*)::int lines,sum(l.quantity)::text ordered_quantity FROM purchase_document_items l JOIN purchase_documents doc ON doc.id=l.document_id CROSS JOIN p
WHERE doc.status='REGISTERED' AND NOT l.removed AND doc.delivered_on>=d1 AND doc.delivered_on<d2
AND(p.f->>'vendor_id' IS NULL OR doc.vendor_id::text=p.f->>'vendor_id')
AND(p.f->>'department_id' IS NULL OR l.department_id::text=p.f->>'department_id')
GROUP BY l.unit ORDER BY l.unit;
