-- REVIEW ONLY: SELECT CTE shared by summary and exact metric details. $1 is a bound JSON object.
WITH p AS (
 SELECT $1::jsonb f,
 (($1::jsonb->>'from')::date::timestamp AT TIME ZONE 'Asia/Seoul') t1,
 (($1::jsonb->>'to_exclusive')::date::timestamp AT TIME ZONE 'Asia/Seoul') t2,
 LEAST((($1::jsonb->>'to_exclusive')::date::timestamp AT TIME ZONE 'Asia/Seoul'),($1::jsonb->>'as_of')::timestamptz) cutoff,
 ($1::jsonb->>'known_at')::timestamptz known_at
), known_history AS (
 SELECT h.*,lag(h.snapshot) OVER(PARTITION BY repair_id ORDER BY changed_at,id) previous_snapshot
 FROM repair_history h CROSS JOIN p WHERE h.changed_at<p.known_at
), state_at_end AS (
 SELECT DISTINCT ON(h.repair_id) h.repair_id,h.snapshot,h.id,h.changed_at
 FROM known_history h CROSS JOIN p WHERE h.changed_at<p.cutoff ORDER BY h.repair_id,h.changed_at DESC,h.id DESC
), state_at_start AS (
 SELECT DISTINCT ON(h.repair_id) h.repair_id,h.snapshot
 FROM known_history h CROSS JOIN p WHERE h.changed_at<p.t1 ORDER BY h.repair_id,h.changed_at DESC,h.id DESC
), work_scope AS (
 SELECT r.id,r.created_at,e.snapshot,o.snapshot opening_snapshot,
 e.snapshot->>'status' state_status,
 ((p.f->>'department_id' IS NULL OR e.snapshot->>'department_id'=p.f->>'department_id')
AND (p.f->>'work_type_id' IS NULL OR e.snapshot->>'work_type_id'=p.f->>'work_type_id')
AND (p.f->>'equipment_type_id' IS NULL OR e.snapshot->>'equipment_type_id'=p.f->>'equipment_type_id')
AND (p.f->>'request_source' IS NULL OR e.snapshot->>'request_source'=p.f->>'request_source') AND (p.f->>'staff_id' IS NULL OR e.snapshot->>'assigned_user_id'=p.f->>'staff_id')) matches_end,
 ((p.f->>'department_id' IS NULL OR o.snapshot->>'department_id'=p.f->>'department_id')
AND (p.f->>'work_type_id' IS NULL OR o.snapshot->>'work_type_id'=p.f->>'work_type_id')
AND (p.f->>'equipment_type_id' IS NULL OR o.snapshot->>'equipment_type_id'=p.f->>'equipment_type_id')
AND (p.f->>'request_source' IS NULL OR o.snapshot->>'request_source'=p.f->>'request_source') AND (p.f->>'staff_id' IS NULL OR o.snapshot->>'assigned_user_id'=p.f->>'staff_id')) matches_open,
 (r.created_at>=p.t1 AND r.created_at<p.cutoff) is_new,
 (e.snapshot->>'status' IN('REQUESTED','ACCEPTED','IN_PROGRESS')) pending_end,
 (o.snapshot->>'status' IN('REQUESTED','ACCEPTED','IN_PROGRESS')) pending_open
 FROM repair_requests r CROSS JOIN p LEFT JOIN state_at_end e ON e.repair_id=r.id LEFT JOIN state_at_start o ON o.repair_id=r.id WHERE r.created_at<p.known_at
), completion_events AS (
 SELECT h.*, (h.snapshot->>'completed_at')::timestamptz effective_at,
 CASE WHEN h.snapshot->>'accepted_at' IS NOT NULL AND (h.snapshot->>'completed_at')::timestamptz>=(h.snapshot->>'accepted_at')::timestamptz
 THEN extract(epoch FROM ((h.snapshot->>'completed_at')::timestamptz-(h.snapshot->>'accepted_at')::timestamptz))/3600 END elapsed_hours
 FROM known_history h CROSS JOIN p
 WHERE h.new_status='COMPLETED' AND h.previous_status IS DISTINCT FROM 'COMPLETED'
 AND h.snapshot->>'completed_at' IS NOT NULL
 AND (h.snapshot->>'completed_at')::timestamptz>=p.t1 AND (h.snapshot->>'completed_at')::timestamptz<p.cutoff
 AND ((p.f->>'department_id' IS NULL OR h.snapshot->>'department_id'=p.f->>'department_id')
AND (p.f->>'work_type_id' IS NULL OR h.snapshot->>'work_type_id'=p.f->>'work_type_id')
AND (p.f->>'equipment_type_id' IS NULL OR h.snapshot->>'equipment_type_id'=p.f->>'equipment_type_id')
AND (p.f->>'request_source' IS NULL OR h.snapshot->>'request_source'=p.f->>'request_source') AND (p.f->>'staff_id' IS NULL OR h.snapshot->>'completed_by'=p.f->>'staff_id'))
 AND NOT EXISTS(SELECT 1 FROM state_at_end e WHERE e.repair_id=h.repair_id AND e.snapshot->>'status'='CANCELLED')
), delta_events AS (
 SELECT h.*,
 CASE WHEN h.snapshot->>'status' IN('REQUESTED','ACCEPTED','IN_PROGRESS') AND ((p.f->>'department_id' IS NULL OR h.snapshot->>'department_id'=p.f->>'department_id')
AND (p.f->>'work_type_id' IS NULL OR h.snapshot->>'work_type_id'=p.f->>'work_type_id')
AND (p.f->>'equipment_type_id' IS NULL OR h.snapshot->>'equipment_type_id'=p.f->>'equipment_type_id')
AND (p.f->>'request_source' IS NULL OR h.snapshot->>'request_source'=p.f->>'request_source') AND (p.f->>'staff_id' IS NULL OR h.snapshot->>'assigned_user_id'=p.f->>'staff_id')) THEN 1 ELSE 0 END
 -CASE WHEN h.previous_snapshot->>'status' IN('REQUESTED','ACCEPTED','IN_PROGRESS') AND ((p.f->>'department_id' IS NULL OR h.previous_snapshot->>'department_id'=p.f->>'department_id')
AND (p.f->>'work_type_id' IS NULL OR h.previous_snapshot->>'work_type_id'=p.f->>'work_type_id')
AND (p.f->>'equipment_type_id' IS NULL OR h.previous_snapshot->>'equipment_type_id'=p.f->>'equipment_type_id')
AND (p.f->>'request_source' IS NULL OR h.previous_snapshot->>'request_source'=p.f->>'request_source') AND (p.f->>'staff_id' IS NULL OR h.previous_snapshot->>'assigned_user_id'=p.f->>'staff_id')) THEN 1 ELSE 0 END pending_delta
 FROM known_history h CROSS JOIN p WHERE changed_at>=p.t1 AND changed_at<p.cutoff
), history_quality AS (
 SELECT repair_id,min((snapshot->>'version')::int) first_version,max((snapshot->>'version')::int) last_version,
 count(DISTINCT snapshot->>'version') version_count,count(*) FILTER(WHERE snapshot->>'version' IS NULL) unversioned_rows
 FROM known_history GROUP BY repair_id
), quality AS (
 SELECT count(*) FILTER(WHERE r.created_at<p.cutoff AND e.repair_id IS NULL)::int missing_state,
 count(*) FILTER(WHERE h.first_version<>1)::int missing_initial_version,
 count(*) FILTER(WHERE h.last_version<>h.version_count)::int version_gap_rows,
 count(*) FILTER(WHERE h.unversioned_rows>0)::int unversioned_history_rows
 FROM repair_requests r CROSS JOIN p LEFT JOIN state_at_end e ON e.repair_id=r.id LEFT JOIN history_quality h ON h.repair_id=r.id WHERE r.created_at<p.known_at
)
