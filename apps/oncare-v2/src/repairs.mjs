import { createHash } from 'node:crypto';
import { assert,denied,invalid,AppError } from './errors.mjs';
import { conflict,notFound,audit } from './store.mjs';
import * as v from './validation.mjs';
import {onRepairChange} from './notifications.mjs';
import {equipmentLifecycle,equipmentLock} from './equipment-effects.mjs';
export const statuses=['REQUESTED','ACCEPTED','IN_PROGRESS','COMPLETED','CANCELLED'];
const pending=['REQUESTED','ACCEPTED','IN_PROGRESS'];
const editable=['request_source','department_id','requester_name','work_type_id','equipment_type_id','equipment_asset_id','equipment_location','manufacturer','model_name','asset_no','symptom','resolution','public_resolution','detail_status_id','cost_type','requested_at','remarks'];
const textLimits={requester_name:100,equipment_location:200,manufacturer:100,model_name:100,asset_no:100,symptom:3000,resolution:5000,public_resolution:2000,remarks:2000};
export function managerRead(actor){assert(['ADMIN','TECHNICIAN','MANAGER_VIEWER'].includes(actor.user_type),denied());}
export function staff(actor){assert(['ADMIN','TECHNICIAN'].includes(actor.user_type),denied());}
function instant(value){assert(typeof value==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value)),invalid('일시와 시간대를 확인해 주세요.'));return new Date(value).toISOString();}
function past(value){const result=instant(value);assert(Date.parse(result)<=Date.now(),invalid('미래 일시는 입력할 수 없습니다.'));return result;}
function dateOnly(value){const parsed=new Date(value+'T00:00:00Z');assert(/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value,invalid('조회 날짜를 확인해 주세요.'));return value;}
function input(body,keys){v.fields(body,keys);const out={};for(const key of editable){if(!Object.hasOwn(body,key))continue;
 if(Object.hasOwn(textLimits,key))out[key]=v.text(body[key],textLimits[key],{required:key==='symptom'});
 else if(['department_id','work_type_id','equipment_type_id'].includes(key))out[key]=v.uuid(body[key]);
 else if(key==='detail_status_id')out[key]=body[key]?v.uuid(body[key]):null;
 else if(key==='equipment_asset_id')out[key]=body[key]?v.uuid(body[key]):null;
 else if(key==='request_source')out[key]=v.enumValue(body[key],['PHONE','DIRECT']);
 else if(key==='cost_type')out[key]=v.enumValue(body[key],['UNKNOWN','PAID','FREE']);
 else if(key==='requested_at')out[key]=past(body[key]);
}return out;}
export async function currentStaff(tx,actor){return currentManager(tx,actor,false);}
export async function currentManager(tx,actor,readOnly=true){
 const row=(await tx.query('SELECT active,user_type,credential_version,must_change_password FROM users WHERE id=$1 FOR SHARE',[actor.id])).rows[0];
 assert(row?.active&&row.user_type===actor.user_type&&(readOnly?['ADMIN','TECHNICIAN','MANAGER_VIEWER']:['ADMIN','TECHNICIAN']).includes(row.user_type)&&!row.must_change_password&&row.credential_version===actor.credential_version,denied());
 if(actor.session_hash)assert((await tx.query('SELECT 1 FROM auth_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now()',[actor.session_hash])).rows[0],denied());
}
export async function references(tx,next,before={}){
 if(next.equipment_asset_id){const a=(await tx.query('SELECT equipment_type_id FROM equipment_assets WHERE id=$1',[next.equipment_asset_id])).rows[0];assert(a&&a.equipment_type_id===next.equipment_type_id,invalid('개별 장비와 장비구분이 일치하지 않습니다.'));}
 for(const [key,table]of [['department_id','departments'],['work_type_id','work_types'],['equipment_type_id','equipment_types'],['detail_status_id','progress_codes'],['assigned_user_id','users'],['completed_by','users']]){
  if(!next[key])continue;const r=(await tx.query(`SELECT * FROM ${table} WHERE id=$1 FOR SHARE`,[next[key]])).rows[0];
  assert(r&&(r.active||before[key]===next[key]),invalid('사용 중인 부서·코드·담당자를 선택해 주세요.'));
  if(table==='users'&&before[key]!==next[key])assert(['ADMIN','TECHNICIAN'].includes(r.user_type)&&r.active&&(key!=='assigned_user_id'||r.is_assignable),invalid('담당자는 활성 수리팀 또는 관리자여야 합니다.'));
 }
}
// 성공 결과와 본문 해시를 함께 저장합니다. 같은 키·다른 본문은 충돌이며 실패한 명령은 롤백됩니다.
export async function command(db,actor,body,kind,id,fn,authorize=currentStaff){if(authorize===currentStaff)staff(actor);const key=v.uuid(body.command_id),hash=createHash('sha256').update(JSON.stringify({kind,id,body})).digest('hex');
 return db.transaction(async tx=>{await authorize(tx,actor);await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',[actor.id+key]);
 const old=(await tx.query('SELECT * FROM repair_commands WHERE actor_id=$1 AND command_id=$2',[actor.id,key])).rows[0];
 if(old){assert(old.payload_hash===hash,new AppError(409,'IDEMPOTENCY_CONFLICT','같은 저장키의 내용이 달라졌습니다. 새 작업으로 등록해 주세요.'));return old.response;}
 const result=await fn(tx);await tx.query('INSERT INTO repair_commands(actor_id,command_id,payload_hash,response) VALUES($1,$2,$3,$4::jsonb)',[actor.id,key,hash,JSON.stringify(result)]);return result;});
}
export async function record(tx,actor,kind,before,next,note,correlation){
 await equipmentLifecycle(tx,actor,kind,before,next);
 const changed={};for(const key of Object.keys(next))if(!['updated_at','version'].includes(key)&&JSON.stringify(before?.[key]??null)!==JSON.stringify(next[key]))changed[key]={before:before?.[key]??null,after:next[key]};
 await tx.query(`INSERT INTO repair_history(repair_id,action_type,previous_status,new_status,previous_assigned_user_id,new_assigned_user_id,change_summary,work_note,snapshot,changed_by)
 VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10)`,[next.id,kind,before?.status||null,next.status,before?.assigned_user_id||null,next.assigned_user_id,JSON.stringify(changed),note||'',JSON.stringify(next),actor.id]);
 // 감사로그에는 자유입력 본문 대신 식별자·상태·버전만 남깁니다. 업무 전문은 권한 보호된 처리이력에 보존합니다.
 await audit(tx,actor,'REPAIR_'+kind,'repair_requests',next.id,before?{id:before.id,version:before.version}:null,{id:next.id,version:next.version},'SUCCESS',correlation);
 await onRepairChange(tx,actor,kind,before,next);
}
export async function createRepair(db,actor,body,quick,correlation){
 const data=input(body,[...editable,'assigned_user_id','completed_by','completed_at','command_id']);
 for(const key of ['request_source','department_id','work_type_id','equipment_type_id','symptom','requested_at'])assert(data[key],invalid('접수일시·경로·부서·업무·장비·의뢰내용을 입력해 주세요.'));
 data.assigned_user_id=v.uuid(body.assigned_user_id);data.registration_type=quick?'QUICK_COMPLETE':'NORMAL';data.status=quick?'COMPLETED':'ACCEPTED';
 if(quick){data.completed_at=past(body.completed_at);data.completed_by=v.uuid(body.completed_by);assert(data.resolution?.trim(),invalid('처리내용을 입력해 주세요.'));assert(Date.parse(data.completed_at)>=Date.parse(data.requested_at),invalid('완료일시는 업무 발생일시 이후여야 합니다.'));data.detail_status_id=null;}
 else{assert(body.completed_at===undefined&&body.completed_by===undefined,invalid());data.accepted_at=data.requested_at;}
 return command(db,actor,body,quick?'QUICK_COMPLETE':'CREATE',null,async tx=>{await references(tx,data);const keys=Object.keys(data),vals=Object.values(data);vals.push(actor.id);
 const next=(await tx.query(`INSERT INTO repair_requests(${keys.join(',')},created_by,updated_by) VALUES(${keys.map((_,i)=>'$'+(i+1)).join(',')},$${vals.length},$${vals.length}) RETURNING *`,vals)).rows[0];
 await record(tx,actor,quick?'QUICK_COMPLETE':'CREATE',null,next,'',correlation);return next;});
}
export async function changeRepair(db,actor,id,action,body,correlation){v.uuid(id);
 const base=['command_id','expected_version'],special={start:[],complete:['resolution','completed_at','completed_by','public_resolution'],cancel:['reason'],reopen:['reason'],assign:['assigned_user_id','reason'],accept:['assigned_user_id']};
 const data=action==='edit'?input(body,[...base,...editable]):(v.fields(body,[...base,...(special[action]||[])]),{});
 return command(db,actor,body,action,id,async tx=>{const managed=(await tx.query('SELECT * FROM equipment_jobs WHERE repair_id=$1',[id])).rows[0];if(managed)await equipmentLock(tx);const before=(await tx.query('SELECT * FROM repair_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];assert(before,notFound());assert(before.version===v.version(body.expected_version),conflict());
 if(managed&&action==='edit')assert(!['equipment_asset_id','equipment_type_id','work_type_id','department_id','requested_at'].some(k=>Object.hasOwn(data,k)&&String(data[k])!==String(before[k] instanceof Date?before[k].toISOString():before[k])),invalid('장비 작업의 대상·유형·부서·작업일은 변경할 수 없습니다. 적용 전 취소 후 다시 등록해 주세요.'));
 let note='',changes={...data};
 if(action==='edit'){assert(['ACCEPTED','IN_PROGRESS'].includes(before.status),invalid('접수 후 미완료 업무만 수정할 수 있습니다.'));assert(Object.keys(changes).length,invalid());if(before.request_source==='WEB')assert(!['department_id','request_source','requested_at'].some(k=>Object.hasOwn(changes,k)&&String(changes[k])!==String(before[k] instanceof Date?before[k].toISOString():before[k])),invalid('웹 신청의 부서·경로·신청일시는 변경할 수 없습니다.'));}
 else if(action==='accept'){assert(before.request_source==='WEB'&&before.status==='REQUESTED',invalid('접수 대기 웹 신청만 접수할 수 있습니다.'));changes={status:'ACCEPTED',assigned_user_id:v.uuid(body.assigned_user_id),accepted_at:new Date().toISOString()};}
 else if(action==='start'){assert(before.status==='ACCEPTED',invalid('접수 상태에서만 처리를 시작할 수 있습니다.'));changes={status:'IN_PROGRESS',started_at:new Date().toISOString()};}
 else if(action==='complete'){assert(['ACCEPTED','IN_PROGRESS'].includes(before.status),invalid('현재 상태에서는 완료할 수 없습니다.'));changes={status:'COMPLETED',resolution:v.text(body.resolution,5000,{required:true}),completed_at:past(body.completed_at),completed_by:v.uuid(body.completed_by),detail_status_id:null};assert(Date.parse(changes.completed_at)>=Date.parse(before.requested_at),invalid('완료일시는 업무 발생일시 이후여야 합니다.'));}
 else if(action==='cancel'){assert(['ACCEPTED','IN_PROGRESS'].includes(before.status),invalid('현재 상태에서는 취소할 수 없습니다.'));note=v.text(body.reason,1000,{required:true});changes={status:'CANCELLED',cancel_reason:note,cancelled_at:new Date().toISOString(),cancelled_by:actor.id,detail_status_id:null};}
 else if(action==='reopen'){assert(before.status==='COMPLETED',invalid('완료 업무만 재처리할 수 있습니다.'));note=v.text(body.reason,1000,{required:true});changes={status:'IN_PROGRESS',completed_at:null,completed_by:null,started_at:new Date().toISOString(),reopen_count:before.reopen_count+1};}
 else if(action==='assign'){assert(pending.includes(before.status),invalid('미완료 업무의 담당자만 변경할 수 있습니다.'));note=v.text(body.reason,1000,{required:true});changes={assigned_user_id:v.uuid(body.assigned_user_id)};assert(changes.assigned_user_id!==before.assigned_user_id,invalid('다른 담당자를 선택해 주세요.'));}
 else throw notFound();
 if(action==='complete'&&body.public_resolution!==undefined)changes.public_resolution=v.text(body.public_resolution,2000);
 if(action==='reopen')changes.public_resolution='';
 const merged={...before,...changes};await references(tx,merged,before);
 if(changes.requested_at)assert(!before.accepted_at||Date.parse(changes.requested_at)<=Date.parse(before.accepted_at),invalid('업무 발생일은 기존 접수일 이후로 바꿀 수 없습니다.'));
 const keys=Object.keys(changes),vals=Object.values(changes);vals.push(actor.id,id);
 const next=(await tx.query(`UPDATE repair_requests SET ${keys.map((k,i)=>`${k}=$${i+1}`).join(',')},updated_by=$${vals.length-1} WHERE id=$${vals.length} RETURNING *`,vals)).rows[0];
 await record(tx,actor,action.toUpperCase(),before,next,note,correlation);return next;
 });
}
const joins=` JOIN departments d ON d.id=r.department_id LEFT JOIN equipment_types e ON e.id=r.equipment_type_id JOIN work_types w ON w.id=r.work_type_id LEFT JOIN users u ON u.id=r.assigned_user_id LEFT JOIN users c ON c.id=r.completed_by LEFT JOIN progress_codes p ON p.id=r.detail_status_id`;
const columns=`r.*,d.name department_name,e.name equipment_name,w.name work_name,u.display_name assigned_name,c.display_name completed_name,p.name detail_name,GREATEST(0,(now() AT TIME ZONE 'Asia/Seoul')::date-(r.requested_at AT TIME ZONE 'Asia/Seoul')::date) elapsed_days`;
const sortColumns={repair_no:'r.repair_no',requested_at:'r.requested_at',completed_at:'r.completed_at',department:'d.name',work:'w.name',equipment:'e.name',model_name:'r.model_name',symptom:'r.symptom',resolution:'r.resolution',status:'r.status',assigned:'u.display_name',created_at:'r.created_at',elapsed_days:'r.requested_at',source:'r.request_source',detail:'p.name',remarks:'r.remarks',urgent:'r.urgent',waiting:'r.requested_at',requester_name:'r.requester_name',equipment_location:'r.equipment_location',selfcare_result:'r.selfcare_result'};
import {weeklyWorkCodes} from './reporting-codes.mjs';
export function filters(url){const s=url.searchParams,vals=[],where=[],add=(sql,value)=>{vals.push(value);where.push(sql.replaceAll('?',`$${vals.length}`));};
 const page=Number(s.get('page')||1),limit=Number(s.get('limit')||50);assert(Number.isInteger(page)&&page>=1&&page<=10000&&[20,50,100].includes(limit),invalid());
 const mode=s.get('mode')||'all';v.enumValue(mode,['all','pending','completed','daily']);
 if(mode==='pending')where.push("r.status IN ('REQUESTED','ACCEPTED','IN_PROGRESS')");if(mode==='completed')where.push("r.status='COMPLETED'");
 for(const k of ['department_id','equipment_type_id','work_type_id','assigned_user_id'])if(s.get(k)){if(k==='equipment_type_id'&&s.get(k)==='unclassified')where.push('e.id IS NULL');else if(k==='assigned_user_id'&&s.get(k)==='unassigned')where.push('r.assigned_user_id IS NULL');else add(`r.${k}=?`,v.uuid(s.get(k)));}
 if(s.get('status'))add('r.status=?',v.enumValue(s.get('status'),statuses));if(s.get('request_source'))add('r.request_source=?',v.enumValue(s.get('request_source'),['PHONE','DIRECT','WEB']));
 if(s.get('executive_scope')==='true')add('w.code=ANY(?::text[])',weeklyWorkCodes);
 if(s.get('work_kind'))add('w.operation_kind=?',v.enumValue(s.get('work_kind'),['REPAIR']));
 if(s.get('exclude_sunday')==='true')where.push("EXTRACT(DOW FROM r.requested_at AT TIME ZONE 'Asia/Seoul')<>0");
 if(s.get('exclude_cancelled')==='true')where.push("r.status<>'CANCELLED'");
 if(s.get('q'))add("(r.repair_no ILIKE ? OR r.model_name ILIKE ? OR r.symptom ILIKE ? OR r.resolution ILIKE ? OR d.name ILIKE ?)",'%'+v.text(s.get('q'),80)+'%');
 const basis=s.get('date_basis')||'requested_at';v.enumValue(basis,['requested_at','completed_at','created_at']);
 if(s.get('from'))add(`r.${basis} >= (?::date::timestamp AT TIME ZONE 'Asia/Seoul')`,dateOnly(s.get('from')));
 if(s.get('to'))add(`r.${basis} < ((?::date+1)::timestamp AT TIME ZONE 'Asia/Seoul')`,dateOnly(s.get('to')));
 assert(!s.get('from')||!s.get('to')||s.get('from')<=s.get('to'),invalid());
 if(s.get('long_pending')==='true')where.push("r.status IN ('REQUESTED','ACCEPTED','IN_PROGRESS') AND (now() AT TIME ZONE 'Asia/Seoul')::date-(r.requested_at AT TIME ZONE 'Asia/Seoul')::date >= COALESCE((SELECT (value#>>'{}')::integer FROM system_settings WHERE key='long_pending_days'),7)");
 if(mode==='daily'){const day=dateOnly(s.get('day'));add("((r.requested_at AT TIME ZONE 'Asia/Seoul')::date=?::date OR (r.status='COMPLETED' AND (r.completed_at AT TIME ZONE 'Asia/Seoul')::date=?::date) OR (r.status IN ('REQUESTED','ACCEPTED','IN_PROGRESS') AND (r.requested_at AT TIME ZONE 'Asia/Seoul')::date<?::date))",day);}
 const sort=s.get('sort')||'requested_at';assert(Object.hasOwn(sortColumns,sort),invalid());const direction=v.enumValue(s.get('direction')||'desc',['asc','desc']);
 const order=(s.get('urgent_first')==='true'?'r.urgent DESC, ':'')+(s.get('pending_first')==='true'?"CASE WHEN r.status IN ('REQUESTED','ACCEPTED','IN_PROGRESS') THEN 0 ELSE 1 END, ":'')+sortColumns[sort]+' '+direction+' NULLS LAST,r.id';
 return {where:where.length?' WHERE '+where.join(' AND '):'',vals,page,limit,order};
}
export async function listRepairs(db,actor,url,all=false){managerRead(actor);const f=filters(url);let from='repair_requests r';
 if(url.searchParams.get('as_of')){
  const day=dateOnly(url.searchParams.get('as_of'));f.vals.push(day);const n=f.vals.length;
  // 당시 시스템에 기록되어 있던 마지막 스냅샷을 사용합니다. 사후 등록을 과거에 존재했던 것으로 추측하지 않습니다.
  from=`(SELECT (jsonb_populate_record(NULL::repair_requests,h.snapshot)).* FROM (SELECT DISTINCT ON(repair_id) snapshot FROM repair_history WHERE changed_at < (($${n}::date+1)::timestamp AT TIME ZONE 'Asia/Seoul') ORDER BY repair_id,changed_at DESC,id DESC) h) r`;
 }
 return db.transaction(async tx=>{await currentManager(tx,actor);
 const total=Number((await tx.query(`SELECT count(*) count FROM ${from}${joins}${f.where}`,f.vals)).rows[0].count);
 assert(!all||total<=10000,new AppError(422,'EXPORT_LIMIT','엑셀 출력은 10,000건까지입니다. 조회 범위를 줄여 주세요.'));
 const vals=[...f.vals];if(!all)vals.push(f.limit,(f.page-1)*f.limit);
 const rows=(await tx.query(`SELECT ${columns} FROM ${from}${joins}${f.where} ORDER BY ${f.order}`+(!all?` LIMIT $${vals.length-1} OFFSET $${vals.length}`:' LIMIT 10001'),vals)).rows;
 assert(!all||rows.length<=10000,new AppError(422,'EXPORT_LIMIT','엑셀 출력은 10,000건까지입니다. 조회 범위를 줄여 주세요.'));
 if(url.searchParams.get('mode')==='daily'){
  const day=url.searchParams.get('day'),kst=x=>x?new Date(new Date(x).getTime()+9*3600000).toISOString().slice(0,10):'';
  for(const row of rows)row.daily_group=kst(row.requested_at)===day?'당일 발생':row.status==='COMPLETED'&&kst(row.completed_at)===day?'당일 완료':'이전 미완료';
 }
 return {rows,total,page:f.page,limit:f.limit};});
}
export async function detailRepair(db,actor,id){managerRead(actor);v.uuid(id);const row=(await db.query(`SELECT ${columns} FROM repair_requests r${joins} WHERE r.id=$1`,[id])).rows[0];assert(row,notFound());return row;}
export async function historyRepair(db,actor,id){managerRead(actor);v.uuid(id);await detailRepair(db,actor,id);return(await db.query(`SELECT h.*,u.display_name changed_name FROM repair_history h JOIN users u ON u.id=h.changed_by WHERE repair_id=$1 ORDER BY changed_at,id`,[id])).rows;}
export async function repairReferences(db,actor){managerRead(actor);const users=(await db.query("SELECT id,display_name FROM users WHERE active AND is_assignable AND user_type IN ('TECHNICIAN','ADMIN') ORDER BY display_name")).rows;
 const recent=(await db.query('SELECT d.id,d.name,max(r.created_at) last_used FROM repair_requests r JOIN departments d ON d.id=r.department_id WHERE r.created_by=$1 AND d.active GROUP BY d.id,d.name ORDER BY last_used DESC LIMIT 5',[actor.id])).rows;
 const completers=actor.user_type==='MANAGER_VIEWER'?[]:(await db.query("SELECT id,display_name FROM users WHERE active AND user_type IN ('ADMIN','TECHNICIAN') ORDER BY display_name")).rows;
 return {users,completers,recent_departments:recent};}
export async function summaryRepairs(db,actor){managerRead(actor);return(await db.query(`WITH clock AS(SELECT (now() AT TIME ZONE 'Asia/Seoul')::date today), scope AS(SELECT r.*, (requested_at AT TIME ZONE 'Asia/Seoul')::date reqday,(completed_at AT TIME ZONE 'Asia/Seoul')::date endday FROM repair_requests r)
 SELECT count(*) FILTER(WHERE status<>'CANCELLED' AND reqday=today)::int today_received,
 count(*) FILTER(WHERE status='COMPLETED' AND endday=today)::int today_completed,
 count(*) FILTER(WHERE status IN ('REQUESTED','ACCEPTED','IN_PROGRESS'))::int pending,
 count(*) FILTER(WHERE status IN ('REQUESTED','ACCEPTED','IN_PROGRESS') AND today-reqday>=COALESCE((SELECT (value#>>'{}')::int FROM system_settings WHERE key='long_pending_days'),7))::int long_pending,
 count(*) FILTER(WHERE status<>'CANCELLED' AND date_trunc('month',reqday)=date_trunc('month',today))::int month_received,
 count(*) FILTER(WHERE status='COMPLETED' AND date_trunc('month',endday)=date_trunc('month',today))::int month_completed,
 COALESCE((SELECT (value#>>'{}')::int FROM system_settings WHERE key='long_pending_days'),7) long_pending_days,(SELECT count(*)::int FROM repair_requests WHERE request_source='WEB' AND status='REQUESTED') pending_web,count(*) FILTER(WHERE status='IN_PROGRESS')::int in_progress FROM scope CROSS JOIN clock`)).rows[0];}
