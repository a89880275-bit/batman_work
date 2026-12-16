import {writeGuard,useLocation} from './emr.mjs';
import { assert,denied,invalid,AppError } from './errors.mjs';
import * as v from './validation.mjs';
import { command,record } from './repairs.mjs';
import { currentAdmin,conflict,notFound,audit } from './store.mjs';
export function department(actor){assert(actor.user_type==='DEPARTMENT'&&actor.department_id,denied());}
async function currentDepartment(tx,actor){department(actor);await writeGuard(tx,actor);
 const r=(await tx.query('SELECT active,user_type,department_id,credential_version,must_change_password FROM users WHERE id=$1 FOR SHARE',[actor.id])).rows[0];
 assert(r?.active&&r.user_type==='DEPARTMENT'&&r.department_id===actor.department_id&&!r.must_change_password&&r.credential_version===actor.credential_version,denied());
 assert((await tx.query('SELECT id FROM departments WHERE id=$1 AND active FOR SHARE',[r.department_id])).rows[0],denied());
 if(actor.session_hash)assert((await tx.query('SELECT 1 FROM auth_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now()',[actor.session_hash])).rows[0],denied());
}
async function equipment(tx,id,lock='SHARE'){v.uuid(id);const r=(await tx.query(`SELECT id FROM equipment_types WHERE id=$1 AND active FOR ${lock}`,[id])).rows[0];assert(r,invalid('현재 사용 가능한 장비를 선택해 주세요.'));}
async function rate(tx,actor,operation,limit){
 const r=(await tx.query(`INSERT INTO portal_rate_windows(department_id,operation,window_start,requests) VALUES($1,$2,now(),1)
 ON CONFLICT(department_id,operation) DO UPDATE SET requests=CASE WHEN portal_rate_windows.window_start<=now()-interval '10 minutes' THEN 1 ELSE portal_rate_windows.requests+1 END,
 window_start=CASE WHEN portal_rate_windows.window_start<=now()-interval '10 minutes' THEN now() ELSE portal_rate_windows.window_start END RETURNING requests`,[actor.department_id,operation])).rows[0];
 assert(r.requests<=limit,new AppError(429,'PORTAL_RATE_LIMIT','짧은 시간에 요청이 많습니다. 잠시 후 다시 시도하거나 긴급한 경우 내선 8750으로 문의하세요.'));
}
const guideCols='g.id,g.equipment_type_id,g.title,g.symptom,g.steps,g.precautions,g.contact_when,g.sort_order,g.version';
export async function equipmentTypes(db,actor){department(actor);return(await db.query(`SELECT e.id,e.code,e.name,e.icon_id,e.sort_order,
 EXISTS(SELECT 1 FROM selfcare_guides g WHERE g.equipment_type_id=e.id AND g.active) has_guide FROM equipment_types e WHERE e.active ORDER BY e.sort_order,e.name,e.id`)).rows;}
export async function guides(db,actor,url,id){department(actor);const vals=[],where=['g.active','e.active'];if(id){vals.push(v.uuid(id));where.push('g.id=$'+vals.length);}if(url.searchParams.get('equipment_type_id')){vals.push(v.uuid(url.searchParams.get('equipment_type_id')));where.push('g.equipment_type_id=$'+vals.length);}
 const rows=(await db.query(`SELECT ${guideCols},e.name equipment_name FROM selfcare_guides g JOIN equipment_types e ON e.id=g.equipment_type_id WHERE ${where.join(' AND ')} ORDER BY g.sort_order,g.id`,vals)).rows;if(id){assert(rows[0],notFound());return rows[0];}return rows;}
