WITH p AS(SELECT $1::jsonb f)
SELECT l.unit,count(*)::int lines,COALESCE(sum(t.ordinary_undelivered),0)::text ordinary_undelivered,
COALESCE(sum(t.exchange_waiting),0)::text exchange_waiting,COALESCE(sum(t.bad_waiting_dispatch),0)::text bad_waiting_dispatch,
COALESCE(sum(t.dispatched_waiting_exchange),0)::text dispatched_waiting_exchange
FROM purchase_line_receipt_totals t JOIN purchase_documents doc ON doc.id=t.document_id JOIN purchase_document_items l ON l.id=t.document_item_id CROSS JOIN p
WHERE doc.status='REGISTERED' AND(p.f->>'vendor_id' IS NULL OR doc.vendor_id::text=p.f->>'vendor_id')
GROUP BY l.unit ORDER BY l.unit;
