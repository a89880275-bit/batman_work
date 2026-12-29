import {isIP} from 'node:net';
import {randomUUID,createHash} from 'node:crypto';
import {token,digest,hashPassword,cookies,cookie,checkCsrf} from './security.mjs';
import {AppError,assert,invalid,denied} from './errors.mjs';
import * as v from './validation.mjs';
import {helpRateIdentity} from './help-network.mjs';
import {record} from './repairs.mjs';
import {useLocation} from './emr.mjs';

const bad=()=>new AppError(400,'HELP_INVALID_CONTEXT','부서정보 형식을 확인해 주세요.');
function stamp(s){
 let m=/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s)||/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
 assert(m,bad());const iso=`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
 const date=new Date(iso+'Z');assert(Number.isFinite(date.getTime())&&date.toISOString().slice(0,19)===iso,bad());return new Date(iso+'+09:00').toISOString();
}
export function parseDeptInfo(body){
 assert(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&typeof body.deptInfo==='string',bad());
 assert(body.deptInfo.length&&Buffer.byteLength(body.deptInfo)<=16000&&!/[\u0000\uFFFD\uFEFF]/.test(body.deptInfo),bad());
 const lines=body.deptInfo.replace(/\r\n/g,'\n').split('\n');while(lines.at(-1)==='')lines.pop();assert(lines.length>0&&lines.length<=100,bad());const rows=new Map();
 for(const line of lines){const p=line.split('|').map(x=>x.trim());assert(p.length===5&&p.every(x=>x&&!/[\x00-\x1f]/.test(x)),bad());const[code,name,ip,pc,time]=p;
  assert(/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(code)&&name.length<=100&&pc.length<=150&&isIP(ip),bad());const row={code:code.toUpperCase(),last_login_at:stamp(time),pc:{computer_name:pc,ip_address:ip}};
  const old=rows.get(row.code);if(!old||old.last_login_at<row.last_login_at)rows.set(row.code,row);
 }
 assert(rows.size<=50,bad());return [...rows.values()].sort((a,b)=>b.last_login_at.localeCompare(a.last_login_at)||a.code.localeCompare(b.code));
}
const formName=c=>(c.secure?'__Host-':'')+'oncare2-help-form';
const hash=(c,p,s)=>digest(`help-${p}:${s}`,c.secret);
function json(data,status=200){return Response.json({data},{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});}
function text(value,status=200){return new Response(value,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});}
async function rate(db,c,ip,operation,max){
 // Commit attempts separately, including subsequently rejected requests.
 const r=await db.transaction(async tx=>{const key=digest(`help-rate:${operation}:${ip}`,c.secret);
  return(await tx.query(`INSERT INTO login_throttles(key_hash,failures) VALUES($1,1) ON CONFLICT(key_hash) DO UPDATE SET failures=CASE WHEN login_throttles.updated_at<now()-interval '60 seconds' THEN 1 ELSE login_throttles.failures+1 END,updated_at=CASE WHEN login_throttles.updated_at<now()-interval '60 seconds' THEN now() ELSE login_throttles.updated_at END RETURNING failures`,[key])).rows[0];});
 assert(r.failures<=max,new AppError(429,'HELP_RATE_LIMIT','반복 요청이 많습니다. 잠시 후 다시 시도해 주세요.'));
}
async function environment(db,c){assert((await db.query('SELECT name FROM app_environment WHERE singleton')).rows[0]?.name===c.appEnv,new AppError(500,'HELP_UNAVAILABLE','서버 설정을 확인해 주세요.'));}
async function matchDepartments(tx,rows){
 const known=(await tx.query('SELECT id,code,name,active,external_help_allowed FROM departments WHERE code=ANY($1::text[])',[rows.map(row=>row.code)])).rows;
 const byCode=new Map(known.map(department=>[department.code,department]));
 const departments=rows.flatMap(row=>{
  const department=byCode.get(row.code);
  if(!department?.active||!department.external_help_allowed)return [];
  return [{id:department.id,code:department.code,name:department.name,last_login_at:row.last_login_at}];
 });
 return {departments,matched:known.length,unmatched:rows.filter(row=>!byCode.has(row.code))};
}
async function issue(db,c,body){
 const rows=parseDeptInfo(body),raw=token();
 await db.transaction(async tx=>{
  // Expired reference data is short lived; lock-skipping cleanup never changes business rows.
  await tx.query(`DELETE FROM help_contexts WHERE key_hash IN (SELECT key_hash FROM help_contexts WHERE expires_at<=now() ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)`);
  const {departments,unmatched}=await matchDepartments(tx,rows);
  for(const r of unmatched)await tx.query(`INSERT INTO help_unknown_departments(code) SELECT $1 WHERE (SELECT count(*) FROM help_unknown_departments)<1000 ON CONFLICT(code) DO UPDATE SET last_seen_at=now(),occurrences=LEAST(help_unknown_departments.occurrences+1,1000000)`,[r.code]);
  const context={
   references:rows.map(({code,last_login_at})=>({code,last_login_at})),
   pcs:c.helpPcMetadata?rows.filter(row=>departments.some(department=>department.code===row.code)).map(row=>({code:row.code,...row.pc})):[]
  };
  await tx.query("INSERT INTO help_contexts(key_hash,context,expires_at) VALUES($1,$2::jsonb,now()+interval '60 seconds')",[hash(c,'context',raw),JSON.stringify(context)]);
 });return raw;
}
async function form(db,c,request){
 const raw=cookies(request.headers.get('cookie')||'')[formName(c)];assert(raw&&/^[A-Za-z0-9_-]{43}$/.test(raw),denied());const key=hash(c,'form',raw);
 const row=(await db.query('SELECT * FROM help_forms WHERE form_hash=$1 AND expires_at>now()',[key])).rows[0];assert(row,denied());return row;
}
async function formResponse(db,c,context,data=context){
 await db.query("UPDATE help_forms SET context='{}'::jsonb WHERE form_hash IN (SELECT form_hash FROM help_forms WHERE expires_at<=now() AND context<>'{}'::jsonb LIMIT 100 FOR UPDATE SKIP LOCKED)");
 const raw=token();await db.query("INSERT INTO help_forms(form_hash,context,expires_at) VALUES($1,$2::jsonb,now()+interval '30 minutes')",[hash(c,'form',raw),JSON.stringify(context)]);
 const response=json(data);response.headers.append('set-cookie',cookie(formName(c),raw,c,1800));return response;
}
async function referenceData(db){return{departments:(await db.query('SELECT id,name FROM departments WHERE active AND external_help_allowed ORDER BY sort_order,name,id LIMIT 1000')).rows,equipment:(await db.query("SELECT id,code,name FROM equipment_types WHERE active AND code NOT IN ('NETWORK','BARCODE_READER') ORDER BY sort_order,name,id")).rows};}
async function lockedForm(tx,key){assert((await tx.query('SELECT 1 FROM help_forms WHERE form_hash=$1 AND expires_at>now() FOR UPDATE',[key])).rows[0],denied());}
async function command(db,f,body,kind,fn){v.uuid(body.command_id);const payload=createHash('sha256').update(JSON.stringify({kind,body})).digest('hex');return db.transaction(async tx=>{
 await lockedForm(tx,f.form_hash);const old=(await tx.query('SELECT * FROM help_commands WHERE form_hash=$1 AND command_id=$2',[f.form_hash,body.command_id])).rows[0];
 if(old){assert(old.payload_hash===payload,new AppError(409,'IDEMPOTENCY_CONFLICT','같은 저장키의 내용이 달라졌습니다.'));return old.response;}
 const result=await fn(tx);await tx.query('INSERT INTO help_commands(form_hash,command_id,payload_hash,response) VALUES($1,$2,$3,$4::jsonb)',[f.form_hash,body.command_id,payload,JSON.stringify(result)]);return result;
});}
async function active(tx,table,id){v.uuid(id);const r=(await tx.query(`SELECT * FROM ${table} WHERE id=$1 AND active FOR SHARE`,[id])).rows[0];assert(r,invalid('사용 가능한 부서·장비를 선택해 주세요.'));return r;}
async function selfcare(db,f,b){v.fields(b,['command_id','equipment_type_id','guide_id','guide_version','result','reason']);const result=v.enumValue(b.result,['RESOLVED','UNRESOLVED','SKIPPED','NO_GUIDE']),reason=v.text(b.reason||'',1000,{required:result==='SKIPPED'});
 return command(db,f,b,'SELFCARE',async tx=>{await active(tx,'equipment_types',b.equipment_type_id);let g=null;
  if(result==='NO_GUIDE')assert(!b.guide_id&&!b.guide_version&&!(await tx.query('SELECT 1 FROM selfcare_guides WHERE equipment_type_id=$1 AND active',[b.equipment_type_id])).rows.length,invalid('자가조치 가이드를 확인해 주세요.'));
  else {g=await active(tx,'selfcare_guides',b.guide_id);assert(g.equipment_type_id===b.equipment_type_id&&g.version===v.version(b.guide_version),invalid('최신 자가조치 가이드를 확인해 주세요.'));}
  return(await tx.query('INSERT INTO help_selfcare(form_hash,equipment_type_id,guide_id,guide_version,guide_snapshot,result,reason) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7) RETURNING id,result',[f.form_hash,b.equipment_type_id,g?.id||null,g?.version||null,g?JSON.stringify(g):null,result,reason])).rows[0];
 });
}
async function recordActor(tx,department){
 // A disabled, password-login-prohibited record principal; never a client login/session.
 await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['help-record:'+department]);
 let id=(await tx.query('SELECT user_id FROM help_record_actors WHERE department_id=$1',[department])).rows[0]?.user_id;
 if(!id){id=randomUUID();const password=await hashPassword(token()+token());await tx.query("INSERT INTO users(id,login_id,display_name,user_type,department_id,password_hash,active,must_change_password,emr_only) VALUES($1,$2,'비로그인 HELP 시스템 기록','DEPARTMENT',$3,$4,false,false,true)",[id,'help.record.'+id.replaceAll('-',''),department,password]);await tx.query('INSERT INTO help_record_actors VALUES($1,$2)',[department,id]);}
 const u=(await tx.query('SELECT active,emr_only,department_id FROM users WHERE id=$1 FOR SHARE',[id])).rows[0];assert(u&&!u.active&&u.emr_only&&u.department_id===department,denied());return{id,user_type:'DEPARTMENT',department_id:department};
}
async function createRepair(db,c,f,b,userAgent){
 v.fields(b,['command_id','department_id','equipment_type_id','requester_name','requester_extension','equipment_location','symptom','selfcare_log_id','urgent','computer_name','equipment_ip']);
 const name=v.text(b.requester_name,100,{required:true}),extension=v.text(b.requester_extension,20,{required:true}),location=v.text(b.equipment_location,200,{required:true}),symptom=v.text(b.symptom,3000,{required:true}),urgent=v.bool(b.urgent??false);
 assert(/^[0-9-]{1,20}$/.test(extension),invalid('내선번호는 숫자와 하이픈으로 입력해 주세요.'));
 const computerName=v.text(b.computer_name??'',150);
 const equipmentIp=v.text(b.equipment_ip??'',45,{required:true});
 assert(isIP(equipmentIp),invalid('장비 IP 형식을 확인해 주세요.'));
 return command(db,f,b,'REPAIR',async tx=>{const d=await active(tx,'departments',b.department_id),eq=await active(tx,'equipment_types',b.equipment_type_id);assert(d.external_help_allowed,invalid('외부 수리신청이 허용된 부서를 선택해 주세요.'));v.uuid(b.selfcare_log_id);
  const log=(await tx.query('SELECT * FROM help_selfcare WHERE id=$1 AND form_hash=$2 FOR UPDATE',[b.selfcare_log_id,f.form_hash])).rows[0];assert(log&&log.equipment_type_id===eq.id&&!log.repair_id&&log.result!=='RESOLVED',invalid('자가조치 확인 후 신청해 주세요.'));
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['help-duplicate:'+d.id]);
  const duplicate=(await tx.query("SELECT 1 FROM repair_requests WHERE portal_auth_method='ANONYMOUS_HELP' AND department_id=$1 AND equipment_type_id=$2 AND equipment_location=$3 AND symptom=$4 AND requested_at>now()-interval '1 minute' AND status IN('REQUESTED','ACCEPTED','IN_PROGRESS') LIMIT 1",[d.id,eq.id,location,symptom])).rows[0];assert(!duplicate,new AppError(409,'HELP_DUPLICATE','방금 같은 부서·장소·장애내용의 신청이 등록되었습니다.'));
  const actor=await recordActor(tx,d.id),work=(await tx.query("SELECT id FROM work_types WHERE code='01' AND active FOR SHARE")).rows[0];assert(work,invalid('장애수리 업무코드를 확인해 주세요.'));
  const linked=(f.context.departments||[]).some(department=>department.id===d.id);
  const emrPc=linked&&c.helpPcMetadata?(f.context.pcs||[]).find(p=>p.code===d.code):null;
  const sameEmrPc=emrPc&&equipmentIp===emrPc.ip_address&&(!Object.hasOwn(b,'computer_name')||computerName===emrPc.computer_name);
  const pc=sameEmrPc?{computer_name:emrPc.computer_name,ip_address:emrPc.ip_address,source:'UNVERIFIED_FILE'}:computerName||equipmentIp?{computer_name:computerName,ip_address:equipmentIp,source:'USER_INPUT'}:
    emrPc?{computer_name:emrPc.computer_name,ip_address:emrPc.ip_address,source:'UNVERIFIED_FILE'}:null;
  // This label is informational and never participates in access decisions.
  const channel=linked?'EMR_CONTEXT':/Android|iPhone|iPad|Mobile/i.test(userAgent)?'MOBILE_WEB':'DIRECT_WEB';
  const place=await useLocation(tx,d.id,location);
  const row=(await tx.query(`INSERT INTO repair_requests(request_source,registration_type,status,department_id,requester_name,requester_extension,equipment_type_id,equipment_location,symptom,urgent,selfcare_result,work_type_id,requested_at,created_by,updated_by,portal_auth_method,request_pc_snapshot,department_location_id,help_entry_channel) VALUES('WEB','NORMAL','REQUESTED',$1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10,$10,'ANONYMOUS_HELP',$11::jsonb,$12,$13) RETURNING *`,[d.id,name,extension,eq.id,location,symptom,urgent,log.result,work.id,actor.id,pc?JSON.stringify(pc):null,place,channel])).rows[0];
  await tx.query('UPDATE help_selfcare SET repair_id=$1 WHERE id=$2',[row.id,log.id]);await record(tx,actor,'WEB_CREATE',null,row,'',randomUUID());
  return{repair_no:row.repair_no,requested_at:row.requested_at};
 });
}
export function createHelpHandler({db,config}){return async(request,connection={})=>{
 const path=new URL(request.url).pathname.replace(/\/$/,'');const issueRoute=path==='/api/v1/help/context';
 try{
  assert(config.helpEnabled,new AppError(403,'HELP_DISABLED','현재 비로그인 수리신청이 활성화되지 않았습니다.'));
  assert(new URL(request.url).origin===config.origin,denied());const ip=helpRateIdentity(connection);assert(config.secret,new Error('Missing secret'));
  await environment(db,config);await rate(db,config,ip,issueRoute?'issue':path.endsWith('/repairs')?'repair':'form',issueRoute?60:path.endsWith('/repairs')?30:240);
  let b;
  if(request.method==='POST'){
   if(!issueRoute)checkCsrf(request,{...config,csrfCookieName:config.csrfCookieName+(request.headers.get('x-oncare-surface')==='help'?'-help':'')},cookies(request.headers.get('cookie')||''));
   assert(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json',bad());const bytes=await request.arrayBuffer();assert(bytes.byteLength<=16384,bad());
   try{b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw bad();}
  }
  if(issueRoute){assert(request.method==='POST',bad());return text(await issue(db,config,b));}
  if(path==='/api/v1/help/bootstrap'&&request.method==='GET'){
   const data=await referenceData(db);const existing=cookies(request.headers.get('cookie')||'')[formName(config)];
   if(existing){try{const current=await form(db,config,request);if(!current.context.departments?.length)return json(data);}catch{}}
   return formResponse(db,config,{},data);
  }
  if(path==='/api/v1/help/context/consume'&&request.method==='POST'){
   v.fields(b,['context_key']);assert(typeof b.context_key==='string'&&/^[A-Za-z0-9_-]{43}$/.test(b.context_key),bad());
   return await db.transaction(async tx=>{
    const row=(await tx.query('SELECT *,expires_at>now() valid FROM help_contexts WHERE key_hash=$1 FOR UPDATE',[hash(config,'context',b.context_key)])).rows[0];
    assert(row,new AppError(400,'HELP_CONTEXT_INVALID','EMR 부서정보를 불러오지 못했습니다.'));
    assert(!row.consumed_at,new AppError(400,'HELP_CONTEXT_USED','이미 사용된 EMR 부서정보 연계키입니다.'));
    assert(row.valid,new AppError(400,'HELP_CONTEXT_EXPIRED','EMR 부서정보 연계키가 만료되었습니다.'));
    const stored=row.context||{};
    const {departments,matched,unmatched}=await matchDepartments(tx,stored.references||stored.departments||[]);
    const counts=stored.references?{received:stored.references.length,matched,unregistered:unmatched.length,eligible:departments.length}:null;
    const pcs=config.helpPcMetadata?(stored.pcs||[]).filter(pc=>departments.some(department=>department.code===pc.code)):[];
    const outcome=departments.length?'MATCHED':!counts?'UNAVAILABLE':matched?'NO_ELIGIBLE_DEPARTMENT':'NO_REGISTERED_DEPARTMENT';
    await tx.query("UPDATE help_contexts SET consumed_at=now(),context='{}'::jsonb WHERE key_hash=$1",[row.key_hash]);
    const response={departments,pcs,outcome,counts};
    return departments.length?formResponse(tx,config,{departments,pcs},response):json(response);
   });
  }
  const f=await form(db,config,request);
  if(path==='/api/v1/help/guides'&&request.method==='GET'){const eq=new URL(request.url).searchParams.get('equipment_type_id');v.uuid(eq);return json((await db.query('SELECT g.id,g.title,g.symptom,g.steps,g.precautions,g.contact_when,g.version FROM selfcare_guides g JOIN equipment_types e ON e.id=g.equipment_type_id WHERE g.equipment_type_id=$1 AND g.active AND e.active ORDER BY g.sort_order,g.id',[eq])).rows);}
  if(path==='/api/v1/help/selfcare-results'&&request.method==='POST')return json(await selfcare(db,f,b),201);
  if(path==='/api/v1/help/repairs'&&request.method==='POST')return json(await createRepair(db,config,f,b,request.headers.get('user-agent')||''),201);
  return json(null,404);
 }catch(e){const status=issueRoute?([400,403,429].includes(e.status)?e.status:500):([400,401,403,409,422,429].includes(e.status)?e.status:500);const message=status===500?'서버 오류가 발생했습니다.':status===429?'반복 요청이 많습니다. 잠시 후 다시 시도해 주세요.':e.message||'잘못된 요청입니다.';
  return issueRoute?text(message,status):Response.json({error:{code:e.code||'HELP_ERROR',message}},{status,headers:{'cache-control':'no-store','referrer-policy':'no-referrer'}});
 }
};}
