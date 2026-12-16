WITH p AS(SELECT $1::jsonb f,(($1::jsonb->>'from')::date::timestamp AT TIME ZONE 'Asia/Seoul') t1,(($1::jsonb->>'to_exclusive')::date::timestamp AT TIME ZONE 'Asia/Seoul') t2,($1::jsonb->>'known_at')::timestamptz known_at),
m AS(SELECT DISTINCT x.repair_id,x.asset_id,x.kind FROM equipment_movements x CROSS JOIN p
WHERE x.effective_at>=p.t1 AND x.effective_at<p.t2 AND x.created_at<p.known_at
AND (p.f->>'department_id' IS NULL OR COALESCE(x.to_department_id,x.from_department_id)::text=p.f->>'department_id'))
SELECT kind,count(DISTINCT repair_id)::int work_count,count(*)::int equipment_units FROM m
WHERE kind IN('INSTALL','REPLACE_IN','REPLACE_OUT','MOVE','COLLECT','LOAN','RETURN') GROUP BY kind ORDER BY kind;
