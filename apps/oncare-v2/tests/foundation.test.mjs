import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fixture,client } from './helpers.mjs';
import { migrate } from '../src/migrations.mjs';
import { seedTestAccounts } from '../src/bootstrap.mjs';

test('기초 SQL 마이그레이션·코드·환경·감사 무결성',async t=>{
  const f=await fixture();t.after(()=>f.close());
  await t.test('PostgreSQL 엔진에서 모든 공통 테이블 생성',async()=>{
    const names=(await f.db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows.map(r=>r.tablename);
    for(const name of ['users','roles','user_roles','departments','work_types','equipment_types','progress_codes','work_statuses','symptom_templates','resolution_templates','system_settings','audit_logs','auth_sessions'])assert.ok(names.includes(name));
    for(const name of ['repair_requests','repair_history','repair_commands'])assert.ok(names.includes(name));
    for(const name of ['purchase_headers','stock_transactions'])assert.ok(!names.includes(name));
  });
  await t.test('마이그레이션과 초기 코드 재실행으로 중복/덮어쓰기 없음',async()=>{
    const equipmentCountBefore=Number((await f.db.query('SELECT count(*) AS n FROM equipment_types')).rows[0].n);
    assert.deepEqual(await migrate(f.db,'LOCAL'),[]);
    await f.engine.exec(await readFile(new URL('../migrations/002_initial_codes.sql',import.meta.url),'utf8'));
    assert.equal(Number((await f.db.query('SELECT count(*) AS n FROM work_types')).rows[0].n),13); // 기존10개 + 5단계 비중복3개
    assert.equal(Number((await f.db.query('SELECT count(*) AS n FROM equipment_types')).rows[0].n),equipmentCountBefore);
    assert.equal(Number((await f.db.query('SELECT count(*) AS n FROM progress_codes')).rows[0].n),8);
    assert.equal(Number((await f.db.query('SELECT count(*) AS n FROM work_statuses')).rows[0].n),5);
    assert.equal(Number((await f.db.query('SELECT count(*) AS n FROM users')).rows[0].n),6);
    assert.deepEqual(await seedTestAccounts(f.db,'LOCAL'),[]);
  });
  await t.test('운영 seed와 환경 불일치 마이그레이션 거절',async()=>{
    await assert.rejects(seedTestAccounts(f.db,'PRODUCTION'));
    await assert.rejects(migrate(f.db,'PRODUCTION'));
    await assert.rejects(migrate(f.db,'TEST'));
  });
  await t.test('고유코드·FK·물리삭제·기본 상태·감사변조 보호',async()=>{
    await assert.rejects(f.db.query("INSERT INTO work_types(code,name) VALUES('01','중복')"),e=>e.code==='23505');
    await assert.rejects(f.db.query('DELETE FROM users'));
    await assert.rejects(f.db.query("UPDATE work_statuses SET name='변조'"));
    await assert.rejects(f.db.query("UPDATE audit_logs SET action='변조'"));
    await assert.rejects(f.db.query("INSERT INTO symptom_templates(code,name,body,equipment_type_id) VALUES('BAD','시험','시험','00000000-0000-4000-8000-000000000000')"),e=>e.code==='23503');
  });
});

test('실제 인증·역할·세션과 DB 저장',async t=>{
  const f=await fixture();t.after(()=>f.close());
  const admin=client(f),tech=client(f),ward=client(f),other=client(f);
  await t.test('관리자·담당자·부서 로그인과 최초 암호 변경 강제',async()=>{
    assert.equal((await admin.login(f.credentials[0],false)).status,200);
    assert.equal((await admin.request('/admin/users')).error.code,'PASSWORD_CHANGE_REQUIRED');
    assert.equal((await admin.login(f.credentials[0])).status,200);
    assert.equal((await tech.login(f.credentials[1])).status,200);
    assert.equal((await ward.login(f.credentials[3])).status,200);
    assert.equal((await other.login(f.credentials[4])).status,200);
  });
  await t.test('비인증·담당자·타부서 접근을 API에서 차단',async()=>{
    assert.equal((await client(f).request('/admin/users')).status,401);
    assert.equal((await tech.request('/admin/users')).status,403);
    const result=await ward.request('/reference/departments');assert.equal(result.status,200);assert.equal(result.data.rows.length,1);assert.equal(result.data.rows[0].code,'TEST_WARD');
    assert.equal((await ward.request('/admin/departments')).status,403);
  });
  await t.test('세션 쿠키·CSRF·출처 보호와 비밀 비노출',async()=>{
    const me=await admin.request('/auth/me');assert.equal(me.status,200);assert.ok(!me.raw.includes('password_hash'));assert.ok(!me.raw.includes('session_hash'));assert.ok(!me.raw.includes('credential_version'));
    const csrf=await admin.request('/auth/csrf');const cookie=csrf.response.headers.getSetCookie()[0];assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);
    assert.equal((await admin.request('/auth/logout','POST',{}, {origin:'https://attacker.invalid'})).status,403);
    const bare=await f.application.handle(new Request(f.config.origin+'/api/v1/auth/logout',{method:'POST',headers:{origin:f.config.origin,'content-type':'application/json'},body:'{}'}));assert.equal(bare.status,403);
  });
  let department;
  await t.test('부서 등록·수정·중복·optimistic 충돌·여러 브라우저 DB 공유',async()=>{
    let result=await admin.request('/admin/departments','POST',{code:'TEST_NEW',name:'가상 추가 부서',category:'OTHER',sort_order:40,active:true,notes:''});assert.equal(result.status,201);department=result.data;
    const second=client(f);assert.equal((await second.login(f.credentials[0])).status,200);
    assert.ok((await second.request('/admin/departments')).data.rows.some(r=>r.id===department.id));
    result=await admin.request('/admin/departments/'+department.id,'PATCH',{code:department.code,name:'가상 부서 수정',category:'OTHER',sort_order:15,active:true,notes:'시험',expected_version:department.version});assert.equal(result.status,200);
    const stale=await admin.request('/admin/departments/'+department.id,'PATCH',{code:department.code,name:'덮어쓰기',category:'OTHER',sort_order:15,active:true,notes:'',expected_version:department.version});assert.equal(stale.status,409);department=result.data;
    assert.equal((await admin.request('/admin/departments','POST',{code:department.code,name:'중복',category:'OTHER',sort_order:0,active:true,notes:''})).status,409);
  });
  await t.test('업무·장비·세부상태·증상·처리 문구 CRUD와 사용중지',async()=>{
    for(const kind of ['work-types','equipment-types','progress-codes','symptom-templates','resolution-templates']){
      const body={code:'TEST_ADDED',name:'가상 테스트 항목',sort_order:900,active:true,notes:''};
      if(kind==='equipment-types')body.icon_id='pc';if(kind.endsWith('templates')){body.body='가상 문구';body.equipment_type_id=null;}
      const created=await admin.request('/admin/'+kind,'POST',body);assert.equal(created.status,201,kind);
      const edited=await admin.request('/admin/'+kind+'/'+created.data.id,'PATCH',{...body,name:'가상 수정 항목',active:false,expected_version:created.data.version});assert.equal(edited.status,200,kind);
      assert.ok(!(await tech.request('/reference/'+kind)).data.rows.some(r=>r.id===created.data.id));
    }
    assert.equal((await admin.request('/reference/work-statuses')).data.length,5);
  });
  let user;
  await t.test('사용중지 장비에 연결된 기존 문구를 안전하게 사용중지',async()=>{
    const e=(await admin.request('/admin/equipment-types','POST',{code:'TEST_LINKED',name:'연결 시험',icon_id:'device',sort_order:1,active:true,notes:''})).data;
    const t=(await admin.request('/admin/symptom-templates','POST',{code:'TEST_LINKED',name:'연결 문구',body:'시험',equipment_type_id:e.id,sort_order:1,active:true,notes:''})).data;
    assert.equal((await admin.request('/admin/equipment-types/'+e.id,'PATCH',{code:e.code,name:e.name,icon_id:e.icon_id,sort_order:e.sort_order,active:false,notes:e.notes,expected_version:e.version})).status,200);
    assert.equal((await admin.request('/admin/symptom-templates/'+t.id,'PATCH',{code:t.code,name:t.name,body:t.body,equipment_type_id:t.equipment_type_id,sort_order:t.sort_order,active:false,notes:t.notes,expected_version:t.version})).status,200);
  });
  const temporaryPassword=randomBytes(24).toString('base64url'),resetPassword=randomBytes(24).toString('base64url');
  await t.test('사용자 등록·수정·비밀번호 초기화·기존 세션 회수',async()=>{
    const result=await admin.request('/admin/users','POST',{login_id:'test.extra',display_name:'가상 사용자',user_type:'TECHNICIAN',department_id:null,active:true,password:temporaryPassword});assert.equal(result.status,201);user=result.data;
    const extra=client(f),account={login_id:'test.extra',password:temporaryPassword};assert.equal((await extra.login(account)).status,200);
    user=(await admin.request('/admin/users?q=test.extra')).data.rows[0];
    let update=await admin.request('/admin/users/'+user.id,'PATCH',{login_id:user.login_id,display_name:'가상 수정 사용자',user_type:'DEPARTMENT',department_id:department.id,active:true,expected_version:user.version});assert.equal(update.status,200);assert.equal((await extra.request('/auth/me')).status,401);
    const d=(await admin.request('/admin/departments/'+department.id+'/external-login')).data.department;assert.equal((await admin.request('/admin/departments/'+department.id+'/external-login','PATCH',{expected_version:d.version,allowed:true,user_id:user.id})).status,200);
    user=update.data;const reset=await admin.request(`/admin/users/${user.id}/reset-password`,'POST',{password:resetPassword,expected_version:user.version});assert.equal(reset.status,200);
    assert.equal((await extra.login(account,false)).status,401);account.password=resetPassword;assert.equal((await extra.login(account,false)).data.user.must_change_password,true);
  });
  await t.test('계정·부서 중지 후 세션 차단, 재개해도 이전세션 복원 없음',async()=>{
    const target=(await admin.request('/admin/users?q=test.tech1')).data.rows[0];
    assert.equal((await admin.request('/admin/users/'+target.id,'PATCH',{login_id:target.login_id,display_name:target.display_name,user_type:target.user_type,department_id:target.department_id,active:false,expected_version:target.version})).status,200);
    assert.equal((await tech.request('/health')).status,401);
    const stopped=(await admin.request('/admin/users?q=test.tech1')).data.rows[0];
    const renewed=await admin.request('/admin/users/'+stopped.id,'PATCH',{login_id:stopped.login_id,display_name:stopped.display_name,user_type:stopped.user_type,department_id:stopped.department_id,active:true,expected_version:stopped.version});assert.equal(renewed.status,200);
    const relogin=client(f);assert.equal((await relogin.login(f.credentials[1])).status,200);assert.equal((await tech.request('/auth/me')).status,401);
    const row=(await admin.request('/admin/departments?q=TEST_WARD')).data.rows[0];
    assert.equal((await admin.request('/admin/departments/'+row.id,'PATCH',{code:row.code,name:row.name,category:row.category,sort_order:row.sort_order,active:false,notes:row.notes,expected_version:row.version})).status,200);
    assert.equal((await ward.request('/auth/me')).status,401);
  });
  await t.test('마지막 관리자 중지·권한상실 방지',async()=>{
    const row=(await admin.request('/admin/users?q=test.admin')).data.rows[0];
    const result=await admin.request('/admin/users/'+row.id,'PATCH',{login_id:row.login_id,display_name:row.display_name,user_type:'TECHNICIAN',department_id:null,active:true,expected_version:row.version});assert.equal(result.error.code,'LAST_ADMIN');
  });
  await t.test('설정 변경·고정 상태 수정 차단·감사의 민감값 제외',async()=>{
    const settings=await admin.request('/admin/settings'),row=settings.data.find(r=>r.key==='reminder_minutes');
    assert.equal((await admin.request('/admin/settings/reminder_minutes','PATCH',{value:10,expected_version:row.version})).status,200);
    assert.equal((await admin.request('/admin/settings/time_zone','PATCH',{value:'UTC',expected_version:1})).status,403);
    const logs=await admin.request('/admin/audit-logs');assert.equal(logs.status,200);
    const raw=JSON.stringify((await f.db.query('SELECT * FROM audit_logs')).rows);
    for(const secret of ['password_hash',temporaryPassword,resetPassword,f.config.secret])assert.ok(!raw.includes(secret));
  });
  await t.test('로그인 실패 제한·로그아웃 후 차단·DB 실패정보 마스킹',async()=>{
    const guest=client(f);await guest.request('/auth/csrf');
    for(let i=0;i<f.config.maxFailures;i++)assert.equal((await guest.request('/auth/login','POST',{login_id:'test.missing',password:'wrong'})).status,401);
    assert.equal((await guest.request('/auth/login','POST',{login_id:'test.missing',password:'wrong'})).status,429);
    assert.equal((await other.request('/auth/logout','POST',{})).status,200);assert.equal((await other.request('/auth/me')).status,401);
    const {createApplication}=await import('../src/application.mjs');
    const broken=createApplication({config:f.config,db:{query:async()=>{throw new Error('postgresql://secret:secret@private/db');}}});
    const response=await broken.handle(new Request(f.config.origin+'/api/v1/auth/me'));assert.equal(response.status,503);assert.ok(!(await response.text()).includes('private'));
  });
});