function plain(value,max,required=false){const text=v.text(value,max,{required});assert(!/<\/?[a-z][^>]*>/i.test(text),invalid('HTML 대신 일반 텍스트로 입력해 주세요.'));return text;}
export async function manageGuide(db,actor,id,body,correlation){
 v.fields(body,['command_id','expected_version','equipment_type_id','title','symptom','steps','precautions','contact_when','sort_order','active','reviewed']);
 const data={equipment_type_id:v.uuid(body.equipment_type_id),title:plain(body.title,150,true),symptom:plain(body.symptom,1000,true),steps:plain(body.steps,6000,true),precautions:plain(body.precautions||'',2000),contact_when:plain(body.contact_when||'',1000),sort_order:v.order(body.sort_order),active:v.bool(body.active)};
 assert(!data.active||body.reviewed===true,invalid('수리팀 검토 확인 후 가이드를 활성화해 주세요.'));
 return command(db,actor,body,id?'GUIDE_EDIT':'GUIDE_CREATE',id,async tx=>{
  let before;if(id){v.uuid(id);before=(await tx.query('SELECT * FROM selfcare_guides WHERE id=$1 FOR UPDATE',[id])).rows[0];assert(before,notFound());assert(before.version===v.version(body.expected_version),conflict());assert(before.equipment_type_id===data.equipment_type_id,invalid('기존 가이드의 장비는 변경할 수 없습니다. 새 가이드를 등록하세요.'));}
  const eq=(await tx.query('SELECT id,active FROM equipment_types WHERE id=$1 FOR UPDATE',[data.equipment_type_id])).rows[0];assert(eq&&(eq.active||(before&&!data.active)),invalid('활성 장비를 선택해 주세요.'));
  const keys=Object.keys(data),values=Object.values(data);values.push(actor.id);let row;
  if(id){values.push(id);row=(await tx.query(`UPDATE selfcare_guides SET ${keys.map((k,i)=>`${k}=$${i+1}`).join(',')},updated_by=$${values.length-1} WHERE id=$${values.length} RETURNING *`,values)).rows[0];}
  else row=(await tx.query(`INSERT INTO selfcare_guides(${keys.join(',')},created_by,updated_by) VALUES(${keys.map((_,i)=>'$'+(i+1)).join(',')},$${values.length},$${values.length}) RETURNING *`,values)).rows[0];
  await tx.query('INSERT INTO selfcare_guide_versions(guide_id,version,snapshot,created_by) VALUES($1,$2,$3::jsonb,$4)',[row.id,row.version,JSON.stringify(row),actor.id]);
  await audit(tx,actor,id?'GUIDE_UPDATE':'GUIDE_CREATE','selfcare_guides',row.id,before?{id:before.id,version:before.version}:null,{id:row.id,version:row.version},'SUCCESS',correlation);return row;
 },currentAdmin);
}
export async function guideList(db,actor,url){assert(actor.user_type==='ADMIN',denied());const q=v.text(url.searchParams.get('q')||'',80),values=['%'+q+'%'],where=['(g.title ILIKE $1 OR g.symptom ILIKE $1)'];if(url.searchParams.get('equipment_type_id')){values.push(v.uuid(url.searchParams.get('equipment_type_id')));where.push('g.equipment_type_id=$2');}
 const page=Number(url.searchParams.get('page')||1);assert(Number.isInteger(page)&&page>0&&page<=10000,invalid());const total=Number((await db.query('SELECT count(*) n FROM selfcare_guides g WHERE '+where.join(' AND '),values)).rows[0].n);values.push(50,(page-1)*50);
 return {rows:(await db.query(`SELECT g.*,e.name equipment_name FROM selfcare_guides g JOIN equipment_types e ON e.id=g.equipment_type_id WHERE ${where.join(' AND ')} ORDER BY g.sort_order,g.id LIMIT $${values.length-1} OFFSET $${values.length}`,values)).rows,total,page,limit:50};}
