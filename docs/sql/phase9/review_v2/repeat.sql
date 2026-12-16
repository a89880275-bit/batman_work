WITH p AS(SELECT $1::jsonb f,($1::jsonb->>'as_of')::timestamptz cutoff,($1::jsonb->>'known_at')::timestamptz known_at),
state AS(SELECT DISTINCT ON(h.repair_id) h.repair_id,h.snapshot FROM repair_history h CROSS JOIN p WHERE h.changed_at<p.cutoff AND h.changed_at<p.known_at ORDER BY h.repair_id,h.changed_at DESC,h.id DESC),
r AS(SELECT x.repair_id,(x.snapshot->>'equipment_asset_id')::uuid equipment_asset_id FROM state x JOIN work_types w ON w.id=(x.snapshot->>'work_type_id')::uuid CROSS JOIN p
WHERE w.operation_kind='REPAIR' AND x.snapshot->>'status'<>'CANCELLED' AND x.snapshot->>'equipment_asset_id' IS NOT NULL
AND (x.snapshot->>'requested_at')::timestamptz>=p.cutoff-make_interval(days=>COALESCE((p.f->>'repeat_days')::int,30)) AND (x.snapshot->>'requested_at')::timestamptz<p.cutoff)
SELECT equipment_asset_id,count(DISTINCT repair_id)::int independent_faults FROM r GROUP BY equipment_asset_id
HAVING count(DISTINCT repair_id)>=(SELECT COALESCE((f->>'repeat_count')::int,3) FROM p) ORDER BY equipment_asset_id;
