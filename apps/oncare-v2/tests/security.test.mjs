import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fixture,client } from './helpers.mjs';
import { loadConfig } from '../src/config.mjs';
import { createApplication } from '../src/application.mjs';
import { createDatabase } from '../src/database.mjs';
import { createHandler,config as netlifyConfig } from '../netlify/functions/api.mjs';
import { newCsrf,checkCsrf,cookie } from '../src/security.mjs';
import { bootstrapAdmin } from '../src/bootstrap.mjs';

test('HTTPS·환경설정·CSRF 만료·Netlify 경로·설정누락은 fail closed',async()=>{
  const secret=randomBytes(48).toString('base64url');
  assert.throws(()=>loadConfig({APP_ENV:'TEST',APP_BASE_URL:'http://127.0.0.1:4273',SESSION_SECRET:secret}));
  assert.throws(()=>loadConfig({APP_ENV:'LOCAL',APP_BASE_URL:'https://test.invalid/path',SESSION_SECRET:secret}));
  assert.throws(()=>loadConfig({APP_ENV:'LOCAL',SESSION_SECRET:'short'}));
  const config=loadConfig({APP_ENV:'TEST',APP_BASE_URL:'https://test.invalid',SESSION_SECRET:secret});
  assert.match(cookie(config.cookieName,'dummy',config,60),/__Host-.*;.*HttpOnly;.*SameSite=Strict;.*Secure/);
  const csrf=newCsrf(config,0);assert.throws(()=>checkCsrf(new Request(config.origin,{method:'POST',headers:{origin:config.origin,'x-csrf-token':csrf}}),config,{[config.csrfCookieName]:csrf}));
  assert.equal(netlifyConfig.path,'/api/v1/*');
  const missing=createApplication({config:loadConfig({APP_ENV:'LOCAL'})});
  assert.equal((await missing.handle(new Request('http://127.0.0.1:4273/api/v1/auth/csrf'))).status,503);
  const handler=createHandler(()=>{throw new Error('private-secret');});const result=await handler(new Request('https://test.invalid/api/v1/auth/me'));
  assert.equal(result.status,503);assert.ok(!(await result.text()).includes('private-secret'));
});

test('실제 pg 드라이버 연결 실패는 비밀 없이 503',async()=>{
  const config=loadConfig({APP_ENV:'LOCAL',APP_BASE_URL:'http://127.0.0.1:4273',SESSION_SECRET:randomBytes(48).toString('base64url'),DATABASE_URL:'postgres://unused:unused@127.0.0.1:9/unused'});
  const db=createDatabase(config),app=createApplication({config,db});
  try{const result=await app.handle(new Request(config.origin+'/api/v1/auth/me'));assert.equal(result.status,503);const raw=await result.text();assert.ok(!raw.includes('postgres://'));assert.ok(!raw.includes('127.0.0.1:9'));}
  finally{await db.close();}
});

test('만료·강제종료·자기 비밀번호변경은 기존 세션을 무효화',async t=>{
  const f=await fixture();t.after(()=>f.close());const admin=client(f),a=client(f),b=client(f);
  await admin.login(f.credentials[0]);await a.login(f.credentials[1]);await b.login(f.credentials[1]);
  await t.test('한 브라우저 비밀번호 변경 후 다른 세션 차단',async()=>{
    const changed=await a.request('/auth/change-password','POST',{current_password:f.credentials[1].password,new_password:randomBytes(22).toString('base64url')});assert.equal(changed.status,200);
    assert.equal((await b.request('/auth/me')).status,401);
  });
  await t.test('명시적 강제 종료 후 현재 세션 차단',async()=>{
    const target=(await admin.request('/admin/users?q=test.tech1')).data.rows[0];
    assert.equal((await admin.request(`/admin/users/${target.id}/revoke-sessions`,'POST',{})).status,200);assert.equal((await a.request('/auth/me')).status,401);
  });
  await t.test('유휴 만료와 절대 만료를 서버 DB시각으로 확인',async()=>{
    const one=client(f);await one.login(f.credentials[2]);
    await f.db.query("UPDATE auth_sessions SET last_seen_at=now()-interval '2 days' WHERE user_id=(SELECT id FROM users WHERE login_id='test.tech2')");
    assert.equal((await one.request('/auth/me')).status,401);
    const two=client(f);await two.login(f.credentials[2]);
    await f.db.query("UPDATE auth_sessions SET created_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE user_id=(SELECT id FROM users WHERE login_id='test.tech2')");
    assert.equal((await two.request('/auth/me')).status,401);
  });
});

test('관리자 경합·쓰기 실패의 감사 원자성·계정 최초 생성 보호',async t=>{
  const f=await fixture();t.after(()=>f.close());const a=client(f),b=client(f);await a.login(f.credentials[0]);
  await assert.rejects(bootstrapAdmin(f.db,{login_id:'another.admin',display_name:'가상 관리자',password:randomBytes(24).toString('base64url')}));
  const password=randomBytes(24).toString('base64url');
  const created=await a.request('/admin/users','POST',{login_id:'test.admin2',display_name:'가상 관리자2',user_type:'ADMIN',department_id:null,active:true,password});assert.equal(created.status,201);
  await b.login({login_id:'test.admin2',password});
  const first=(await a.request('/admin/users?q=test.admin')).data.rows.find(r=>r.login_id==='test.admin');
  const second=(await a.request('/admin/users?q=test.admin2')).data.rows[0];
  const edit=row=>({login_id:row.login_id,display_name:row.display_name,user_type:'TECHNICIAN',department_id:null,active:true,expected_version:row.version});
  const results=await Promise.all([a.request('/admin/users/'+first.id,'PATCH',edit(first)),b.request('/admin/users/'+second.id,'PATCH',edit(second))]);
  assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.filter(r=>r.status===409).length,1);
  assert.equal(Number((await f.db.query("SELECT count(*) AS n FROM users WHERE active AND user_type='ADMIN'")).rows[0].n),1);
  const remaining=results[0].status===200?b:a;
  const count=Number((await f.db.query('SELECT count(*) AS n FROM audit_logs')).rows[0].n);
  const duplicate=await remaining.request('/admin/work-types','POST',{code:'01',name:'중복',sort_order:1,active:true,notes:''});assert.equal(duplicate.status,409);
  assert.equal(Number((await f.db.query('SELECT count(*) AS n FROM audit_logs')).rows[0].n),count+1);
  const failure=(await f.db.query("SELECT * FROM audit_logs WHERE action='ADMIN_MUTATION_FAILURE' ORDER BY id DESC LIMIT 1")).rows[0];assert.equal(failure.result,'FAILURE');assert.equal(failure.before_value,null);assert.equal(failure.after_value,null);
  const response=await remaining.request('/admin/departments?q='+encodeURIComponent("' OR 1=1 --"));assert.equal(response.status,200);assert.equal(response.data.total,0);
});
