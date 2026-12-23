import {assert,denied,invalid} from './errors.mjs';
import {currentManager} from './repairs.mjs';
import {weeklyWorkCodes} from './weekly-report.mjs';

const dayMs=86400000;
const dayKey=ms=>new Date(ms).toISOString().slice(0,10);
const parseDay=value=>{
 const ms=Date.parse(value+'T00:00:00Z');
 assert(/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(ms)&&dayKey(ms)===value,invalid('조회일자를 확인해 주세요.'));
 return ms;
};

export function executivePeriod(observedAt,query){
 const now=Date.parse(observedAt)+9*3600000,today=parseDay(dayKey(now));
 const mode=query.get('period')||'month';
 assert(['today','week','previous-week','month','previous-month','year','custom'].includes(mode),invalid('조회기간을 확인해 주세요.'));
 let start,end,previousStart,previousEnd;
 const date=new Date(today),year=date.getUTCFullYear(),month=date.getUTCMonth();
 if(mode==='today'){start=today;end=start+dayMs;previousStart=start-dayMs;previousEnd=start;}
 if(mode==='week'||mode==='previous-week'){
  start=today-((date.getUTCDay()+6)%7)*dayMs-(mode==='previous-week'?7*dayMs:0);
  end=start+6*dayMs;previousStart=start-7*dayMs;previousEnd=previousStart+6*dayMs;
 }
 if(mode==='month'||mode==='previous-month'){
  start=Date.UTC(year,month-(mode==='previous-month'?1:0),1);end=Date.UTC(new Date(start).getUTCFullYear(),new Date(start).getUTCMonth()+1,1);
  previousStart=Date.UTC(new Date(start).getUTCFullYear(),new Date(start).getUTCMonth()-1,1);previousEnd=start;
 }
 if(mode==='year'){start=Date.UTC(year,0,1);end=Date.UTC(year+1,0,1);previousStart=Date.UTC(year-1,0,1);previousEnd=start;}
 if(mode==='custom'){
  start=parseDay(query.get('from')||'');end=parseDay(query.get('to')||'')+dayMs;
  assert(start<end&&end-start<=5*366*dayMs,invalid('기간은 시작일부터 최대 5년까지 선택해 주세요.'));
  previousStart=start-(end-start);previousEnd=start;
 }
 const effectiveEnd=Math.min(end,now),elapsed=Math.max(0,effectiveEnd-start);
 const inProgress=now>=start&&now<end;
 // Completed calendar periods use their preceding full calendar period.
 let comparisonEnd=inProgress?Math.min(previousEnd,previousStart+elapsed):previousEnd;
 if(mode==='year'&&inProgress){
  const current=new Date(now),m=current.getUTCMonth();
  const d=Math.min(current.getUTCDate(),new Date(Date.UTC(year-1,m+1,0)).getUTCDate());
  comparisonEnd=Date.UTC(year-1,m,d,current.getUTCHours(),current.getUTCMinutes(),current.getUTCSeconds(),current.getUTCMilliseconds());
 }
 const stamp=ms=>new Date(ms-9*3600000).toISOString();
 return {mode,start:dayKey(start),end:dayKey(end-dayMs),endExclusive:dayKey(end),
  effectiveEnd:stamp(Math.max(start,effectiveEnd)),startAt:stamp(start),
  previousStart:dayKey(previousStart),previousEnd:dayKey(comparisonEnd>previousStart?comparisonEnd-1:previousStart),
  previousStartAt:stamp(previousStart),previousEndAt:stamp(comparisonEnd),
  inProgress,excludeSunday:['week','previous-week'].includes(mode),
  observedAt,today:dayKey(today)};
}

