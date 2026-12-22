import {assert,denied,invalid,AppError} from './errors.mjs';
import * as v from './validation.mjs';
import {audit,currentAdmin,conflict,notFound} from './store.mjs';
export const eventTypes=['NEW_WEB_REQUEST','UNACCEPTED_REMINDER','ASSIGNED','REASSIGNED','REQUEST_CANCELLED'];
export function staff(actor){assert(['ADMIN','TECHNICIAN'].includes(actor.user_type),denied());}
async function current(tx,actor){staff(actor);const row=(await tx.query(`SELECT u.active,u.user_type,u.credential_version,u.must_change_password,now() clock,
 ($2::text IS NULL OR EXISTS(SELECT 1 FROM auth_sessions WHERE token_hash=$2 AND revoked_at IS NULL AND expires_at>now())) session_valid FROM users u WHERE u.id=$1 FOR SHARE OF u`,[actor.id,actor.session_hash||null])).rows[0];assert(row?.active&&row.session_valid&&['ADMIN','TECHNICIAN'].includes(row.user_type)&&!row.must_change_password&&row.credential_version===actor.credential_version,denied());return row;}
const effectivePollSeconds=value=>value===30?10:value;
export async function settings(db){const stored=(await db.query('SELECT * FROM notification_settings WHERE singleton=true')).rows[0];return {...stored,poll_seconds:effectivePollSeconds(stored.poll_seconds)};}
const labels={NEW_WEB_REQUEST:'신규 웹 수리 신청',UNACCEPTED_REMINDER:'미접수 수리 신청 재알림',ASSIGNED:'담당 업무 지정',REASSIGNED:'업무 담당자 변경',REQUEST_CANCELLED:'현장 신청 취소'};
// 전역 추가 잠금은 이벤트 ID의 커밋 순서를 보장하여 증가 커서가 늦게 커밋된 작은 ID를 놓치지 않게 합니다.
async function addEvent(tx,actor,row,type,key,round=null,targets=null,at=null){
 await tx.query('SELECT pg_advisory_xact_lock(22400401)');
 const e=(await tx.query(`INSERT INTO notification_events(repair_id,event_type,title,message,priority,deduplication_key,reminder_round,created_by,is_test,created_at,resolved_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,(SELECT name<>'PRODUCTION' FROM app_environment WHERE singleton),COALESCE($9::timestamptz,now()),CASE WHEN $2='REQUEST_CANCELLED' THEN now() ELSE NULL END)
 ON CONFLICT(deduplication_key) DO NOTHING RETURNING *`,[row.id,type,labels[type],'관련 업무의 최신 상태를 확인해 주세요.',row.urgent?'HIGH':'NORMAL',key,round,actor?.id||null,at])).rows[0];
 if(!e)return null;
 if(targets)await tx.query(`INSERT INTO notification_recipients(event_id,user_id) SELECT $1,u.id FROM users u WHERE u.active AND u.user_type IN ('TECHNICIAN','ADMIN') AND u.id=ANY($2::uuid[]) ON CONFLICT DO NOTHING`,[e.id,targets]);
 else await tx.query(`INSERT INTO notification_recipients(event_id,user_id) SELECT $1,u.id FROM users u CROSS JOIN notification_settings s WHERE s.singleton AND u.active AND ($2::text NOT IN ('NEW_WEB_REQUEST','UNACCEPTED_REMINDER') OR u.receives_new_repair_alerts) AND u.user_type=ANY(s.recipient_roles) AND (cardinality(s.recipient_user_ids)=0 OR u.id=ANY(s.recipient_user_ids)) ON CONFLICT DO NOTHING`,[e.id,type]);
 await audit(tx,actor,'NOTIFICATION_EVENT',type,String(e.id),null,{id:String(e.id)},'SUCCESS');return e;
}
// 기존 수리이력 저장 transaction 안에서만 호출합니다. 표시/소리 실패는 이 함수를 호출하지 않습니다.
export async function onRepairChange(tx,actor,kind,before,row){
 if(!before&&row.request_source==='WEB'&&row.status==='REQUESTED')await addEvent(tx,actor,row,'NEW_WEB_REQUEST','WEB_NEW:'+row.id);
 if(before?.status==='REQUESTED'&&row.status!=='REQUESTED')await tx.query("UPDATE notification_events SET resolved_at=now() WHERE repair_id=$1 AND resolved_at IS NULL AND event_type IN ('NEW_WEB_REQUEST','UNACCEPTED_REMINDER')",[row.id]);
 if(['COMPLETED','CANCELLED'].includes(row.status))await tx.query('UPDATE notification_events SET resolved_at=now() WHERE repair_id=$1 AND resolved_at IS NULL',[row.id]);
 if(before&&before.assigned_user_id!==row.assigned_user_id&&row.assigned_user_id&&!['COMPLETED','CANCELLED'].includes(row.status)){
  const type=before.assigned_user_id?'REASSIGNED':'ASSIGNED';await addEvent(tx,actor,row,type,`${type}:${row.id}:${row.version}`,null,[before.assigned_user_id,row.assigned_user_id].filter(Boolean));
 }else if(!before&&row.assigned_user_id&&row.status!=='COMPLETED')await addEvent(tx,actor,row,'ASSIGNED',`ASSIGNED:${row.id}:${row.version}`,null,[row.assigned_user_id]);
 if(kind==='PORTAL_CANCEL')await addEvent(tx,actor,row,'REQUEST_CANCELLED','CANCELLED:'+row.id);
}
export async function generateReminders(db,actor,{testNow=null,testRepairIds=null}={}){staff(actor);return db.transaction(async tx=>{const who=await current(tx,actor);const s=await settings(tx);if(!s.reminder_enabled||!s.max_reminders)return 0;
 if(testNow){assert((await tx.query('SELECT name FROM app_environment WHERE singleton')).rows[0].name!=='PRODUCTION',denied());assert(Number.isFinite(Date.parse(testNow))&&Array.isArray(testRepairIds)&&testRepairIds.length>0&&testRepairIds.length<=5,invalid());testRepairIds.forEach(v.uuid);}else assert(!testRepairIds,invalid());
 const now=testNow||who.clock;
 // 각 업무행 잠금과 회차 고유키를 함께 사용합니다. 한 번 조회에 누적 회차를 몰아서 발송하지 않습니다.
 const rows=(await tx.query(`SELECT r.* FROM repair_requests r WHERE r.request_source='WEB' AND r.status='REQUESTED' AND ($5::uuid[] IS NULL OR r.id=ANY($5::uuid[]))
 AND (SELECT count(*) FROM notification_events e WHERE e.repair_id=r.id AND e.event_type='UNACCEPTED_REMINDER')<$1
 AND $2::timestamptz>=COALESCE((SELECT max(e.created_at) FROM notification_events e WHERE e.repair_id=r.id AND e.event_type='UNACCEPTED_REMINDER')+($3::int*interval '1 minute'),r.requested_at+($4::int*interval '1 minute'))
 ORDER BY r.requested_at,r.id LIMIT 50 FOR UPDATE OF r SKIP LOCKED`,[s.max_reminders,now,s.repeat_reminder_minutes,s.first_reminder_minutes,testRepairIds])).rows;
 let count=0;for(const row of rows){const round=Number((await tx.query("SELECT count(*) n FROM notification_events WHERE repair_id=$1 AND event_type='UNACCEPTED_REMINDER'",[row.id])).rows[0].n)+1;if(round<=s.max_reminders&&await addEvent(tx,null,row,'UNACCEPTED_REMINDER',`REMINDER:${row.id}:${round}`,round,null,now))count++;}
 return count;});}
