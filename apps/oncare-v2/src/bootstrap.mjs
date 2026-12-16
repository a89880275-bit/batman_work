import { token,hashPassword } from './security.mjs';
import { assert,invalid } from './errors.mjs';
import { audit } from './store.mjs';
import * as v from './validation.mjs';
export async function bootstrapAdmin(db,{login_id,display_name,password}) {
  const login=v.loginId(login_id), name=v.text(display_name,100,{required:true}),hash=await hashPassword(v.password(password));
  return db.transaction(async tx=>{
    await tx.query("SELECT key FROM security_mutex WHERE key='admin-membership' FOR UPDATE");
    assert(Number((await tx.query('SELECT count(*) AS count FROM users')).rows[0].count)===0,invalid('사용자가 이미 있습니다. 최초 관리자 생성은 빈 계정 DB에서만 가능합니다.'));
    const user=(await tx.query(`INSERT INTO users(login_id,display_name,user_type,password_hash) VALUES($1,$2,'ADMIN',$3) RETURNING id,login_id`,[login,name,hash])).rows[0];
    await tx.query("INSERT INTO user_roles(user_id,role_code) VALUES($1,'ADMIN')",[user.id]);
    await audit(tx,{id:user.id},'BOOTSTRAP_ADMIN','users',user.id,null,{id:user.id,login_id:user.login_id,must_change_password:true});
    return user;
  });
}
export async function seedTestAccounts(db,appEnv,onCredentials=async()=>{}) {
  assert(['LOCAL','TEST'].includes(appEnv),invalid('운영에서는 테스트 데이터를 생성할 수 없습니다.'));
  const specs=[
    {login_id:'test.admin',display_name:'테스트 관리자',role:'ADMIN'},
    {login_id:'test.tech1',display_name:'테스트 담당자 1',role:'TECHNICIAN'},
    {login_id:'test.tech2',display_name:'테스트 담당자 2',role:'TECHNICIAN'},
    {login_id:'test.ward',display_name:'테스트 병동 계정',role:'DEPARTMENT',dept:'TEST_WARD'},
    {login_id:'test.clinic',display_name:'테스트 외래 계정',role:'DEPARTMENT',dept:'TEST_CLINIC'},
    {login_id:'test.office',display_name:'테스트 행정부서 계정',role:'DEPARTMENT',dept:'TEST_OFFICE'}
  ];
  const credentials=await Promise.all(specs.map(async spec=>{const password=token();return {...spec,password,hash:await hashPassword(password)};}));
  return db.transaction(async tx=>{
    await tx.query("SELECT key FROM security_mutex WHERE key='admin-membership' FOR UPDATE");
    const environment=(await tx.query('SELECT name FROM app_environment WHERE singleton=true')).rows[0];
    assert(environment?.name===appEnv,invalid('DB 환경이 일치하지 않습니다.'));
    const existing=(await tx.query('SELECT login_id FROM users')).rows;
    if (existing.length) {
      assert(existing.length===specs.length&&existing.every(r=>specs.some(s=>s.login_id===r.login_id)),invalid('빈 테스트 DB에서만 초기 계정을 생성합니다.'));
      return [];
    }
    await tx.query(`INSERT INTO departments(code,name,category,sort_order) VALUES
      ('TEST_WARD','테스트 병동','WARD',10),('TEST_CLINIC','테스트 외래','OUTPATIENT',20),('TEST_OFFICE','테스트 행정부서','ADMINISTRATION',30) ON CONFLICT DO NOTHING`);
    let adminId;
    for(const account of credentials) {
      const dept=account.dept?(await tx.query('SELECT id FROM departments WHERE code=$1',[account.dept])).rows[0].id:null;
      const user=(await tx.query(`INSERT INTO users(login_id,display_name,user_type,department_id,password_hash,created_by,updated_by)
        VALUES($1,$2,$3,$4,$5,$6,$6) RETURNING id`,[account.login_id,account.display_name,account.role,dept,account.hash,adminId||null])).rows[0];
      if(account.role==='ADMIN')adminId=user.id;
      // Explicit synthetic pilot setup only; real/new EMR departments remain opt-out.
      if(dept)await tx.query('UPDATE departments SET external_view_allowed=true,external_login_user_id=$1 WHERE id=$2',[user.id,dept]);
      await tx.query('INSERT INTO user_roles(user_id,role_code) VALUES($1,$2)',[user.id,account.role]);
      await audit(tx,{id:adminId},'SEED_TEST_USER','users',user.id,null,{id:user.id,login_id:account.login_id,user_type:account.role});
    }
    const output=credentials.map(({login_id,password,role})=>({login_id,password,user_type:role}));
    await onCredentials(output);return output;
  });
}