function trendBuckets(period,rows){
 const start=parseDay(period.start),end=Math.min(parseDay(period.end)+dayMs,Date.parse(period.observedAt)+9*3600000);
 const days=Math.max(0,Math.ceil((end-start)/dayMs)),unit=days<=31?'day':days<=120?'week':'month';
 const buckets=new Map();
 const keyFor=day=>unit==='day'?day:unit==='week'?dayKey(parseDay(day)-((new Date(parseDay(day)).getUTCDay()+6)%7)*dayMs):day.slice(0,7)+'-01';
 for(let ms=start;ms<end;ms+=dayMs){
  if(period.excludeSunday&&new Date(ms).getUTCDay()===0)continue;
  const day=dayKey(ms),key=keyFor(day);
  if(!buckets.has(key))buckets.set(key,{start:day,end:day,occurred:0,completed:0});
  buckets.get(key).end=day;
 }
 for(const row of rows){const bucket=buckets.get(keyFor(row.work_day));if(bucket)bucket[row.kind]=Number(row.count);}
 // SQL returns daily rows, so weekly/monthly buckets need accumulation rather than assignment.
 if(unit!=='day'){
  for(const bucket of buckets.values()){bucket.occurred=0;bucket.completed=0;}
  for(const row of rows){const bucket=buckets.get(keyFor(row.work_day));if(bucket)bucket[row.kind]+=Number(row.count);}
 }
 return {unit,rows:[...buckets.values()]};
}