function id(value,zero=false){const raw=String(value??'');assert(/^\d{1,19}$/.test(raw)&&BigInt(raw)>=(zero?0n:1n)&&BigInt(raw)<=9223372036854775807n,invalid());return raw;}
async function throttle(db,actor){const r=(await db.query(`INSERT INTO notification_rate_limits(user_id,window_start,requests) VALUES($1,now(),1) ON CONFLICT(user_id) DO UPDATE SET requests=CASE WHEN notification_rate_limits.window_start<now()-interval '1 minute' THEN 1 ELSE notification_rate_limits.requests+1 END,window_start=CASE WHEN notification_rate_limits.window_start<now()-interval '1 minute' THEN now() ELSE notification_rate_limits.window_start END RETURNING requests`,[actor.id])).rows[0];assert(r.requests<=90,new AppError(429,'NOTIFICATION_RATE_LIMIT','알림 조회가 너무 잦습니다. 잠시 후 다시 시도해 주세요.'));}
const joins=` FROM notification_recipients n JOIN notification_events e ON e.id=n.event_id JOIN repair_requests r ON r.id=e.repair_id JOIN departments d ON d.id=r.department_id JOIN equipment_types q ON q.id=r.equipment_type_id`;
const cols=`n.id recipient_id,e.id event_id,e.event_type,e.title,e.message,e.priority,e.created_at,e.resolved_at,e.is_test,e.reminder_round,n.read_at,n.dismissed_at,r.id repair_id,r.repair_no,r.version repair_version,r.status,r.assigned_user_id,r.accepted_at,r.requested_at,r.urgent,d.name department_name,q.name equipment_name,r.equipment_location,r.requester_name,r.requester_extension,r.request_source,r.help_entry_channel,left(r.symptom,300) symptom`;
const retention=`(e.resolved_at IS NULL OR e.created_at>=now()-((SELECT retention_days FROM notification_settings WHERE singleton)::int*interval '1 day'))`;
const unreadWhere=` WHERE n.user_id=$1 AND n.read_at IS NULL AND n.dismissed_at IS NULL AND ${retention}`;
const unreadColumns="count(*)::int unread_count,count(*) FILTER (WHERE e.event_type='NEW_WEB_REQUEST')::int unread_new_request_count";
export async function unreadCounts(db,actor){staff(actor);return (await db.query(`SELECT ${unreadColumns}${joins}${unreadWhere}`,[actor.id])).rows[0];}
export async function unreadCount(db,actor){return (await unreadCounts(db,actor)).unread_count;}
const popupKey=id=>'notification_popup_'+id.replaceAll('-','');
const popupDefaults={popup_max_visible:3,popup_auto_close_seconds:15};
async function popupPreferences(db,actor){const row=(await db.query('SELECT value FROM system_settings WHERE key=$1',[popupKey(actor.id)])).rows[0],value=row?.value||{};return{popup_max_visible:Number.isInteger(value.popup_max_visible)&&value.popup_max_visible>=1&&value.popup_max_visible<=3?value.popup_max_visible:3,popup_auto_close_seconds:Number.isInteger(value.popup_auto_close_seconds)&&value.popup_auto_close_seconds>=1&&value.popup_auto_close_seconds<=120?value.popup_auto_close_seconds:15};}
export async function preferences(db,actor){staff(actor);let row=(await db.query('SELECT * FROM notification_preferences WHERE user_id=$1',[actor.id])).rows[0];if(!row)row=(await db.query('INSERT INTO notification_preferences(user_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING *',[actor.id])).rows[0]||(await db.query('SELECT * FROM notification_preferences WHERE user_id=$1',[actor.id])).rows[0];return{...row,...await popupPreferences(db,actor)};}
export async function savePreferences(db,actor,body){staff(actor);v.fields(body,['expected_version','sound_enabled','popup_enabled','browser_notification_enabled','sound_volume',...Object.keys(popupDefaults)]);const values=[v.bool(body.sound_enabled),v.bool(body.popup_enabled),v.bool(body.browser_notification_enabled),body.sound_volume];assert(Number.isInteger(values[3])&&values[3]>=0&&values[3]<=100,invalid());for(const[k,max]of[['popup_max_visible',3],['popup_auto_close_seconds',120]])if(body[k]!==undefined)assert(Number.isInteger(body[k])&&body[k]>=1&&body[k]<=max,invalid('팝업은1~3개, 자동 닫힘은1~120초로 설정해 주세요.'));return db.transaction(async tx=>{await current(tx,actor);await preferences(tx,actor);const old=(await tx.query('SELECT version FROM notification_preferences WHERE user_id=$1 FOR UPDATE',[actor.id])).rows[0];assert(old.version===v.version(body.expected_version),conflict());const r=(await tx.query('UPDATE notification_preferences SET sound_enabled=$1,popup_enabled=$2,browser_notification_enabled=$3,sound_volume=$4 WHERE user_id=$5 RETURNING *',[...values,actor.id])).rows[0];if(body.popup_max_visible!==undefined||body.popup_auto_close_seconds!==undefined){const ui={...await popupPreferences(tx,actor)};for(const k of Object.keys(popupDefaults))if(body[k]!==undefined)ui[k]=body[k];await tx.query('INSERT INTO system_settings(key,value,locked,updated_by) VALUES($1,$2::jsonb,true,$3) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by',[popupKey(actor.id),JSON.stringify(ui),actor.id]);}await audit(tx,actor,'NOTIFICATION_PREFERENCES','notification_preferences',actor.id,{id:actor.id,version:old.version},{id:actor.id,version:r.version});return{...r,...await popupPreferences(tx,actor)};});}
export async function list(db,actor,url){staff(actor);const page=Number(url.searchParams.get('page')||1);assert(Number.isInteger(page)&&page>=1&&page<=10000,invalid());const values=[actor.id],where=['n.user_id=$1',retention];
 if(url.searchParams.get('filter')==='unread')where.push('n.read_at IS NULL AND n.dismissed_at IS NULL');else if(url.searchParams.get('filter')==='hidden')where.push('n.dismissed_at IS NOT NULL');else where.push('n.dismissed_at IS NULL');if(url.searchParams.get('type')){values.push(v.enumValue(url.searchParams.get('type'),eventTypes));where.push('e.event_type=$2');}
 const total=Number((await db.query('SELECT count(*) n'+joins+' WHERE '+where.join(' AND '),values)).rows[0].n);values.push(30,(page-1)*30);const rows=(await db.query(`SELECT ${cols}${joins} WHERE ${where.join(' AND ')} ORDER BY e.id DESC LIMIT $${values.length-1} OFFSET $${values.length}`,values)).rows;
 return {rows,total,page,limit:30,...await unreadCounts(db,actor),high_watermark:(await db.query('SELECT COALESCE(max(id),0)::text id FROM notification_events')).rows[0].id};}
