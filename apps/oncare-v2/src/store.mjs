import { randomUUID } from 'node:crypto';
import { AppError, assert, denied, invalid } from './errors.mjs';
import * as v from './validation.mjs';
import {operationKinds} from './equipment-effects.mjs';
export const registries = Object.freeze({
  departments: { table: 'departments', label: '부서', type: 'department' },
  'work-types': { table: 'work_types', label: '업무구분' },
  'equipment-types': { table: 'equipment_types', label: '장비구분', type: 'equipment' },
  'progress-codes': { table: 'progress_codes', label: '세부 진행상태' },
  'symptom-templates': { table: 'symptom_templates', label: '장애 증상 문구', type: 'template' },
  'resolution-templates': { table: 'resolution_templates', label: '처리 문구', type: 'template' }
});
const snapshotKeys = ['is_assignable','receives_new_repair_alerts','external_help_allowed','external_view_allowed','external_login_user_id','id','login_id','display_name','user_type','department_id','active','must_change_password',
    'version','code','name','category','sort_order','notes','icon_id','equipment_type_id','body','key','value','locked','portal_visible','operation_kind'];
export function snapshot(row) { return row ? Object.fromEntries(snapshotKeys.filter(k => Object.hasOwn(row,k)).map(k => [k,row[k]])) : null; }
export async function audit(tx, actor, action, targetType, targetId, before, after, result = 'SUCCESS', correlationId = randomUUID()) {
  await tx.query(`INSERT INTO audit_logs(actor_id,action,target_type,target_id,before_value,after_value,result,correlation_id)
    VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8)`,
    [actor?.id || null, action, targetType, targetId, JSON.stringify(snapshot(before)), JSON.stringify(snapshot(after)), result, correlationId]);
}
async function currentRole(tx, actor, roles) {
  const row = (await tx.query('SELECT id,user_type,active,credential_version,must_change_password FROM users WHERE id=$1 FOR SHARE', [actor.id])).rows[0];
  assert(row?.active && row.user_type === actor.user_type && roles.includes(row.user_type) && !row.must_change_password && row.credential_version === actor.credential_version, denied());
  if (actor.session_hash) assert((await tx.query('SELECT token_hash FROM auth_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now()',[actor.session_hash])).rows[0],denied());
}
export async function currentAdmin(tx,actor){return currentRole(tx,actor,['ADMIN']);}
export const conflict = () => new AppError(409,'VERSION_CONFLICT','다른 사용자가 변경했습니다. 최신 정보를 다시 조회해 주세요.');
export const notFound = () => new AppError(404,'NOT_FOUND','항목을 찾을 수 없습니다.');
export async function revokeUser(tx, userId) {
  await tx.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [userId]);
}
function recordInput(kind, body) {
  const spec = Object.hasOwn(registries,kind) ? registries[kind] : null; assert(spec, notFound());
  const allowed = ['code','name','sort_order','active','notes','expected_version'];
  if(kind==='progress-codes')allowed.push('portal_visible');
  if(kind==='work-types')allowed.push('operation_kind');
  if (spec.type === 'department') allowed.push('category','external_help_allowed');
  if (spec.type === 'equipment') allowed.push('icon_id');
  if (spec.type === 'template') allowed.push('body','equipment_type_id');
  v.fields(body,allowed);
  const values = { code: v.code(body.code), name: v.text(body.name,100,{required:true}), sort_order: v.order(body.sort_order),
    active: v.bool(body.active), notes: v.text(body.notes ?? '',500) };
  if(kind==='progress-codes')values.portal_visible=v.bool(body.portal_visible??false);
  if(kind==='work-types'&&body.operation_kind!==undefined)values.operation_kind=v.enumValue(body.operation_kind,operationKinds);
  if (spec.type === 'department') values.category = v.enumValue(body.category,v.DEPARTMENT_KINDS);
  if (spec.type === 'department' && Object.hasOwn(body,'external_help_allowed')) values.external_help_allowed=v.bool(body.external_help_allowed);
  if (spec.type === 'equipment') values.icon_id = v.enumValue(body.icon_id || 'device',
    ['pc','monitor','printer','label','barcode','laptop','tablet','network','keyboard','mouse','device']);
  if (spec.type === 'template') { values.body = v.text(body.body,1000,{required:true}); values.equipment_type_id = body.equipment_type_id ? v.uuid(body.equipment_type_id) : null; }
  return {spec,values};
}
export async function saveRecord(db, actor, kind, id, body, correlationId) {
  const staffDepartment=actor.user_type==='TECHNICIAN'&&kind==='departments'&&!id;
  assert(actor.user_type==='ADMIN'||staffDepartment,denied());
  if(staffDepartment)body={...body,code:body.code||'LOCAL_'+randomUUID().replaceAll('-','').toUpperCase()};
  const {spec,values} = recordInput(kind,body);
  if(staffDepartment){values.name=values.name.normalize('NFKC').trim().replace(/\s+/g,' ');values.registration_source='STAFF_REGISTERED';}
  return db.transaction(async tx => {
    await currentRole(tx,actor,staffDepartment?['TECHNICIAN']:['ADMIN']);
    if(staffDepartment){await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))',['staff-department-registration']);const duplicate=(await tx.query("SELECT id FROM departments WHERE lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g'))=$1 LIMIT 1",[values.name.toLocaleLowerCase()])).rows[0];assert(!duplicate,new AppError(409,'DUPLICATE_DEPARTMENT','같은 이름의 부서가 이미 있습니다. 부서 목록을 확인해 주세요.'));}
    let before;
    if (id) {
      v.uuid(id); before = (await tx.query(`SELECT * FROM ${spec.table} WHERE id=$1 FOR UPDATE`,[id])).rows[0];
      assert(before,notFound()); assert(before.version === v.version(body.expected_version),conflict());
      assert(values.code === before.code,invalid('코드는 변경할 수 없습니다. 필요하면 새 코드를 등록해 주세요.'));
      if(kind==='work-types'&&values.operation_kind!==undefined&&values.operation_kind!==before.operation_kind)assert(!(await tx.query('SELECT id FROM repair_requests WHERE work_type_id=$1 LIMIT 1',[id])).rows.length,invalid('사용 이력이 있는 업무구분의 처리 유형은 바꿀 수 없습니다.'));
    }
    if (values.equipment_type_id) {
      const equipment = (await tx.query('SELECT id,active FROM equipment_types WHERE id=$1 FOR SHARE',[values.equipment_type_id])).rows[0];
      assert(equipment&&(equipment.active||(before?.equipment_type_id===values.equipment_type_id&&!values.active)),invalid('사용 중인 장비구분을 선택해 주세요.'));
    }
    const keys = Object.keys(values), params = Object.values(values);
    let row;
    if (id) {
      params.push(actor.id,id);
      row = (await tx.query(`UPDATE ${spec.table} SET ${keys.map((k,i)=>`${k}=$${i+1}`).join(',')},updated_by=$${keys.length+1}
        WHERE id=$${keys.length+2} RETURNING *`,params)).rows[0];
    } else {
      params.push(actor.id);
      row = (await tx.query(`INSERT INTO ${spec.table}(${keys.join(',')},created_by,updated_by)
        VALUES(${keys.map((_,i)=>`$${i+1}`).join(',')},$${keys.length+1},$${keys.length+1}) RETURNING *`,params)).rows[0];
    }
    if (spec.type === 'department' && !row.active) {
      await tx.query(`UPDATE auth_sessions SET revoked_at=now() WHERE revoked_at IS NULL AND user_id IN
        (SELECT id FROM users WHERE department_id=$1 AND user_type='DEPARTMENT')`,[row.id]);
    }
    await audit(tx,actor,id?'UPDATE_CODE':'CREATE_CODE',spec.table,row.id,before,row,'SUCCESS',correlationId);
    return row;
  });
}
export async function listRecords(db, actor, kind, params, admin = false) {
  const spec = Object.hasOwn(registries,kind) ? registries[kind] : null; assert(spec,notFound());
  if(actor.user_type==='DEPARTMENT')assert(['departments','equipment-types','symptom-templates'].includes(kind),denied());
  if (admin) assert(actor.user_type === 'ADMIN'||(actor.user_type==='TECHNICIAN'&&kind==='departments'),denied());
  const conditions = ['(code ILIKE $1 OR name ILIKE $1)'], values = [`%${params.q}%`];
  if (!admin) {
    conditions.push('active=true');
    if (kind === 'departments' && actor.user_type === 'DEPARTMENT') { values.push(actor.department_id); conditions.push(`id=$${values.length}`); }
  }
  const where = conditions.join(' AND ');
  const total = Number((await db.query(`SELECT count(*) AS count FROM ${spec.table} WHERE ${where}`,values)).rows[0].count);
  values.push(params.limit,params.offset);
  const columns = admin ? '*' : `id,code,name,sort_order${kind==='work-types'?',operation_kind':''}${spec.type==='equipment'?',icon_id':''}${spec.type==='template'?',body,equipment_type_id':''}`;
  const rows = (await db.query(`SELECT ${columns} FROM ${spec.table} WHERE ${where} ORDER BY sort_order,name,id LIMIT $${values.length-1} OFFSET $${values.length}`,values)).rows;
  return {rows,total,page:params.page,limit:params.limit};
}
const publicUserColumns = 'u.id,u.login_id,u.display_name,u.user_type,u.department_id,u.active,u.is_assignable,u.receives_new_repair_alerts,u.must_change_password,u.last_login_at,u.created_at,u.updated_at,u.version,d.name AS department_name';
export async function listUsers(db, actor, params) {
  assert(actor.user_type==='ADMIN',denied());
  const term=`%${params.q}%`;
  return { rows:(await db.query(`SELECT ${publicUserColumns} FROM users u LEFT JOIN departments d ON d.id=u.department_id
      WHERE u.login_id ILIKE $1 OR u.display_name ILIKE $1 ORDER BY u.created_at DESC,u.id LIMIT $2 OFFSET $3`,[term,params.limit,params.offset])).rows,
    total:Number((await db.query('SELECT count(*) AS count FROM users WHERE login_id ILIKE $1 OR display_name ILIKE $1',[term])).rows[0].count),page:params.page,limit:params.limit };
}
export async function saveUser(db, actor, id, body, hash, correlationId) {
  v.fields(body,['login_id','display_name','user_type','department_id','active','password','expected_version','is_assignable','receives_new_repair_alerts']);
  const role=v.enumValue(body.user_type,v.ROLES), department=body.department_id?v.uuid(body.department_id):null;
  assert(role!=='DEPARTMENT'||department,invalid('부서 계정은 소속 부서가 필요합니다.'));
  const name=v.text(body.display_name,100,{required:true}), active=v.bool(body.active);
  const login=id?null:v.loginId(body.login_id);
  if (id && Object.hasOwn(body,'password')) throw invalid('비밀번호 초기화 기능을 사용해 주세요.');
  return db.transaction(async tx => {
    await tx.query("SELECT key FROM security_mutex WHERE key='admin-membership' FOR UPDATE");
    await currentAdmin(tx,actor);
    let before;
    if (id) { v.uuid(id); before=(await tx.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0]; assert(before,notFound()); assert(before.version===v.version(body.expected_version),conflict()); }
    const canOperate=['ADMIN','TECHNICIAN'].includes(role);
    const flags=['is_assignable','receives_new_repair_alerts'].map(key=>{
      if(Object.hasOwn(body,key)){const enabled=v.bool(body[key]);assert(!enabled||canOperate,invalid('조회 전용 또는 부서 계정에는 담당자 및 실무 알림을 설정할 수 없습니다.'));return enabled;}
      return canOperate&&(['ADMIN','TECHNICIAN'].includes(before?.user_type)?before[key]:true);
    });
    if (department) {
      const dept=(await tx.query('SELECT id,active FROM departments WHERE id=$1 FOR SHARE',[department])).rows[0];
      assert(dept&&(dept.active||(!active&&before?.department_id===department)),invalid('사용 중인 부서를 선택해 주세요.'));
    }
    // 관리자 두 명이 동시에 자신을 낮추어 마지막 관리자까지 사라지지 않도록 mutex 안에서 검사합니다.
    if (before?.active && before.user_type==='ADMIN' && (!active||role!=='ADMIN')) {
      const count=Number((await tx.query("SELECT count(*) AS count FROM users WHERE active=true AND user_type='ADMIN' AND id<>$1",[id])).rows[0].count);
      assert(count>0,new AppError(409,'LAST_ADMIN','마지막 관리자는 중지하거나 권한을 변경할 수 없습니다.'));
    }
    let row;
    if (id) {
      assert(body.login_id===before.login_id,invalid('로그인 아이디는 변경할 수 없습니다.'));
      row=(await tx.query(`UPDATE users SET display_name=$1,user_type=$2,department_id=$3,active=$4,
        credential_version=credential_version+1,updated_by=$5,is_assignable=$7,receives_new_repair_alerts=$8 WHERE id=$6 RETURNING *`,[name,role,department,active,actor.id,id,...flags])).rows[0];
      await tx.query('UPDATE user_roles SET role_code=$1 WHERE user_id=$2',[role,id]); await revokeUser(tx,id);
    } else {
      assert(hash,invalid());
      row=(await tx.query(`INSERT INTO users(login_id,display_name,user_type,department_id,active,password_hash,created_by,updated_by,is_assignable,receives_new_repair_alerts)
        VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,$9) RETURNING *`,[login,name,role,department,active,hash,actor.id,...flags])).rows[0];
      await tx.query('INSERT INTO user_roles(user_id,role_code) VALUES($1,$2)',[row.id,role]);
    }
    await audit(tx,actor,id?'UPDATE_USER':'CREATE_USER','users',row.id,before,row,'SUCCESS',correlationId);
    return snapshot(row);
  });
}
export async function resetPassword(db,actor,id,hash,expectedVersion,correlationId) {
  v.uuid(id);v.version(expectedVersion);
  return db.transaction(async tx => {
    await tx.query("SELECT key FROM security_mutex WHERE key='admin-membership' FOR UPDATE"); await currentAdmin(tx,actor);
    const before=(await tx.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[id])).rows[0];
    assert(before,notFound());assert(before.version===expectedVersion,conflict());
    const row=(await tx.query(`UPDATE users SET password_hash=$1,must_change_password=true,credential_version=credential_version+1,
      updated_by=$2 WHERE id=$3 RETURNING *`,[hash,actor.id,id])).rows[0]; await revokeUser(tx,id);
    await audit(tx,actor,'RESET_PASSWORD','users',id,null,{id,must_change_password:true},'SUCCESS',correlationId);
    return snapshot(row);
  });
}
export async function forceLogout(db,actor,id,correlationId) {
  v.uuid(id);
  return db.transaction(async tx => {
    await tx.query("SELECT key FROM security_mutex WHERE key='admin-membership' FOR UPDATE"); await currentAdmin(tx,actor);
    assert((await tx.query('SELECT id FROM users WHERE id=$1',[id])).rows[0],notFound());
    await tx.query('UPDATE users SET credential_version=credential_version+1,updated_by=$1 WHERE id=$2',[actor.id,id]);
    await revokeUser(tx,id);await audit(tx,actor,'REVOKE_SESSIONS','users',id,null,null,'SUCCESS',correlationId);
    return {revoked:true};
  });
}
export async function getSettings(db,actor,admin=false) {
  if (admin) assert(actor.user_type==='ADMIN',denied());
  return (await db.query(`SELECT key,value,locked,version,updated_at FROM system_settings
    ${admin?"WHERE left(key,19)<>'notification_popup_'":"WHERE key IN ('time_zone','notification_poll_seconds','maintenance_banner')"} ORDER BY key`)).rows;
}
export async function updateSetting(db,actor,key,body,correlationId) {
  v.fields(body,['value','expected_version']);v.version(body.expected_version);
  const allowed=['maintenance_banner','reminder_minutes','long_pending_days'];assert(allowed.includes(key),denied());
  if (key==='maintenance_banner') v.text(body.value,200);
  else if (body.value!==null) assert(Number.isInteger(body.value)&&body.value>=1&&body.value<=(key==='reminder_minutes'?1440:365),invalid());
  return db.transaction(async tx => {
    await currentAdmin(tx,actor);
    const before=(await tx.query('SELECT * FROM system_settings WHERE key=$1 FOR UPDATE',[key])).rows[0];
    assert(before&&!before.locked,denied());assert(before.version===body.expected_version,conflict());
    const after=(await tx.query('UPDATE system_settings SET value=$1::jsonb,updated_by=$2 WHERE key=$3 RETURNING *',[JSON.stringify(body.value),actor.id,key])).rows[0];
    await audit(tx,actor,'UPDATE_SETTING','system_settings',key,before,after,'SUCCESS',correlationId);return after;
  });
}
export async function listAudit(db,actor,params) {
  assert(actor.user_type==='ADMIN',denied());
  const term=`%${params.q}%`;
  return {rows:(await db.query(`SELECT a.*,u.display_name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
    WHERE a.action ILIKE $1 OR a.target_type ILIKE $1 ORDER BY a.occurred_at DESC,a.id DESC LIMIT $2 OFFSET $3`,[term,params.limit,params.offset])).rows,
    total:Number((await db.query('SELECT count(*) AS count FROM audit_logs WHERE action ILIKE $1 OR target_type ILIKE $1',[term])).rows[0].count),page:params.page,limit:params.limit};
}
