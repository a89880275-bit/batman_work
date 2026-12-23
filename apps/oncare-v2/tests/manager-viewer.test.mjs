import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {fixture,client} from './helpers.mjs';
import {popupFixture} from './notification-popup-fixture.mjs';
import {createLocalServer} from '../src/server.mjs';
import {clickWorkspaceMenu} from './clinical-navigation.mjs';

async function setup(f){
 const setup=await popupFixture(f);
 const admin=setup.x.admin, account={login_id:'test.manager.viewer',password:randomUUID()+'-Viewer'};
 const made=await admin.request('/admin/users','POST',{...account,display_name:'가상 팀장',user_type:'MANAGER_VIEWER',active:true});
 assert.equal(made.status,201,made.raw);
 const viewer=client(f);
 assert.equal((await viewer.login(account)).status,200);
 return {...setup,admin,account,viewer,viewerId:made.data.id};
}

test('manager viewer role preserves read access, history and operational boundaries',async t=>{
 const f=await fixture();
 try{
  const {admin,a,viewer,viewerId,create}=await setup(f);
  const before=await create('조회 전용 검증');
  await t.test('조회·엑셀·개인 계정은 허용하고 업무 변경과 관리·팝업 API 차단',async()=>{
   for(const path of ['/auth/me','/repairs','/repairs/summary','/repairs/pending-web','/repairs/'+before.id,'/repairs/'+before.id+'/history','/equipment','/equipment/installed','/purchases','/purchases/references','/purchases/reports','/inventory/balances','/inventory/references','/reports/weekly-work']){
    const response=await viewer.request(path,'GET');
    assert.equal(response.status,200,path+' '+response.raw.slice(0,200));
   }
   const report=(await viewer.request('/reports/weekly-work')).data;
   assert.equal(Buffer.from(report.xlsxBase64,'base64').subarray(0,2).toString(),'PK');
   for(const path of ['/admin/users','/notifications','/notifications/preferences','/notifications/poll','/portal/repairs']){
    assert.equal((await viewer.request(path)).status,403,path);
   }
   for(const [verb,path] of [['POST','/repairs'],['POST','/repairs/'+before.id+'/accept'],['POST','/repairs/'+before.id+'/assign'],['POST','/repairs/'+before.id+'/complete'],['PATCH','/repairs/'+before.id],['POST','/equipment'],['POST','/purchases'],['POST','/inventory/issues'],['PATCH','/admin/settings/time_zone']]){
    assert.equal((await viewer.request(path,verb,{})).status,403,path);
   }
  });
  await t.test('담당자와 신규 알림 수신에서 팀장 제외 및 강제 활성화 거절',async()=>{
   const refs=(await a.request('/repairs/references')).data;
   assert.ok(!refs.users.some(user=>user.id===viewerId));
   const locked=(await a.request('/repairs/'+before.id+'/accept','POST',{command_id:randomUUID(),expected_version:before.version,assigned_user_id:viewerId}));
   assert.equal(locked.status,422,locked.raw);
   const listed=(await admin.request('/admin/users?q=test.manager.viewer')).data.rows[0];
   assert.equal(listed.is_assignable,false);assert.equal(listed.receives_new_repair_alerts,false);
   const update={login_id:listed.login_id,display_name:listed.display_name,user_type:listed.user_type,active:true,expected_version:listed.version,is_assignable:true};
   assert.equal((await admin.request('/admin/users/'+listed.id,'PATCH',update)).status,422);
   const recipients=(await f.db.query("SELECT u.user_type FROM notification_recipients n JOIN users u ON u.id=n.user_id JOIN notification_events e ON e.id=n.event_id WHERE e.repair_id=$1",[before.id])).rows;
   assert.ok(recipients.some(r=>r.user_type==='TECHNICIAN'));
   assert.ok(recipients.every(r=>r.user_type!=='MANAGER_VIEWER'));
  });
  await t.test('독립 플래그, 세션 폐기와 과거 담당자 보존',async()=>{
   const staff=(await a.request('/auth/me')).data.user;
   const accepted=await a.request('/repairs/'+before.id+'/accept','POST',{command_id:randomUUID(),expected_version:before.version,assigned_user_id:staff.id});
   assert.equal(accepted.status,200,accepted.raw);
   const row=(await admin.request('/admin/users?q='+staff.login_id)).data.rows[0];
   const edit={login_id:row.login_id,display_name:row.display_name,user_type:'TECHNICIAN',active:true,expected_version:row.version,is_assignable:true,receives_new_repair_alerts:false};
   const saved=await admin.request('/admin/users/'+row.id,'PATCH',edit);
   assert.equal(saved.status,200,saved.raw);
   assert.equal((await a.request('/auth/me')).status,401);
   const noAlert=await create('알림 수신 해제');
   const count=(await f.db.query("SELECT count(*)::int AS count FROM notification_recipients n JOIN notification_events e ON n.event_id=e.id WHERE n.user_id=$1 AND e.repair_id=$2",[staff.id,noAlert.id])).rows[0].count;
   assert.equal(count,0);
   const changed=await admin.request('/admin/users/'+row.id,'PATCH',{...edit,user_type:'MANAGER_VIEWER',expected_version:saved.data.version,is_assignable:false});
   assert.equal(changed.status,200,changed.raw);
   assert.equal((await viewer.request('/repairs/'+before.id)).data.assigned_user_id,staff.id);
   assert.ok((await viewer.request('/repairs/'+before.id+'/history')).data.some(h=>h.new_assigned_user_id===staff.id));
  });
 }finally{await f.close();}
});

(process.env.ONCARE_BROWSER_MODULE?test:test.skip)('viewer signs in through MANAGER and sees only read controls',async()=>{
 const f=await fixture({port:4294});let server,browser;
 try{
  const {account,create}=await setup(f);await create('브라우저 조회');
  server=createLocalServer(f.application);
  await new Promise((ok,no)=>{server.once('error',no);server.listen(4294,'127.0.0.1',ok);});
  const {chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);
  browser=await chromium.launch({headless:true,channel:'msedge'});
  const page=await browser.newPage();page.setDefaultTimeout(12000);
  const requests=[];page.on('request',r=>requests.push(r.url()));
  await page.goto(f.config.origin+'/ichacare911/manager#users');
  await page.locator('[name=login_id]').fill(account.login_id);
  await page.locator('[name=password]').fill(account.password);
  await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.getByRole('heading',{name:'운영 종합현황',exact:true}).waitFor();
  await clickWorkspaceMenu(page,'전체 업무일지');
  await page.getByRole('heading',{name:'전체 업무일지',exact:true}).waitFor();
  await page.locator('.repair-table tbody tr').first().waitFor();
  assert.match(await page.locator('.topbar').innerText(),/팀장·임원/);
  assert.equal(await page.getByRole('button',{name:'전화접수 등록',exact:true}).count(),0);
  await page.locator('.repair-table tbody tr').first().click();
  await page.getByRole('button',{name:'상세보기',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'웹 신청 접수',exact:true}).count(),0);
  for(const [menu,forbidden] of [['장비 목록','장비 등록'],['거래명세서 · 입고','거래명세서 직접 입력'],['재고관리','수동 입고'],['주간 업무보고','신규 등록']]){
   await clickWorkspaceMenu(page,menu);
   assert.equal(await page.getByRole('button',{name:forbidden,exact:true}).count(),0);
  }
  assert.ok(!requests.some(url=>url.includes('/notifications/')));
 }finally{await browser?.close();if(server)await new Promise(ok=>server.close(ok));await f.close();}
});