export async function mark(db,actor,recipientId,action,body){staff(actor);v.fields(body,action==='all'?['up_to_event_id']:[]);return db.transaction(async tx=>{await current(tx,actor);let rows;
 if(action==='all')rows=(await tx.query('UPDATE notification_recipients SET read_at=COALESCE(read_at,now()) WHERE user_id=$1 AND event_id<=$2 AND read_at IS NULL RETURNING id',[actor.id,id(body.up_to_event_id,true)])).rows;
 else {const column=action==='dismiss'?'dismissed_at':'read_at';rows=(await tx.query(`UPDATE notification_recipients SET ${column}=COALESCE(${column},now()) WHERE id=$1 AND user_id=$2 RETURNING id`,[id(recipientId),actor.id])).rows;assert(rows.length,notFound());}
 await audit(tx,actor,'NOTIFICATION_'+action.toUpperCase(),'notification_recipients',action==='all'?actor.id:String(recipientId),null,{id:actor.id});return {updated:rows.length};});}
export async function claim(db,actor,recipientId,body){
 staff(actor);v.fields(body,['browser_id','attempt_id','tab_id']);
 const browser=v.uuid(body.browser_id).toLowerCase();
 const attempt=body.attempt_id===undefined?null:v.uuid(body.attempt_id).toLowerCase();
 const tab=body.tab_id===undefined?null:v.uuid(body.tab_id);
 // The browser prefix provides stable deduplication. The attempt suffix identifies an exact HTTP retry.
 const prefix=browser.slice(0,-12);
 const presentation=attempt?prefix+attempt.slice(-12):browser;
 return db.transaction(async tx=>{
  await current(tx,actor);
  if(tab){
   const lease=(await tx.query('SELECT 1 FROM notification_browser_leases WHERE user_id=$1 AND browser_id=$2 AND tab_id=$3 AND expires_at>now()',[actor.id,browser,tab])).rows[0];
   if(!lease)return {claimed:false};
  }
  const row=(await tx.query(`SELECT e.id,e.event_type,r.status,n.read_at,n.dismissed_at,e.resolved_at${joins} WHERE n.id=$1 AND n.user_id=$2 FOR UPDATE OF n`,[id(recipientId),actor.id])).rows[0];
  assert(row,notFound());
  if(row.read_at||row.dismissed_at||row.resolved_at||(['NEW_WEB_REQUEST','UNACCEPTED_REMINDER'].includes(row.event_type)&&row.status!=='REQUESTED'))return {claimed:false};
  const existing=(await tx.query('SELECT browser_id FROM notification_presentations WHERE event_id=$1 AND user_id=$2 AND browser_id::text LIKE $3 LIMIT 1',[row.id,actor.id,prefix+'%'])).rows[0];
  if(existing)return {claimed:Boolean(attempt)&&existing.browser_id===presentation};
  const inserted=(await tx.query('INSERT INTO notification_presentations(event_id,user_id,browser_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id',[row.id,actor.id,presentation])).rows;
  return {claimed:inserted.length===1};
 });
}
export async function poll(db,actor,url){staff(actor);await throttle(db,actor);const browser=v.uuid(url.searchParams.get('browser_id')),tab=v.uuid(url.searchParams.get('tab_id')),cursor=id(url.searchParams.get('cursor')||'0',true),bootstrap=url.searchParams.get('bootstrap')==='true';
 const s=await settings(db);
 const fromSession=bootstrap&&url.searchParams.get('from_session')==='true'&&url.searchParams.get('latest')==='true'&&Boolean(actor.session_hash);
 if(url.searchParams.get('coordination')!=='locks'){
  const lease=(await db.query(`INSERT INTO notification_browser_leases(user_id,browser_id,tab_id,expires_at) VALUES($1,$2,$3,now()+($4::int*interval '1 second')) ON CONFLICT(user_id,browser_id) DO UPDATE SET tab_id=EXCLUDED.tab_id,expires_at=EXCLUDED.expires_at WHERE notification_browser_leases.tab_id=EXCLUDED.tab_id OR notification_browser_leases.expires_at<=now() RETURNING tab_id`,[actor.id,browser,tab,Math.max(45,s.poll_seconds*2+5)])).rows[0];if(!lease)return {leader:false,poll_seconds:s.poll_seconds};
 }
 await generateReminders(db,actor);const metadata=(await db.query(`SELECT (SELECT COALESCE(max(id),0)::text FROM notification_events) high,
 counts.*,
 (SELECT count(*)::int FROM repair_requests WHERE request_source='WEB' AND status='REQUESTED') pending_web_count,now() server_time FROM (SELECT ${unreadColumns}${joins}${unreadWhere}) counts`,[actor.id])).rows[0],high=metadata.high;
 // 최신 우선은 표시용 최신50건을 반환하고 초과 기록은 알림센터에 보존합니다.
 const latest=url.searchParams.get('latest')==='true',eligible=`n.user_id=$1 AND e.id>$2 AND e.id<=$3 AND ${retention} AND n.read_at IS NULL AND n.dismissed_at IS NULL AND e.resolved_at IS NULL AND e.event_type<>'REQUEST_CANCELLED' AND (e.event_type NOT IN ('NEW_WEB_REQUEST','UNACCEPTED_REMINDER') OR (r.status='REQUESTED' AND ${s.new_request_enabled?'true':'false'} AND (e.event_type<>'UNACCEPTED_REMINDER' OR ${s.reminder_enabled?'true':'false'})))`;
 const startCondition=fromSession?" AND e.event_type='NEW_WEB_REQUEST' AND e.created_at>=(SELECT created_at FROM auth_sessions WHERE token_hash=$4)":'';
 const eventParams=fromSession?[actor.id,cursor,high,actor.session_hash]:[actor.id,cursor,high];
 const rows=bootstrap&&!fromSession?[]:(await db.query(`SELECT ${cols}${joins} WHERE ${latest?eligible+startCondition:'n.user_id=$1 AND e.id>$2 AND e.id<=$3 AND '+retention} ORDER BY e.id ${latest?'DESC':'ASC'} LIMIT 50`,eventParams)).rows;
 const eligibleCount=latest&&rows.length===50?Number((await db.query('SELECT count(*) n'+joins+' WHERE '+eligible+startCondition,eventParams)).rows[0].n):rows.length;
 const raw=url.searchParams.get('visible')||'',visible=raw?raw.split(',').map(x=>id(x)):[];assert(visible.length<=5,invalid());
 const updates=visible.length?(await db.query(`SELECT ${cols}${joins} WHERE n.user_id=$1 AND n.id=ANY($2::bigint[])`,[actor.id,visible])).rows:[];
 return {leader:true,events:rows,updates,cursor:latest?high:rows.length===50?String(rows.at(-1).event_id):high,new_eligible_count:eligibleCount,overflow_unlisted_count:Math.max(0,eligibleCount-rows.length),unread_count:metadata.unread_count,unread_new_request_count:metadata.unread_new_request_count,pending_web_count:metadata.pending_web_count,preferences:await preferences(db,actor),settings:s,server_time:metadata.server_time};
}
export async function releaseLease(db,actor,body){staff(actor);v.fields(body,['browser_id','tab_id']);await db.query('UPDATE notification_browser_leases SET expires_at=now() WHERE user_id=$1 AND browser_id=$2 AND tab_id=$3',[actor.id,v.uuid(body.browser_id),v.uuid(body.tab_id)]);return {released:true};}
const settingKeys=['new_request_enabled','poll_seconds','reminder_enabled','first_reminder_minutes','repeat_reminder_minutes','max_reminders','recipient_roles','recipient_user_ids','retention_days','after_hours_policy','after_hours_note'];
export async function adminSettings(db,actor){assert(actor.user_type==='ADMIN',denied());return {...await settings(db),available_users:(await db.query("SELECT id,display_name,user_type FROM users WHERE active AND user_type IN ('TECHNICIAN','ADMIN') ORDER BY display_name")).rows};}
export async function saveSettings(db,actor,body){v.fields(body,[...settingKeys,'expected_version']);assert(actor.user_type==='ADMIN',denied());for(const k of ['new_request_enabled','reminder_enabled'])v.bool(body[k]);
 for(const [key,min,max]of [['poll_seconds',5,300],['first_reminder_minutes',1,1440],['repeat_reminder_minutes',1,1440],['max_reminders',0,10],['retention_days',7,3650]])assert(Number.isInteger(body[key])&&body[key]>=min&&body[key]<=max,invalid());
 assert(Array.isArray(body.recipient_roles)&&body.recipient_roles.length>0&&body.recipient_roles.length<=2,invalid());body.recipient_roles.forEach(x=>v.enumValue(x,['TECHNICIAN','ADMIN']));assert(Array.isArray(body.recipient_user_ids)&&body.recipient_user_ids.length<=100,invalid());body.recipient_user_ids.forEach(v.uuid);v.enumValue(body.after_hours_policy,['UNCONFIRMED','INFORMATION_ONLY']);v.text(body.after_hours_note,200);
 return db.transaction(async tx=>{await currentAdmin(tx,actor);const before=(await tx.query('SELECT * FROM notification_settings WHERE singleton FOR UPDATE')).rows[0];assert(before.version===v.version(body.expected_version),conflict());if(body.recipient_user_ids.length){const n=Number((await tx.query("SELECT count(*) n FROM users WHERE id=ANY($1::uuid[]) AND active AND user_type IN ('TECHNICIAN','ADMIN')",[body.recipient_user_ids])).rows[0].n);assert(n===new Set(body.recipient_user_ids).size,invalid('수신 대상 계정을 확인해 주세요.'));}
 const values=settingKeys.map(k=>k==='poll_seconds'?effectivePollSeconds(body[k]):body[k]);values.push(actor.id);const after=(await tx.query(`UPDATE notification_settings SET ${settingKeys.map((k,i)=>`${k}=$${i+1}`).join(',')},updated_by=$${values.length} WHERE singleton RETURNING *`,values)).rows[0];await audit(tx,actor,'NOTIFICATION_SETTINGS','notification_settings','singleton',{id:'singleton',version:before.version},{id:'singleton',version:after.version});return after;});}