export async function selfcareResult(db,actor,body){department(actor);v.fields(body,['command_id','equipment_type_id','guide_id','guide_version','result','reason']);const id=v.uuid(body.equipment_type_id),result=v.enumValue(body.result,['RESOLVED','UNRESOLVED','SKIPPED','NO_GUIDE']);
 const reason=v.text(body.reason||'',1000,{required:result==='SKIPPED'});
 return command(db,actor,body,'SELFCARE',null,async tx=>{await equipment(tx,id);await rate(tx,actor,'SELFCARE',200);let guide=null;
  if(result==='NO_GUIDE'){assert(!body.guide_id&&!body.guide_version,invalid());assert(!(await tx.query('SELECT id FROM selfcare_guides WHERE equipment_type_id=$1 AND active LIMIT 1',[id])).rows[0],invalid('등록된 가이드를 확인해 주세요.'));}
  else {guide=(await tx.query('SELECT * FROM selfcare_guides WHERE id=$1 AND equipment_type_id=$2 AND active',[v.uuid(body.guide_id),id])).rows[0];assert(guide,invalid('사용 중인 해당 장비 가이드를 확인해 주세요.'));assert(guide.version===v.version(body.guide_version),new AppError(409,'GUIDE_CHANGED','가이드가 변경되었습니다. 최신 내용을 다시 확인해 주세요.'));}
  const row=(await tx.query(`INSERT INTO selfcare_logs(department_id,actor_id,equipment_type_id,guide_id,guide_version,guide_snapshot,result,reason) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8) RETURNING id,result,checked_at`,[actor.department_id,actor.id,id,guide?.id||null,guide?.version||null,guide?JSON.stringify(guide):null,result,reason])).rows[0];return row;
 },currentDepartment);
}
// 명시된 필드만 현장으로 반환합니다. 내부 처리내용·비고·담당자·구매/감사/전체 이력은 포함하지 않습니다.
const publicColumns=`r.id,r.repair_no,r.version,r.request_source,r.registration_type,r.requester_name,r.equipment_type_id,e.name equipment_name,r.equipment_location,r.model_name,r.asset_no,r.symptom,r.status,r.requested_at,r.accepted_at,r.started_at,r.completed_at,r.cancelled_at,r.public_resolution,r.urgent,r.selfcare_result,d.name department_name,(SELECT p.name FROM progress_codes p WHERE p.id=r.detail_status_id AND p.active AND p.portal_visible) public_detail_status`;
export async function createWeb(db,actor,body,correlation){department(actor);v.fields(body,['command_id','selfcare_log_id','equipment_type_id','requester_name','equipment_location','symptom','model_name','asset_no','additional_description','urgent']);
 const eq=v.uuid(body.equipment_type_id),logId=v.uuid(body.selfcare_log_id),name=v.text(body.requester_name,100,{required:true}),location=v.text(body.equipment_location,200,{required:true}),symptom=v.text(body.symptom,3000,{required:true}),model=v.text(body.model_name||'',100),asset=v.text(body.asset_no||'',100),extra=v.text(body.additional_description||'',1500),urgent=v.bool(body.urgent??false);
 return command(db,actor,body,'PORTAL_CREATE',null,async tx=>{await equipment(tx,eq);const log=(await tx.query('SELECT * FROM selfcare_logs WHERE id=$1 AND department_id=$2 AND actor_id=$3 FOR UPDATE',[logId,actor.department_id,actor.id])).rows[0];
 assert(log&&log.equipment_type_id===eq&&!log.repair_id&&log.result!=='RESOLVED',invalid('자가조치 확인 후 신청해 주세요. 같은 확인 결과로 두 번 신청할 수 없습니다.'));
 await rate(tx,actor,'REPAIR',30);const work=(await tx.query("SELECT id FROM work_types WHERE code='01' AND active FOR SHARE")).rows[0];assert(work,invalid('장애 수리 업무코드를 확인해 주세요.'));
 const row=(await tx.query(`INSERT INTO repair_requests(request_source,registration_type,status,department_id,requester_name,equipment_type_id,equipment_location,model_name,asset_no,symptom,remarks,urgent,selfcare_result,work_type_id,requested_at,created_by,updated_by)
 VALUES('WEB','NORMAL','REQUESTED',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),$12,$12) RETURNING *`,[actor.department_id,name,eq,location,model,asset,symptom,extra,urgent,log.result,work.id,actor.id])).rows[0];
 const locationId=await useLocation(tx,actor.department_id,location);await tx.query("UPDATE repair_requests SET portal_auth_method='EMR_VERIFIED',request_device_id=$2,request_pc_snapshot=$3::jsonb,department_location_id=$4 WHERE id=$1",[row.id,actor.emr_context.device_id,JSON.stringify(actor.emr_context.device),locationId]);
 await tx.query('UPDATE selfcare_logs SET repair_id=$1,linked_at=now() WHERE id=$2',[row.id,log.id]);await record(tx,actor,'WEB_CREATE',null,row,'',correlation);
 return detailWeb(tx,actor,row.id);
 },currentDepartment);
}
export async function detailWeb(db,actor,id){department(actor);v.uuid(id);const row=(await db.query(`SELECT ${publicColumns} FROM repair_requests r JOIN equipment_types e ON e.id=r.equipment_type_id JOIN departments d ON d.id=r.department_id WHERE r.id=$1 AND r.department_id=$2 AND r.request_source='WEB'`,[id,actor.department_id])).rows[0];assert(row,notFound());return row;}
export async function listWeb(db,actor,url){department(actor);const s=url.searchParams,page=Number(s.get('page')||1);assert(Number.isInteger(page)&&page>0&&page<=10000,invalid());const values=[actor.department_id],where=["r.department_id=$1","r.request_source='WEB'"],add=(clause,value)=>{values.push(value);where.push(clause.replaceAll('?',`$${values.length}`));};
 if(s.get('mode')==='processing')where.push("r.status IN ('ACCEPTED','IN_PROGRESS')");else if(s.get('mode')==='recent-completed')where.push("r.status='COMPLETED' AND r.completed_at>=now()-interval '30 days'");else if(s.get('mode')==='pending')where.push("r.status IN ('REQUESTED','ACCEPTED','IN_PROGRESS')");else if(!s.get('from')&&!s.get('to'))where.push("r.requested_at>=now()-interval '30 days'");
 for(const key of ['from','to'])if(s.get(key)){const d=s.get(key),time=Date.parse(d+'T00:00:00Z');assert(/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===d,invalid());add(key==='from'?"r.requested_at >= (?::date::timestamp AT TIME ZONE 'Asia/Seoul')":"r.requested_at < ((?::date+1)::timestamp AT TIME ZONE 'Asia/Seoul')",d);}
 assert(!s.get('from')||!s.get('to')||s.get('from')<=s.get('to'),invalid());
 if(s.get('equipment_type_id'))add('r.equipment_type_id=?',v.uuid(s.get('equipment_type_id')));if(s.get('status'))add('r.status=?',v.enumValue(s.get('status'),['REQUESTED','ACCEPTED','IN_PROGRESS','COMPLETED','CANCELLED']));
 if(s.get('q'))add('(r.repair_no ILIKE ? OR r.symptom ILIKE ? OR r.model_name ILIKE ? OR r.equipment_location ILIKE ?)','%'+v.text(s.get('q'),80)+'%');
 const from=' FROM repair_requests r JOIN equipment_types e ON e.id=r.equipment_type_id JOIN departments d ON d.id=r.department_id WHERE '+where.join(' AND ');const total=Number((await db.query('SELECT count(*) n'+from,values)).rows[0].n);values.push(20,(page-1)*20);
 return {rows:(await db.query(`SELECT ${publicColumns}${from} ORDER BY r.requested_at DESC,r.id LIMIT $${values.length-1} OFFSET $${values.length}`,values)).rows,total,page,limit:20};
}
export async function cancelWeb(db,actor,id,body,correlation){department(actor);v.uuid(id);v.fields(body,['command_id','expected_version','reason']);const reason=v.text(body.reason,1000,{required:true});
 return command(db,actor,body,'PORTAL_CANCEL',id,async tx=>{const before=(await tx.query("SELECT * FROM repair_requests WHERE id=$1 AND department_id=$2 AND request_source='WEB' FOR UPDATE",[id,actor.department_id])).rows[0];assert(before,notFound());assert(before.version===v.version(body.expected_version),conflict());assert(before.status==='REQUESTED',invalid('접수 이후에는 직접 취소할 수 없습니다. 내선 8750으로 문의해 주세요.'));
 const row=(await tx.query("UPDATE repair_requests SET status='CANCELLED',cancelled_at=now(),cancelled_by=$1,cancel_reason=$2,detail_status_id=NULL,updated_by=$1 WHERE id=$3 RETURNING *",[actor.id,reason,id])).rows[0];await record(tx,actor,'PORTAL_CANCEL',before,row,reason,correlation);return detailWeb(tx,actor,id);
 },currentDepartment);
}
// Same pre-acceptance boundary as existing cancellation; equipment/department cannot change.
export async function editWeb(db,actor,id,body,correlation){department(actor);v.uuid(id);v.fields(body,['command_id','expected_version','requester_name','equipment_location','symptom']);
 const name=v.text(body.requester_name,100,{required:true}),location=v.text(body.equipment_location,200,{required:true}),symptom=v.text(body.symptom,3000,{required:true});
 return command(db,actor,body,'PORTAL_EDIT',id,async tx=>{const before=(await tx.query("SELECT * FROM repair_requests WHERE id=$1 AND department_id=$2 AND request_source='WEB' FOR UPDATE",[id,actor.department_id])).rows[0];assert(before,notFound());assert(before.status==='REQUESTED',invalid('접수 전 신청만 수정할 수 있습니다.'));assert(before.version===v.version(body.expected_version),conflict());const locationId=await useLocation(tx,actor.department_id,location);const row=(await tx.query('UPDATE repair_requests SET requester_name=$2,equipment_location=$3,symptom=$4,department_location_id=$5,updated_by=$6 WHERE id=$1 RETURNING *',[id,name,location,symptom,locationId,actor.id])).rows[0];await record(tx,actor,'WEB_EDIT',before,row,'',correlation);return detailWeb(tx,actor,id);},currentDepartment);
}
export async function summaryWeb(db,actor){department(actor);return(await db.query(`SELECT count(*) FILTER(WHERE status='REQUESTED')::int requested,count(*) FILTER(WHERE status IN ('ACCEPTED','IN_PROGRESS'))::int processing,count(*) FILTER(WHERE status='COMPLETED' AND completed_at>=now()-interval '30 days')::int recent_completed FROM repair_requests WHERE request_source='WEB' AND department_id=$1`,[actor.department_id])).rows[0];}
export async function submission(db,actor,key){department(actor);v.uuid(key);const row=(await db.query("SELECT response->>'id' id FROM repair_commands WHERE actor_id=$1 AND command_id=$2 AND response->>'request_source'='WEB'",[actor.id,key])).rows[0];assert(row,notFound());return detailWeb(db,actor,row.id);}
