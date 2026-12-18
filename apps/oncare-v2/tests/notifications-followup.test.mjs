import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {fixture,client} from './helpers.mjs';
import {popupFixture} from './notification-popup-fixture.mjs';
import {clickUserAction,clickWorkspaceMenu,notificationAction} from './clinical-navigation.mjs';
import {createLocalServer} from '../src/server.mjs';

const pollParams={cursor:'0',bootstrap:'true',from_session:'true',coordination:'locks',latest:'true'};

test('session boundary, independent staff and recoverable presentation reservation',async t=>{
 const f=await fixture();
 try{
  const {a,x,account,create}=await popupFixture(f);
  const old=await create('로그인 이전');
  const staff=client(f);await staff.login(account);
  const opening=await create('최초 조회 이전');
  const browser=randomUUID();
  const poll=async c=>(await c.request('/notifications/poll?'+new URLSearchParams({...pollParams,browser_id:browser,tab_id:randomUUID()}))).data;
  let data;
  await t.test('최초 조회가 로그인 이후의 신청만 팝업에 반환',async()=>{
   data=await poll(staff);
   assert.equal(data.settings.poll_seconds,10);
   assert.deepEqual(data.events.map(e=>e.repair_id),[opening.id]);
   assert.equal(data.unread_new_request_count,2);
   assert.equal(data.pending_web_count,2);
   assert.equal(data.events[0].requester_name,'가상 팝업 검증');
   assert.ok((await staff.request('/notifications')).data.rows.some(e=>e.repair_id===old.id));
  });
  await t.test('표시 예약 응답 유실 후 동일 시도만 재허용',async()=>{
   const item=data.events[0],attempt=randomUUID(),path='/notifications/'+item.recipient_id+'/claim';
   const claim=async id=>(await staff.request(path,'POST',{browser_id:browser,attempt_id:id})).data.claimed;
   assert.equal(await claim(attempt),true);
   assert.equal(await claim(attempt),true);
   assert.equal(await claim(randomUUID()),false);
  });
  await t.test('여러 수리팀 계정은 독립적으로 표시 예약',async()=>{
   const result=await poll(x.admin),item=result.events.find(e=>e.repair_id===opening.id);
   assert.ok(item);
   assert.equal((await x.admin.request('/notifications/'+item.recipient_id+'/claim','POST',{browser_id:browser,attempt_id:randomUUID()})).data.claimed,true);
  });
  await t.test('다른 담당자가 접수하면 신규 팝업에서 제외하고 목록과 미확인 유지',async()=>{
   const job=(await a.request('/repairs/'+opening.id)).data,who=(await x.admin.request('/auth/me')).data.user;
   assert.equal((await x.admin.request('/repairs/'+opening.id+'/accept','POST',{command_id:randomUUID(),expected_version:job.version,assigned_user_id:who.id})).status,200);
   const latest=await poll(staff);
   assert.equal(latest.pending_web_count,1);
   assert.equal(latest.unread_new_request_count,2);
   assert.ok(!latest.events.some(e=>e.repair_id===opening.id));
   const list=(await staff.request('/notifications')).data;
   assert.ok(list.rows.some(e=>e.repair_id===opening.id&&e.status==='ACCEPTED'&&!e.read_at));
  });
 }finally{await f.close();}
});

