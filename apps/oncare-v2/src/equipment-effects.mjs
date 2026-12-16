import {assert,invalid} from './errors.mjs';
import {conflict,notFound} from './store.mjs';
import * as v from './validation.mjs';
export const assetStates=['INSTALLED','STANDBY','UNDER_REPAIR','EXTERNAL_REPAIR','LOANED','COLLECTED','RETIRED'];
export const operationKinds=['REPAIR','INSTALL','REPLACE','MOVE','COLLECT','EXTERNAL_REPAIR','LOAN','RETURN','INSPECTION','OTHER'];
export const equipmentLock=tx=>tx.query('SELECT pg_advisory_xact_lock(22400501)');
export function day(value,{future=false}={}){const parsed=new Date(value+'T00:00:00Z');assert(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value,invalid('날짜를 확인해 주세요.'));if(!future)assert(value<=new Date(Date.now()+32400000).toISOString().slice(0,10),invalid('미래 작업일은 입력할 수 없습니다.'));return value;}
export const text=(b,k,max=1000,required=false)=>v.text(b[k]??'',max,{required});
export async function activeRef(tx,table,id){v.uuid(id);const r=(await tx.query(`SELECT * FROM ${table} WHERE id=$1 FOR SHARE`,[id])).rows[0];assert(r?.active,invalid('사용 중인 부서·코드·업체를 선택해 주세요.'));return r;}
export async function asset(tx,id,version){v.uuid(id);const r=(await tx.query('SELECT * FROM equipment_assets WHERE id=$1 FOR UPDATE',[id])).rows[0];assert(r,notFound());if(version!==undefined)assert(r.version===v.version(version),conflict());return r;}
export async function available(tx,r,{external=false,loan=false}={}){assert(r.status!=='RETIRED',invalid('사용 종료 장비는 작업할 수 없습니다.'));if(!loan)assert(!(await tx.query('SELECT id FROM equipment_loans WHERE asset_id=$1 AND returned_on IS NULL',[r.id])).rows.length,invalid('지급 중인 대체 장비는 반납 후 작업해 주세요.'));if(!external)assert(!(await tx.query("SELECT id FROM external_repairs WHERE asset_id=$1 AND status NOT IN ('CLOSED','CANCELLED')",[r.id])).rows.length,invalid('진행 중인 외부 수리를 먼저 정리해 주세요.'));}
export async function history(tx,actor,r,before,repairId,action,effective){await tx.query('INSERT INTO equipment_history(asset_id,repair_id,action,effective_at,before_value,after_value,changed_by) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)',[r.id,repairId,action,effective||new Date().toISOString(),before?JSON.stringify(before):null,JSON.stringify(r),actor.id]);}
export async function relocate(tx,actor,before,changes,job,kind){const keys=Object.keys(changes),values=Object.values(changes);values.push(actor.id,before.id);const r=(await tx.query(`UPDATE equipment_assets SET ${keys.map((k,i)=>k+'=$'+(i+1)).join(',')},updated_by=$${values.length-1} WHERE id=$${values.length} RETURNING *`,values)).rows[0];
 await tx.query('INSERT INTO equipment_movements(asset_id,repair_id,kind,previous_status,new_status,from_department_id,to_department_id,from_location,to_location,effective_at,changed_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[r.id,job.id,kind,before.status,r.status,before.department_id,r.department_id,before.location,r.location,job.requested_at,actor.id]);await history(tx,actor,r,before,job.id,kind,job.requested_at);return r;}
function origin(r,p){assert(r.department_id===p.from_department_id&&r.location===p.from_location,conflict());}
export async function applyPlan(tx,actor,job,detail){if(detail.applied_at)return;const p=detail.plan,kind=detail.kind;
 const r=detail.asset_id?await asset(tx,detail.asset_id,p.asset_version):null;
 if(r)await available(tx,r,{external:kind==='EXTERNAL_REPAIR',loan:kind==='RETURN'});
 const install=async target=>{await activeRef(tx,'departments',p.to_department_id);assert(['STANDBY','COLLECTED'].includes(target.status),invalid('미설치·회수 장비만 설치/지급할 수 있습니다.'));return {department_id:p.to_department_id,location:p.to_location,status:kind==='LOAN'?'LOANED':'INSTALLED',installed_on:day(p.work_on)};};
 if(kind==='INSTALL')await relocate(tx,actor,r,await install(r),job,kind);
 if(kind==='MOVE'){assert(r.status==='INSTALLED',invalid('설치 장비만 이동할 수 있습니다.'));origin(r,p);await activeRef(tx,'departments',p.to_department_id);assert(r.department_id!==p.to_department_id||r.location!==p.to_location,invalid('이동 전후 위치가 같습니다.'));await relocate(tx,actor,r,{department_id:p.to_department_id,location:p.to_location},job,kind);}
 if(kind==='COLLECT'){assert(r.status==='INSTALLED',invalid('설치 장비만 회수할 수 있습니다.'));origin(r,p);await relocate(tx,actor,r,{department_id:null,location:p.storage_location,status:'COLLECTED',installed_on:null},job,kind);}
 if(kind==='REPLACE'){
  const fresh=await asset(tx,detail.second_asset_id,p.second_asset_version);await available(tx,fresh);assert(!r||r.id!==fresh.id,invalid('서로 다른 장비를 선택해 주세요.'));
  if(r){assert(r.status==='INSTALLED',invalid('기존 장비는 설치 상태여야 합니다.'));origin(r,p);const state=p.disposition==='REVIEW'?'COLLECTED':p.disposition;await relocate(tx,actor,r,{status:state,department_id:null,location:p.storage_location,installed_on:null},job,'REPLACE_OUT');}
  await relocate(tx,actor,fresh,await install(fresh),job,'REPLACE_IN');
  await tx.query('INSERT INTO equipment_replacements(repair_id,old_asset_id,new_asset_id,old_identity,needs_verification,reason,disposition) VALUES($1,$2,$3,$4,$5,$6,$7)',[job.id,r?.id||null,fresh.id,p.old_identity,!r,p.reason,p.disposition]);
 }
 if(kind==='LOAN'){
  if(p.related_repair_id)assert((await tx.query('SELECT id FROM repair_requests WHERE id=$1',[p.related_repair_id])).rows[0],invalid('연결 업무를 확인해 주세요.'));
  await relocate(tx,actor,r,await install(r),job,kind);
  await tx.query('INSERT INTO equipment_loans(issue_repair_id,related_repair_id,faulty_asset_id,asset_id,department_id,location,issued_on,due_on,issued_by,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[job.id,p.related_repair_id,p.faulty_asset_id,r.id,p.to_department_id,p.to_location,p.work_on,p.due_on,actor.id,p.notes]);
 }
 if(kind==='RETURN'){
  const loan=(await tx.query('SELECT *,issued_on::text issued_date FROM equipment_loans WHERE id=$1 FOR UPDATE',[p.loan_id])).rows[0];assert(loan&&!loan.returned_on&&loan.asset_id===r.id&&loan.version===p.loan_version,conflict());assert(r.status==='LOANED',conflict());assert(p.work_on>=loan.issued_date,invalid('반납일은 지급일 이후여야 합니다.'));
  await relocate(tx,actor,r,{status:p.return_status,department_id:null,location:p.storage_location,installed_on:null},job,kind);
  await tx.query('UPDATE equipment_loans SET returned_on=$1,return_repair_id=$2,returned_by=$3,return_status=$4 WHERE id=$5',[p.work_on,job.id,actor.id,p.return_status,loan.id]);
 }
 if(kind==='INSPECTION'){
  await tx.query('INSERT INTO equipment_inspections(repair_id,asset_id,inspection_type,result,content,followup_needed) VALUES($1,$2,$3,$4,$5,$6)',[job.id,r.id,p.inspection_type,p.inspection_result,p.inspection_content,p.followup_needed]);await history(tx,actor,r,r,job.id,kind,job.requested_at);
 }
 if(kind==='EXTERNAL_REPAIR')return;
 await tx.query('UPDATE equipment_jobs SET applied_at=now() WHERE repair_id=$1',[job.id]);
}
// 기존 업무 상태 변경의 같은 transaction 안에서만 호출합니다. 완료 재처리는 자산효과를 재적용하지 않습니다.
export async function equipmentLifecycle(tx,actor,kind,before,next){
 const detail=(await tx.query('SELECT * FROM equipment_jobs WHERE repair_id=$1',[next.id])).rows[0];
 if(detail){
  if(next.status==='CANCELLED'&&before?.status!=='CANCELLED')assert(!detail.applied_at,invalid('이미 적용된 장비 작업은 취소로 되돌리지 않습니다. 보정 업무를 등록해 주세요.'));
  if(detail.kind==='EXTERNAL_REPAIR'&&['COMPLETED','CANCELLED'].includes(next.status)){
   const ext=(await tx.query('SELECT status FROM external_repairs WHERE repair_id=$1',[next.id])).rows[0];assert(ext&&(next.status==='COMPLETED'?ext.status==='CLOSED':ext.status==='CANCELLED'),invalid('외부 수리 화면에서 재입고·내부완료 또는 의뢰취소를 먼저 처리해 주세요.'));
  }
  if(next.status==='COMPLETED'&&before?.status!=='COMPLETED')await applyPlan(tx,actor,next,detail);
 }
 if(next.equipment_asset_id&&!detail){const r=(await tx.query('SELECT * FROM equipment_assets WHERE id=$1',[next.equipment_asset_id])).rows[0];assert(r&&r.equipment_type_id===next.equipment_type_id,invalid('개별 장비와 장비구분이 일치하지 않습니다.'));await history(tx,actor,r,r,next.id,'REPAIR_'+kind,next.requested_at);}
}
