SELECT w.id,w.created_at,w.state_status,w.snapshot->>'assigned_user_id' assigned_user_id,
w.snapshot->>'department_id' department_id,w.snapshot->>'work_type_id' work_type_id,
w.snapshot->>'equipment_type_id' equipment_type_id,w.snapshot->>'equipment_asset_id' equipment_asset_id,
(w.is_new AND w.matches_end AND w.state_status<>'CANCELLED') new_valid,
(w.is_new AND w.matches_end AND w.state_status='COMPLETED') cohort_completed,
(w.pending_end AND w.matches_end) closing_pending,
(w.pending_open AND w.matches_open) opening_pending,
EXISTS(SELECT 1 FROM completion_events c WHERE c.repair_id=w.id) completed_in_period
FROM work_scope w ORDER BY w.id;
