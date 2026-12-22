import {assert,invalid} from './errors.mjs';
import {managerRead,currentManager} from './repairs.mjs';

export const weeklyWorkCodes=Object.freeze([
  '01','02','03','04','05','06','07','08','09','99','COLLECT','LOAN','RETURN'
]);
export const weeklyBasis='업무 발생일(서울 시간) 기준 · 월~토 · 승인된 업무구분 13개 · 취소 제외 · 조회 시점의 현재 상태';
const weekdays=['월','화','수','목','금','토'];

function date(value) {
  const day=new Date(value+'T00:00:00Z');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(+day)&&day.toISOString().slice(0,10)===value,
    invalid('조회 기준일을 확인해 주세요.'));
  return day;
}

function addDays(day,count) {
  const next=new Date(day);
  next.setUTCDate(next.getUTCDate()+count);
  return next;
}

export function weeklyPeriod(today,query) {
  const mode=query.get('week'),selected=query.get('date');
  assert(!(query.has('date')&&query.has('week'))&&(!query.has('week')||['current','previous'].includes(mode)),
    invalid('조회 주간을 확인해 주세요.'));
  const anchor=date(query.has('date')?selected:today);
  const weekday=anchor.getUTCDay();
  const offset=mode==='previous'||(!query.has('date')&&!mode&&weekday!==0)?-7:0;
  const monday=addDays(anchor,-((weekday+6)%7)+offset);
  const days=weekdays.map((weekday,index)=>{
    const day=addDays(monday,index);
    return {date:day.toISOString().slice(0,10),label:weekday+'('+ (day.getUTCMonth()+1)+'/'+day.getUTCDate()+')'};
  });
  const start=days[0].date,end=days.at(-1).date;
  const endExclusive=addDays(monday,6).toISOString().slice(0,10);
  return {start,end,endExclusive,days,inProgress:today>=start&&today<=end};
}

function emptyCounts() {
  return {days:[0,0,0,0,0,0],total:0,completed:0,pending:0};
}

export async function weeklyReport(db,actor,query) {
  managerRead(actor);
  return db.transaction(async tx=>{
    await currentManager(tx,actor);
    const {rows:[clock]}=await tx.query("SELECT now() AS observed_at,to_char(now() AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') AS today");
    const period=weeklyPeriod(clock.today,query);
    const {rows:cells}=await tx.query(`
      WITH grouped AS (
        SELECT e.id AS equipment_id, (r.requested_at AT TIME ZONE 'Asia/Seoul')::date AS work_date,
               count(*) AS total, count(*) FILTER (WHERE r.status='COMPLETED') AS completed
        FROM repair_requests r
        JOIN work_types w ON w.id=r.work_type_id
        LEFT JOIN equipment_types e ON e.id=r.equipment_type_id
        WHERE r.requested_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Seoul')
          AND r.requested_at < ($2::date::timestamp AT TIME ZONE 'Asia/Seoul')
          AND r.status <> 'CANCELLED'
          AND w.code=ANY($3::text[])
        GROUP BY e.id,work_date
      )
      SELECT e.id,e.name,to_char(g.work_date,'YYYY-MM-DD') AS work_date,g.total,g.completed
      FROM equipment_types e
      FULL JOIN grouped g ON g.equipment_id=e.id
      WHERE e.active OR g.total IS NOT NULL
      ORDER BY e.sort_order,e.code,g.work_date
    `,[period.start,period.endExclusive,weeklyWorkCodes]);
    const equipment=new Map(),totals=emptyCounts();
    for(const cell of cells){
      if(!equipment.has(cell.id))equipment.set(cell.id,{name:cell.name??'미분류',...emptyCounts()});
      if(!cell.work_date)continue;
      const index=period.days.findIndex(day=>day.date===cell.work_date);
      assert(index>=0,new Error("Weekly aggregate date outside the report period"));
      const total=Number(cell.total),completed=Number(cell.completed);
      for(const counts of [equipment.get(cell.id),totals]){
        counts.days[index]+=total;
        counts.total+=total;
        counts.completed+=completed;
        counts.pending+=total-completed;
      }
    }
    return {
      period, observedAt:new Date(clock.observed_at).toISOString(), basis:weeklyBasis,
      rows:[...equipment.values()],totals,
      completionRate:totals.total?Math.round(totals.completed*1000/totals.total)/10:null
    };
  });
}