export async function executiveOverview(db,actor,query){
 assert(['ADMIN','MANAGER_VIEWER'].includes(actor.user_type),denied());
 return db.transaction(async tx=>{
  await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await currentManager(tx,actor);
  const clock=(await tx.query("SELECT now() observed_at,COALESCE((SELECT (value#>>'{}')::int FROM system_settings WHERE key='long_pending_days'),7) long_days")).rows[0];
  const period=executivePeriod(new Date(clock.observed_at).toISOString(),query);
  const args=[period.startAt,period.effectiveEnd,period.previousStartAt,period.previousEndAt,weeklyWorkCodes];
  const periodQuery=sql=>tx.query("WITH parameters AS (SELECT $1::timestamptz a,$2::timestamptz b,$3::timestamptz c,$4::timestamptz d,$5::text[] codes) "+(sql.startsWith('WITH ')?','+sql.slice(5):sql),args);
  const scope=" FROM repair_requests r JOIN work_types w ON w.id=r.work_type_id WHERE w.code=ANY($5::text[]) AND r.status<>'CANCELLED'";
  const current="r.requested_at >= $1::timestamptz AND r.requested_at < $2::timestamptz";
  const previous="r.requested_at >= $3::timestamptz AND r.requested_at < $4::timestamptz";
  const sunday=period.excludeSunday?" AND EXTRACT(DOW FROM r.requested_at AT TIME ZONE 'Asia/Seoul')<>0":'';
  const kpi=(await periodQuery("SELECT count(*) FILTER(WHERE "+current+sunday+")::int occurred,count(*) FILTER(WHERE "+current+sunday+" AND r.status='COMPLETED')::int completed,count(*) FILTER(WHERE "+current+sunday+" AND r.status IN('REQUESTED','ACCEPTED','IN_PROGRESS'))::int pending,count(*) FILTER(WHERE "+previous+sunday+")::int previous"+scope+" AND (("+current+") OR ("+previous+"))")).rows[0];
  const actual=(await periodQuery("SELECT count(*)::int count"+scope+" AND r.status='COMPLETED' AND r.completed_at >= $1::timestamptz AND r.completed_at < $2::timestamptz"+(period.excludeSunday?" AND EXTRACT(DOW FROM r.completed_at AT TIME ZONE 'Asia/Seoul')<>0":''))).rows[0];
  kpi.actualCompleted=actual.count;kpi.completionRate=kpi.occurred?Math.round(kpi.completed*1000/kpi.occurred)/10:null;
  kpi.changeRate=kpi.previous?Math.round((kpi.occurred-kpi.previous)*1000/kpi.previous)/10:null;
  assert(kpi.completed+kpi.pending===kpi.occurred,new Error('Executive KPI mismatch'));
  const pendingScope=" FROM repair_requests r JOIN work_types w ON w.id=r.work_type_id WHERE w.code=ANY($1::text[]) AND r.status IN('REQUESTED','ACCEPTED','IN_PROGRESS')";
  const attention=(await tx.query("SELECT count(*)::int pending,count(*) FILTER(WHERE r.request_source='WEB' AND r.status='REQUESTED')::int \"newRequests\",count(*) FILTER(WHERE r.assigned_user_id IS NULL)::int unassigned,count(*) FILTER(WHERE (now() AT TIME ZONE 'Asia/Seoul')::date-(r.requested_at AT TIME ZONE 'Asia/Seoul')::date >= $2)::int overdue"+pendingScope,[weeklyWorkCodes,clock.long_days])).rows[0];
  const overdue=(await tx.query("SELECT r.id,r.repair_no,d.name department_name,e.name equipment_name,r.symptom,r.resolution,r.remarks,u.display_name assigned_name,r.requested_at,r.status,(now() AT TIME ZONE 'Asia/Seoul')::date-(r.requested_at AT TIME ZONE 'Asia/Seoul')::date elapsed_days FROM repair_requests r JOIN work_types w ON w.id=r.work_type_id JOIN departments d ON d.id=r.department_id LEFT JOIN equipment_types e ON e.id=r.equipment_type_id LEFT JOIN users u ON u.id=r.assigned_user_id WHERE w.code=ANY($1::text[]) AND r.status IN('REQUESTED','ACCEPTED','IN_PROGRESS') AND (now() AT TIME ZONE 'Asia/Seoul')::date-(r.requested_at AT TIME ZONE 'Asia/Seoul')::date >= $2 ORDER BY r.requested_at,r.id LIMIT 8",[weeklyWorkCodes,clock.long_days])).rows;
  const trendRows=(await periodQuery("SELECT to_char(r.requested_at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') AS work_day,'occurred' kind,count(*)::int count"+scope+" AND "+current+sunday+" GROUP BY work_day UNION ALL SELECT to_char(r.completed_at AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') AS work_day,'completed' kind,count(*)::int count"+scope+" AND r.status='COMPLETED' AND r.completed_at >= $1::timestamptz AND r.completed_at < $2::timestamptz"+(period.excludeSunday?" AND EXTRACT(DOW FROM r.completed_at AT TIME ZONE 'Asia/Seoul')<>0":'')+" GROUP BY work_day")).rows;
  const breakdown=(await periodQuery("WITH selected AS(SELECT r.equipment_type_id,r.department_id"+scope+" AND "+current+sunday+" AND w.operation_kind='REPAIR') SELECT 'equipment' kind,e.id,e.name,count(*)::int count FROM selected s LEFT JOIN equipment_types e ON e.id=s.equipment_type_id GROUP BY e.id,e.name UNION ALL SELECT 'department' kind,d.id,d.name,count(*)::int count FROM selected s LEFT JOIN departments d ON d.id=s.department_id GROUP BY d.id,d.name")).rows;
  const equipment=breakdown.filter(x=>x.kind==='equipment').sort((a,b)=>b.count-a.count||String(a.name).localeCompare(String(b.name),'ko'));
  const repairCount=equipment.reduce((sum,row)=>sum+row.count,0);
  for(const row of equipment)row.share=repairCount?Math.round(row.count*1000/repairCount)/10:0;
  const departments=breakdown.filter(x=>x.kind==='department').sort((a,b)=>b.count-a.count||String(a.name).localeCompare(String(b.name),'ko')).slice(0,5);
  const staff=(await periodQuery("SELECT u.id,u.display_name,u.user_type,u.active,count(*) FILTER(WHERE "+current+sunday+")::int total,count(*) FILTER(WHERE "+current+sunday+" AND r.status='COMPLETED')::int completed,count(*) FILTER(WHERE "+current+sunday+" AND r.status IN('REQUESTED','ACCEPTED','IN_PROGRESS'))::int pending,count(*) FILTER(WHERE r.status IN('REQUESTED','ACCEPTED','IN_PROGRESS'))::int current_pending FROM repair_requests r JOIN work_types w ON w.id=r.work_type_id JOIN users u ON u.id=r.assigned_user_id WHERE w.code=ANY($5::text[]) AND r.status<>'CANCELLED' AND u.user_type IN('ADMIN','TECHNICIAN') AND (("+current+sunday+") OR r.status IN('REQUESTED','ACCEPTED','IN_PROGRESS')) GROUP BY u.id,u.display_name,u.user_type,u.active ORDER BY u.display_name,u.id")).rows;
  const historical=(await periodQuery("SELECT count(*) FILTER(WHERE r.assigned_user_id IS NULL)::int unassigned,count(*) FILTER(WHERE u.user_type='MANAGER_VIEWER')::int former_staff"+scope.replace(" WHERE"," LEFT JOIN users u ON u.id=r.assigned_user_id WHERE")+" AND "+current+sunday)).rows[0];
  const assetRows=(await tx.query('SELECT status,count(*)::int count FROM equipment_assets GROUP BY status')).rows;
  const assetCount=states=>assetRows.filter(x=>states.includes(x.status)).reduce((sum,row)=>sum+row.count,0);
  const assets={total:assetRows.filter(x=>x.status!=='RETIRED').reduce((s,r)=>s+r.count,0),used:assetCount(['INSTALLED','LOANED']),repair:assetCount(['UNDER_REPAIR','EXTERNAL_REPAIR']),stored:assetCount(['STANDBY','COLLECTED']),retired:assetCount(['RETIRED']),states:assetRows};
  const dataAvailability={workRecords:Number((await tx.query("SELECT count(*)::int count FROM repair_requests r JOIN work_types w ON w.id=r.work_type_id WHERE r.status<>'CANCELLED' AND w.code=ANY($1::text[])",[weeklyWorkCodes])).rows[0].count)};
  const through=dayKey(Date.parse(period.effectiveEnd)+9*3600000-1);
  const dates=[period.start,through];
  const purchase=(await tx.query("SELECT count(*)::int documents,COALESCE(sum(lines.total),0)::text amount FROM purchase_documents p LEFT JOIN LATERAL(SELECT sum(l.total_amount) total FROM purchase_document_items l WHERE l.document_id=p.id AND NOT l.removed) lines ON true WHERE p.status='REGISTERED' AND p.delivered_on BETWEEN $1::date AND $2::date",dates)).rows[0];
  const inspection=(await tx.query("SELECT count(*) FILTER(WHERE r.status='DRAFT')::int waiting,count(*) FILTER(WHERE r.status='CONFIRMED' AND r.received_on BETWEEN $1::date AND $2::date)::int completed FROM goods_receipts r JOIN purchase_documents p ON p.id=r.document_id WHERE p.status='REGISTERED'",dates)).rows[0];
  const shortages=(await tx.query("WITH stock AS(SELECT m.id,COALESCE(p.safety_quantity,g.safety_quantity) safety,COALESCE(b.quantity,0) quantity FROM item_master m CROSS JOIN inventory_locations l LEFT JOIN inventory_balances b ON b.item_id=m.id AND b.location_id=l.id LEFT JOIN inventory_policies p ON p.item_id=m.id AND p.location_id=l.id LEFT JOIN inventory_policies g ON g.item_id=m.id AND g.location_id IS NULL WHERE m.active AND m.inventory_enabled AND m.management_mode<>'NON_STOCK' AND(l.active OR COALESCE(b.quantity,0)<>0)) SELECT (SELECT count(*)::int FROM item_master WHERE active AND inventory_enabled AND management_mode<>'NON_STOCK') managed_items,count(DISTINCT id) FILTER(WHERE quantity<safety)::int shortage_items,count(*) FILTER(WHERE quantity<safety)::int shortage_positions,count(DISTINCT id) FILTER(WHERE safety IS NULL)::int unconfigured_items FROM stock")).rows[0];
  const movements=(await tx.query("SELECT m.id,m.code,m.name,m.unit,COALESCE(sum(t.in_quantity),0)::text incoming,COALESCE(sum(t.out_quantity),0)::text outgoing FROM inventory_transactions t JOIN item_master m ON m.id=t.item_id WHERE t.occurred_on BETWEEN $1::date AND $2::date GROUP BY m.id,m.code,m.name,m.unit ORDER BY m.code,m.id LIMIT 21",dates)).rows;
  return {period,kpi,dataAvailability,attention:{...attention,longDays:clock.long_days,inspectionWaiting:inspection.waiting},overdue,trend:trendBuckets(period,trendRows),
   equipment,departments,repairCount,staff,historical,assets,purchase,inspection,inventory:{...shortages,movements:movements.slice(0,20),hasMore:movements.length>20},
   deferred:{repeatFailure:'판정 기준 협의 중',replacement:'판정 기준 협의 중'}};
 });
}

