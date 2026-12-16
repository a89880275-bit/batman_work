import {hashPassword} from './security.mjs';
import {login} from './auth.mjs';
import {assert,denied,invalid} from './errors.mjs';
import {currentAdmin,audit,notFound,conflict,saveUser} from './store.mjs';
import * as v from './validation.mjs';
// The public projection deliberately excludes account IDs, login IDs and PC/location data.
const eligible=`d.active AND d.external_view_allowed AND u.active AND NOT u.emr_only
 AND u.user_type='DEPARTMENT' AND u.department_id=d.id
 AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role_code='DEPARTMENT')
 AND EXISTS(SELECT 1 FROM emr_departments e WHERE e.department_id=d.id AND e.active)`;
export async function options(db,config,url){
 const q=v.text(url.searchParams.get('q')||'',80),directory=config.externalDeptDirectoryEnabled===true;
 if(!q)return {directory_enabled:directory,departments:[]};
 const rows=(await db.query(`SELECT d.id,d.code,d.name FROM departments d JOIN users u ON u.id=d.external_login_user_id
 WHERE ${eligible} AND ${directory?'(d.name ILIKE $1 OR d.code ILIKE $1)':'upper(d.code)=upper($1)'} ORDER BY d.name,d.code LIMIT 20`,[directory?'%'+q.replace(/[\\%_]/g,'\\$&')+'%':q])).rows;
 return {directory_enabled:directory,departments:rows};
}
export async function departmentLogin(db,config,body,correlationId,surface){
 v.fields(body,['department_id','password']);v.uuid(body.department_id);
 const row=(await db.query(`SELECT u.login_id FROM departments d JOIN users u ON u.id=d.external_login_user_id WHERE d.id=$1 AND ${eligible}`,[body.department_id])).rows[0];
 // Unknown/ineligible selections still use the shared password-cost and failure-throttle path.
 return login(db,config,{login_id:row?.login_id||'unavailable.'+body.department_id,password:body.password},correlationId,surface||'help');
}
export async function adminView(db,actor,id){
 v.uuid(id);return db.transaction(async tx=>{await currentAdmin(tx,actor);
 const department=(await tx.query('SELECT id,code,name,active,version,external_view_allowed,external_login_user_id FROM departments WHERE id=$1',[id])).rows[0];assert(department,notFound());
 const accounts=(await tx.query(`SELECT id,login_id,display_name,active,last_login_at,must_change_password,version FROM users WHERE department_id=$1 AND user_type='DEPARTMENT' AND NOT emr_only ORDER BY login_id`,[id])).rows;
 return {department,accounts};});
}
export async function configure(db,actor,id,body,correlationId){
 v.uuid(id);v.fields(body,['expected_version','allowed','user_id']);v.version(body.expected_version);v.bool(body.allowed);if(body.user_id)v.uuid(body.user_id);
 return db.transaction(async tx=>{
 await tx.query("SELECT key FROM security_mutex WHERE key='admin-membership' FOR UPDATE");await currentAdmin(tx,actor);
 const before=(await tx.query('SELECT * FROM departments WHERE id=$1 FOR UPDATE',[id])).rows[0];assert(before,notFound());assert(before.version===body.expected_version,conflict());
 const userId=body.user_id||null;
 if(userId){const user=(await tx.query("SELECT * FROM users WHERE id=$1 FOR SHARE",[userId])).rows[0];assert(user&&user.user_type==='DEPARTMENT'&&user.department_id===id&&!user.emr_only,invalid('해당 부서의 기존 조회용 계정을 선택해 주세요.'));if(body.allowed)assert(user.active&&before.active,invalid('사용 중인 부서와 계정만 외부 조회를 허용할 수 있습니다.'));}
 assert(!body.allowed||userId,invalid('조회용 계정을 먼저 발급하거나 선택해 주세요.'));
 const after=(await tx.query('UPDATE departments SET external_view_allowed=$1,external_login_user_id=$2,updated_by=$3 WHERE id=$4 RETURNING *',[body.allowed,userId,actor.id,id])).rows[0];
 if(!body.allowed||before.external_login_user_id!==userId)await tx.query(`UPDATE auth_sessions s SET revoked_at=now() FROM users u WHERE s.user_id=u.id AND u.department_id=$1 AND u.user_type='DEPARTMENT' AND s.auth_method<>'EMR_VERIFIED' AND s.revoked_at IS NULL`,[id]);
 await audit(tx,actor,'CONFIGURE_EXTERNAL_DEPARTMENT_LOGIN','departments',id,before,after,'SUCCESS',correlationId);
 return {department:{id:after.id,code:after.code,name:after.name,active:after.active,version:after.version,external_view_allowed:after.external_view_allowed,external_login_user_id:after.external_login_user_id}};
 });
}

export async function issueAccount(db,actor,id,body,correlationId){
 v.uuid(id);v.fields(body,['login_id','password']);const hash=await hashPassword(v.password(body.password));v.loginId(body.login_id);
 return db.transaction(async tx=>{await tx.query("SELECT key FROM security_mutex WHERE key='admin-membership' FOR UPDATE");await currentAdmin(tx,actor);
 const d=(await tx.query('SELECT * FROM departments WHERE id=$1 FOR UPDATE',[id])).rows[0];assert(d?.active,invalid('사용 중인 부서를 선택하세요.'));
 assert(!(await tx.query("SELECT id FROM users WHERE department_id=$1 AND user_type='DEPARTMENT' AND NOT emr_only",[id])).rows.length,conflict());
 return saveUser({transaction:fn=>fn(tx)},actor,null,{login_id:body.login_id,display_name:d.name+' 조회 계정',user_type:'DEPARTMENT',department_id:id,active:true,password:body.password},hash,correlationId);
 });
}
