-- 9-A~9-D READ ONLY REVIEW. $1 JSON: from, to_exclusive; timezone Asia/Seoul.
WITH cfg AS (SELECT ($1::jsonb->>'from')::date d1,($1::jsonb->>'to_exclusive')::date d2), eligible AS(SELECT j.* FROM equipment_jobs j JOIN repair_requests r ON r.id=j.repair_id CROSS JOIN cfg WHERE r.status='COMPLETED' AND j.applied_at IS NOT NULL AND (j.applied_at AT TIME ZONE 'Asia/Seoul')::date>=d1 AND (j.applied_at AT TIME ZONE 'Asia/Seoul')::date<d2),
assets AS(SELECT e.repair_id,m.asset_id FROM eligible e JOIN equipment_movements m ON m.repair_id=e.repair_id GROUP BY e.repair_id,m.asset_id)
SELECT e.kind,count(*)::int work_count,(SELECT count(*)::int FROM assets a JOIN eligible q ON q.repair_id=a.repair_id WHERE q.kind=e.kind) affected_asset_count FROM eligible e GROUP BY e.kind ORDER BY e.kind;
