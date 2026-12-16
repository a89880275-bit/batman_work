-- 9-A~9-D READ ONLY REVIEW. $1 JSON: from, to_exclusive; timezone Asia/Seoul.
WITH cfg AS (SELECT ($1::jsonb->>'from')::date d1,($1::jsonb->>'to_exclusive')::date d2), eligible AS(SELECT x.* FROM external_repairs x CROSS JOIN cfg WHERE requested_on>=d1 AND requested_on<d2)
SELECT count(*)::int requested,count(*) FILTER(WHERE status='CANCELLED')::int cancelled,count(*) FILTER(WHERE status NOT IN('CLOSED','CANCELLED'))::int current_open_in_cohort,sum(actual_cost)::text known_actual_cost,count(*) FILTER(WHERE actual_cost IS NULL)::int unknown_actual_cost FROM eligible;
