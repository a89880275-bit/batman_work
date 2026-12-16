-- 9-A~9-D READ ONLY REVIEW. $1 JSON: from, to_exclusive; timezone Asia/Seoul.
WITH cfg AS (SELECT ($1::jsonb->>'from')::date d1,($1::jsonb->>'to_exclusive')::date d2), scope AS(SELECT r.*,w.operation_kind,(r.requested_at AT TIME ZONE 'Asia/Seoul')::date reqday,(r.completed_at AT TIME ZONE 'Asia/Seoul')::date endday FROM repair_requests r JOIN work_types w ON w.id=r.work_type_id)
SELECT count(*) FILTER(WHERE reqday>=d1 AND reqday<d2 AND status<>'CANCELLED')::int requested,
count(*) FILTER(WHERE endday>=d1 AND endday<d2 AND status='COMPLETED')::int completed,
count(*) FILTER(WHERE status IN('REQUESTED','ACCEPTED','IN_PROGRESS'))::int pending_current,
count(*) FILTER(WHERE reqday>=d1 AND reqday<d2 AND status='CANCELLED')::int cancelled_in_request_cohort,
count(*) FILTER(WHERE endday>=d1 AND endday<d2 AND status='COMPLETED' AND completed_by IS NULL)::int missing_completer,
count(*) FILTER(WHERE reqday>=d1 AND reqday<d2 AND status<>'CANCELLED' AND equipment_asset_id IS NULL)::int unlinked_asset_requests,
count(*) FILTER(WHERE (reqday>=d1 AND reqday<d2) OR (endday>=d1 AND endday<d2))::int source_rows
FROM scope CROSS JOIN cfg;
