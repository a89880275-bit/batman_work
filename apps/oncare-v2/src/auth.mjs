import { token, digest, hashPassword, verifyPassword } from './security.mjs';
import { AppError, assert, denied, invalid } from './errors.mjs';
import { audit, revokeUser, snapshot } from './store.mjs';
import * as v from './validation.mjs';
const invalidLogin = () => new AppError(401,'LOGIN_FAILED','아이디 또는 비밀번호를 확인해 주세요.');
let dummyHash;
async function dummy() { return dummyHash ||= hashPassword(token()); }
export async function createSession(tx,user,config) {
  const raw=token(), hash=digest(`session:${raw}`,config.secret);
  await tx.query(`INSERT INTO auth_sessions(token_hash,user_id,credential_version,expires_at)
    VALUES($1,$2,$3,now()+($4::integer * interval '1 second'))`,[hash,user.id,user.credential_version,config.absoluteSeconds]);
  await tx.query("UPDATE auth_sessions SET auth_method=$2 WHERE token_hash=$1",[hash,user.user_type==='DEPARTMENT'?'DEPT_LOGIN':user.user_type==='ADMIN'?'ADMIN':'STAFF']);
  return raw;
}
export async function login(db,config,body,correlationId,surface) {
  v.fields(body,['login_id','password']);
  const name=v.text(body.login_id,64,{required:true}).toLowerCase();
  assert(typeof body.password==='string'&&body.password.length>0&&body.password.length<=128,invalid());
  const key=digest(`login:${name}`,config.secret);
  // 계정별 실패제한을 DB 행 잠금으로 직렬화해 서버 인스턴스가 달라도 횟수를 공유합니다.
  return db.transaction(async tx => {
    await tx.query('INSERT INTO login_throttles(key_hash) VALUES($1) ON CONFLICT DO NOTHING',[key]);
    const throttle=(await tx.query('SELECT *,locked_until>now() AS locked FROM login_throttles WHERE key_hash=$1 FOR UPDATE',[key])).rows[0];
    if (throttle.locked) {
      await audit(tx,null,'LOGIN_THROTTLED','login',key,null,null,'FAILURE',correlationId);
      return {error:new AppError(429,'LOGIN_LIMITED','로그인 시도가 제한되었습니다. 잠시 후 다시 시도해 주세요.')};
    }
    const user=(await tx.query(`SELECT u.*,d.active AS department_active,d.external_view_allowed,d.external_login_user_id FROM users u LEFT JOIN departments d ON d.id=u.department_id
      WHERE u.login_id=$1 FOR UPDATE OF u`,[name])).rows[0];
    const matches=await verifyPassword(body.password,user?.password_hash || await dummy());
    if ((surface==='help'&&user?.user_type!=='DEPARTMENT')||(surface==='manager'&&user?.user_type==='DEPARTMENT')||!matches || user?.emr_only || !user?.active || (user.user_type==='DEPARTMENT'&&(!user.department_active||!user.external_view_allowed||user.external_login_user_id!==user.id))) {
      const failures=(throttle.locked_until ? 0 : throttle.failures)+1;
      await tx.query(`UPDATE login_throttles SET failures=$1::integer,locked_until=CASE WHEN $1::integer >= $2::integer THEN now()+($3::integer * interval '1 second') ELSE NULL END,updated_at=now()
        WHERE key_hash=$4`,[failures,config.maxFailures,config.lockSeconds,key]);
      await audit(tx,null,'LOGIN_FAILURE','login',key,null,null,'FAILURE',correlationId);
      return {error:invalidLogin()};
    }
    await tx.query('UPDATE login_throttles SET failures=0,locked_until=NULL,updated_at=now() WHERE key_hash=$1',[key]);
    await tx.query('UPDATE users SET last_login_at=now() WHERE id=$1',[user.id]);
    const session=await createSession(tx,user,config);
    await audit(tx,user,'LOGIN_SUCCESS','users',user.id,null,null,'SUCCESS',correlationId);
    return {session,user:snapshot(user)};
  });
}
export async function authenticate(db,config,raw,{touch=true}={}) {
  if (!raw || raw.length>128) throw new AppError(401,'AUTH_REQUIRED','로그인이 필요합니다.');
  const sessionHash=digest(`session:${raw}`,config.secret);
  const row=(await db.query(`SELECT u.id,u.login_id,u.display_name,u.user_type,u.department_id,u.must_change_password,u.active,
      u.credential_version,u.version,s.auth_method,s.emr_context,s.emr_valid_until,d.name AS department_name,s.token_hash AS session_hash
    FROM auth_sessions s JOIN users u ON u.id=s.user_id
    JOIN user_roles r ON r.user_id=u.id AND r.role_code=u.user_type
    LEFT JOIN departments d ON d.id=u.department_id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()
      AND s.last_seen_at>now()-($2::integer * interval '1 second')
      AND (s.auth_method<>'EMR_VERIFIED' OR s.emr_valid_until>now())
      AND u.active=true AND s.credential_version=u.credential_version
      AND (u.user_type<>'DEPARTMENT' OR (d.active=true AND (s.auth_method='EMR_VERIFIED' OR (d.external_view_allowed=true AND d.external_login_user_id=u.id))))`,[sessionHash,config.idleSeconds])).rows[0];
  assert(row,new AppError(401,'SESSION_EXPIRED','로그인이 만료되었습니다. 다시 로그인해 주세요.'));
  // 알림 자동조회·표시claim은 사용자 활동으로 계산하지 않아 유휴 세션을 무한 연장하지 않습니다.
  if(touch){const updated=await db.query('UPDATE auth_sessions SET last_seen_at=now() WHERE token_hash=$1 AND revoked_at IS NULL RETURNING token_hash',[sessionHash]);
  assert(updated.rows.length,new AppError(401,'SESSION_EXPIRED','다시 로그인해 주세요.'));}
  return row;
}
export async function logout(db,actor,correlationId) {
  return db.transaction(async tx=>{
    await tx.query('UPDATE auth_sessions SET revoked_at=now() WHERE token_hash=$1',[actor.session_hash]);
    await audit(tx,actor,'LOGOUT','users',actor.id,null,null,'SUCCESS',correlationId);return {logged_out:true};
  });
}
export async function changePassword(db,config,actor,body,correlationId) {
  v.fields(body,['current_password','new_password']);
  assert(typeof body.current_password==='string'&&body.current_password.length<=128,invalid());
  v.password(body.new_password);
  assert(body.current_password!==body.new_password,invalid('새 비밀번호는 현재 비밀번호와 달라야 합니다.'));
  const hash=await hashPassword(body.new_password);
  return db.transaction(async tx=>{
    const user=(await tx.query('SELECT * FROM users WHERE id=$1 FOR UPDATE',[actor.id])).rows[0];
    assert(user?.active&&user.credential_version===actor.credential_version,denied());
    const session=(await tx.query('SELECT token_hash FROM auth_sessions WHERE token_hash=$1 AND revoked_at IS NULL',[actor.session_hash])).rows[0];
    assert(session,denied());
    assert(await verifyPassword(body.current_password,user.password_hash),invalid('현재 비밀번호를 확인해 주세요.'));
    const updated=(await tx.query(`UPDATE users SET password_hash=$1,must_change_password=false,credential_version=credential_version+1,
      updated_by=$2 WHERE id=$2 RETURNING *`,[hash,actor.id])).rows[0];
    // 암호 변경은 다른 브라우저 세션을 회수하고 현재 요청에만 새 세션을 발급합니다.
    await revokeUser(tx,actor.id);
    const raw=await createSession(tx,updated,config);
    await audit(tx,actor,'CHANGE_PASSWORD','users',actor.id,null,{id:actor.id,must_change_password:false},'SUCCESS',correlationId);
    return {session:raw,user:snapshot(updated)};
  });
}
