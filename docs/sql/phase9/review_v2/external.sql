WITH p AS(SELECT $1::jsonb f,($1::jsonb->>'from')::date d1,($1::jsonb->>'to_exclusive')::date d2)
SELECT count(*) FILTER(WHERE requested_on>=d1 AND requested_on<d2 AND status<>'CANCELLED')::int requested_work,
count(*) FILTER(WHERE completed_on>=d1 AND completed_on<d2 AND status<>'CANCELLED')::int repair_finished_work,
count(*) FILTER(WHERE status NOT IN('CLOSED','CANCELLED'))::int open_current,
sum(actual_cost) FILTER(WHERE completed_on>=d1 AND completed_on<d2 AND status<>'CANCELLED')::text known_actual_cost,
count(*) FILTER(WHERE completed_on>=d1 AND completed_on<d2 AND status<>'CANCELLED' AND actual_cost IS NULL)::int unknown_cost_rows
FROM external_repairs x CROSS JOIN p WHERE(p.f->>'vendor_id' IS NULL OR x.vendor_id::text=p.f->>'vendor_id');