(process.env.ONCARE_BROWSER_MODULE?test:test.skip)('Edge notification recovery, coordination and desktop channel selection',async t=>{
 const port=4297,f=await fixture({port});let server,browser;
 try{
  const {a,account,create}=await popupFixture(f);
  const old=await create('로그인 이전 목록');
  server=createLocalServer(f.application);
  await new Promise((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok);});
  const {chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);
  browser=await chromium.launch({headless:true,channel:'msedge'});
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  context.setDefaultTimeout(15000);
  await context.addInitScript(()=>{
   window.__background=false;window.__permission='granted';window.__desktop=[];
   Object.defineProperty(document,'visibilityState',{get:()=>window.__background?'hidden':'visible'});
   window.Notification=class{
    static get permission(){return window.__permission;}
    constructor(title,options){this.title=title;this.options=options;window.__desktop.push(this);}
    close(){}
   };
  });
  const page=await context.newPage(),cards=page.locator('.notification-toast');
  const connected=p=>p.locator('[data-notification-connection]').filter({hasText:'정상 연결'}).waitFor();
  const refresh=async p=>{
   const response=p.waitForResponse(r=>r.url().includes('/notifications/poll?'));
   await notificationAction(p,'알림 새로고침');
   await response;await connected(p);
  };
  let first,firstPoll=true;
  await page.route('**/notifications/poll?*',async route=>{
   if(firstPoll){firstPoll=false;first=await create('최초 조회 이전 브라우저');}
   await route.continue();
  });
  await page.goto(f.config.origin);
  await page.locator('[name=login_id]').fill(account.login_id);
  await page.locator('[name=password]').fill(account.password);
  await page.getByRole('button',{name:'로그인',exact:true}).click();
  await connected(page);
  await t.test('첫 조회 팝업과 이전 미확인 건수, 화면 캡처',async()=>{
   await cards.getByText(first.repair_no,{exact:true}).waitFor();
   assert.equal(await cards.getByText(old.repair_no,{exact:true}).count(),0);
   assert.match(await page.locator('.notification-new-count').innerText(),/2/);
   if(process.env.ONCARE_NOTIFICATION_SCREENSHOT)await page.screenshot({path:process.env.ONCARE_NOTIFICATION_SCREENSHOT});
   await cards.getByRole('button',{name:'닫기',exact:true}).click();
  });
  await t.test('500과 응답 유실을 거쳐 복구하고 장비 메뉴에서 한 번 표시',async()=>{
   await clickWorkspaceMenu(page,'장비 목록');
   let requests=0;
   const faults=async route=>{
    requests++;
    if(requests===1){await route.fulfill({status:500,contentType:'application/json',body:'{}'});return;}
    if(requests===2){await route.fetch();await route.abort('failed');return;}
    await route.continue();
   };
   await page.route('**/notifications/*/claim',faults);
   const job=await create('예약 재시도');
   for(let n=0;n<2;n++){
    const response=page.waitForRequest(r=>r.url().endsWith('/claim'));
    await notificationAction(page,'알림 새로고침');
    await response;
    await page.locator('[data-notification-connection]').filter({hasText:'연결 끊김'}).waitFor();
    assert.equal(await cards.count(),0);
   }
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   await cards.getByText(job.repair_no,{exact:true}).waitFor();
   await connected(page);assert.equal(requests,3);
   await page.unroute('**/notifications/*/claim',faults);
   const second=await context.newPage();await second.goto(f.config.origin);
   await second.locator('.notification-bell').waitFor();
   const shared=await create('다중 탭');
   await refresh(page);
   await cards.getByText(shared.repair_no,{exact:true}).waitFor();
   assert.equal(await second.locator('.notification-toast').count(),0);
   assert.equal(await cards.count(),2);
   await second.close();
   while(await cards.count())await cards.first().getByRole('button',{name:'닫기',exact:true}).click();
  });
  await t.test('재고 메뉴와 작성 중인 업무, 네트워크 단절 후 복구',async()=>{
   await clickWorkspaceMenu(page,'재고관리');
   const stock=await create('재고 메뉴');
   await refresh(page);
   await cards.getByText(stock.repair_no,{exact:true}).waitFor();
   await cards.first().getByRole('button',{name:'닫기',exact:true}).click();
   await clickWorkspaceMenu(page,'전체 업무일지');
   await page.getByRole('button',{name:'전화접수 등록',exact:true}).click();
   const editor=page.locator('#editor'),draft=editor.locator('[name=symptom]');
   await draft.fill('저장 전 가상 입력');
   await context.setOffline(true);
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   await page.locator('[data-notification-connection]').filter({hasText:'연결 끊김'}).waitFor();
   const during=await create('작성 중 접수');
   await context.setOffline(false);
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   await cards.getByText(during.repair_no,{exact:true}).waitFor();
   assert.equal(await draft.inputValue(),'저장 전 가상 입력');
   await draft.fill('');
   page.once('dialog',d=>d.accept());
   await editor.getByRole('button',{name:'닫기',exact:true}).click();
   while(await cards.count())await cards.first().getByRole('button',{name:'닫기',exact:true}).click();
  });
  await t.test('백그라운드는 개인정보 없는 브라우저 알림, 권한 거부 시 팝업 유지',async()=>{
   while(await cards.count())await cards.first().getByRole('button',{name:'닫기',exact:true}).click();
   const prefs=(await a.request('/notifications/preferences')).data;
   assert.equal((await a.request('/notifications/preferences','PATCH',{
    popup_enabled:true,browser_notification_enabled:true,sound_enabled:false,sound_volume:prefs.sound_volume,expected_version:prefs.version
   })).status,200);
   await page.evaluate(()=>{window.__background=true;});
   const job=await create('백그라운드');
   const started=Date.now();
   await page.waitForFunction(()=>window.__desktop.length===1,{},{timeout:25000});
   t.diagnostic('모의 백그라운드 자동 조회 지연 '+(Date.now()-started)+'ms');
   assert.equal(await cards.count(),0);
   const notification=await page.evaluate(()=>window.__desktop[0].options);
   assert.ok(!JSON.stringify(notification).includes(job.repair_no));
   assert.ok(!JSON.stringify(notification).includes('백그라운드'));
   await page.evaluate(()=>window.__desktop[0].onclick());
   await page.locator('#editor').getByRole('heading',{name:job.repair_no+' 상세',exact:true}).waitFor();
   await page.locator('#editor').getByRole('button',{name:'닫기',exact:true}).click();
   await page.evaluate(()=>{window.__permission='denied';});
   const denied=await create('권한 거부');
   await refresh(page);
   await cards.getByText(denied.repair_no,{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>window.__desktop.length),1);
  });
  await t.test('로그아웃 이후 온라인·화면 복귀에도 조회 중지',async()=>{
   await clickUserAction(page,'로그아웃');
   await page.locator('[name=login_id]').waitFor();
   let requests=0;
   page.on('request',r=>{if(r.url().includes('/notifications/poll?'))requests++;});
   await page.evaluate(()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));});
   await page.clock.install();await page.clock.fastForward(12000);
   assert.equal(requests,0);
  });
 }finally{await browser?.close();if(server)await new Promise(ok=>server.close(ok));await f.close();}
});
