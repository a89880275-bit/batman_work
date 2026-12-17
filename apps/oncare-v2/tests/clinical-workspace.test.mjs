import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {mkdir,writeFile} from 'node:fs/promises';
import {clickWorkspaceMenu} from './clinical-navigation.mjs';
import {clinicalFixture} from './clinical-fixture.mjs';import {createLocalServer} from '../src/server.mjs';
test('Clinical Workspace UI-M1 to UI-M6 responsive layout and existing worklog actions',async t=>{
 assert(process.env.ONCARE_BROWSER_MODULE);const f=await clinicalFixture(4502),server=createLocalServer(f.application);await new Promise(ok=>server.listen(4502,'127.0.0.1',ok));let browser;
 const out=new URL('../.local/clinical-pro/',import.meta.url),metrics=[],errors=[],consoleErrors=[];await mkdir(out,{recursive:true});
 try{const{chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);browser=await chromium.launch({headless:true,channel:'msedge'});const context=await browser.newContext({viewport:{width:1920,height:1080},acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/Content Security Policy|Refused|Uncaught/.test(m.text()))consoleErrors.push(m.text());});
 const shot=async name=>page.screenshot({path:new URL(name+'.png',out).pathname.replace(/^\/([A-Za-z]:)/,'$1')});
 await page.goto(f.config.origin+'/ichacare911/manager');await page.getByLabel('로그인 아이디').fill(f.previewAccount.login_id);await page.getByLabel('비밀번호 *',{exact:true}).fill(f.previewAccount.password);await page.getByRole('button',{name:'로그인',exact:true}).click();await page.locator('.repair-table tbody tr').first().waitFor();
 await t.test('eight KPIs match existing server values, no fabricated zero',async()=>{const summary=await page.evaluate(async()=>{const r=await fetch('/api/v1/repairs/summary',{headers:{'x-oncare-surface':'manager'}});return(await r.json()).data;});for(const key of ['today_received','today_completed','pending','in_progress','pending_web','month_received','month_completed','long_pending']){const text=await page.locator('[data-kpi='+key+']').innerText();assert(text.includes(String(summary[key])));}assert.equal(await page.locator('[data-kpi]').count(),8);});
 await t.test('requested resolutions, unchanged font size, one-line header and contained horizontal scrolling',async()=>{for(const[w,h]of[[2560,1440],[1920,1080],[1680,1050],[1600,900],[1366,768],[1280,720],[768,1024],[390,844]]){await page.setViewportSize({width:w,height:h});await page.waitForTimeout(30);const m=await page.evaluate(()=>({width:innerWidth,height:innerHeight,header:document.querySelector('.topbar').getBoundingClientRect().height,overflow:document.documentElement.scrollWidth>innerWidth,visibleRows:[...document.querySelectorAll('.repair-table tbody tr')].filter(r=>{const b=r.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight}).length,tableTop:document.querySelector('.repair-table').getBoundingClientRect().top,font:getComputedStyle(document.querySelector('.repair-table td')).fontSize}));assert.equal(m.header,54);assert.equal(m.overflow,false,JSON.stringify(m));assert.equal(m.font,'14px');metrics.push(m);await shot('after-'+w);}});
 await t.test('sidebar collapse and group settings persist; mobile menu closes without hiding controls',async()=>{await page.setViewportSize({width:1920,height:1080});await page.getByRole('button',{name:'사이드바 접기 및 펼치기'}).click();assert(await page.locator('.clinical-shell').evaluate(e=>e.classList.contains('sidebar-collapsed')));await shot('sidebar-collapsed');await page.reload();await page.locator('.repair-table tbody tr').first().waitFor();assert(await page.locator('.clinical-shell').evaluate(e=>e.classList.contains('sidebar-collapsed')));await page.getByRole('button',{name:'사이드바 접기 및 펼치기'}).click();await page.setViewportSize({width:1024,height:768});await page.getByRole('button',{name:'사이드바 접기 및 펼치기'}).click();assert(await page.locator('.clinical-shell').evaluate(e=>e.classList.contains('mobile-nav-open')));await page.getByRole('button',{name:'주 메뉴 닫기',exact:true}).click();assert(!(await page.locator('.clinical-shell').evaluate(e=>e.classList.contains('mobile-nav-open'))));});
 await t.test('125/150 percent equivalent viewport reduction and font enlargement do not overlap',async()=>{for(const scale of[1.25,1.5]){await page.setViewportSize({width:Math.round(1366/scale),height:Math.round(768/scale)});assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)));assert.equal(await page.locator('.topbar').evaluate(e=>e.getBoundingClientRect().height),54);}await page.setViewportSize({width:1366,height:768});});
 await t.test('row selection opens readonly detail, latest selection wins and close restores focus',async()=>{await page.setViewportSize({width:1920,height:1080});const rows=page.locator('.repair-table tbody tr'),first=await rows.nth(0).locator('button').first().innerText(),second=await rows.nth(1).locator('button').first().innerText();await rows.nth(0).locator('td').nth(4).click();await rows.nth(1).locator('td').nth(4).click();await page.locator('.worklog-detail h2').filter({hasText:second}).waitFor();assert.notEqual(first,second);assert.equal(await page.locator('.worklog-detail input,.worklog-detail textarea').count(),0);assert(await page.locator('.detail-footer').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));await shot('detail-1920');await page.setViewportSize({width:1366,height:768});await shot('detail-1366');await page.getByRole('button',{name:'상세 패널 닫기'}).click();assert(await page.locator('.worklog-detail').isHidden());assert.equal(await page.locator('.repair-table tbody tr:focus').count(),1);assert.equal(await rows.nth(1).getAttribute('aria-selected'),'true');});
 await t.test('existing detail modal and completion requirements retained from panel actions',async()=>{const row=page.locator('.repair-table tbody tr').filter({has:page.getByText('접수',{exact:true})}).first();await row.locator('td').nth(4).click();await page.getByRole('button',{name:'완료 처리',exact:true}).click();const dlg=page.locator('#editor');await dlg.getByRole('heading',{name:/완료 처리/}).waitFor();await shot('ui-m5-complete-1920');let writes=0;const count=r=>{if(r.method()==='POST'&&r.url().includes('/complete'))writes++;};page.on('request',count);await dlg.getByRole('button',{name:'완료 처리',exact:true}).click();assert.equal(writes,0);assert.equal(await dlg.locator('[name=resolution]').getAttribute('required'),'');page.off('request',count);await dlg.getByRole('button',{name:'닫기',exact:true}).click();await page.getByRole('button',{name:'상세 패널 닫기'}).click();await row.locator('button').first().click();await dlg.getByRole('heading',{name:/상세/}).waitFor();await dlg.getByRole('heading',{name:'처리이력',exact:true}).waitFor();await shot('ui-m5-detail-1920');await dlg.getByRole('button',{name:'닫기',exact:true}).click();});
 await t.test('detail panel preserves selection on mobile and distinguishes the EMR PC reference',async()=>{
  const body=page.locator('.detail-body'),host=page.locator('.worklog-detail');
  await page.setViewportSize({width:390,height:844});
  const detailUrl=new RegExp('/api/v1/repairs/[a-f0-9-]+$');
  await page.route(detailUrl,async route=>{
   const response=await route.fetch(),json=await response.json();
   json.data.portal_auth_method='ANONYMOUS_HELP';
   json.data.request_pc_snapshot={source:'UNVERIFIED_FILE',computer_name:'SYNTHETIC-PC',ip_address:'192.0.2.1'};
   await route.fulfill({response,json});
  });
  const row=page.locator('.repair-table tbody tr').first();
  await row.focus();await page.keyboard.press('Enter');
  for(const name of ['신청정보','장비정보','업무내용','처리이력'])await body.getByRole('heading',{name,exact:true}).waitFor();
  await body.getByText('신청 PC명 (참고)',{exact:true}).waitFor();
  assert.equal(await body.getByText('SYNTHETIC-PC',{exact:true}).count(),1);
  assert(await host.getByRole('button',{name:'상세보기',exact:true}).isVisible());
  assert.equal(await host.evaluate(el=>getComputedStyle(el).position),'fixed');
  await shot('detail-mobile');
  await page.keyboard.press('Escape');assert(await host.isHidden());
  assert.equal(await row.getAttribute('aria-selected'),'true');
  await page.unroute(detailUrl);
  await page.setViewportSize({width:1366,height:768});
 });
 await t.test('IME Enter does not submit, ordinary Enter and quick dates use existing server filters',async()=>{const search=page.getByLabel('통합 검색',{exact:true});let reads=0;const count=r=>{if(r.url().includes('/api/v1/repairs?'))reads++;};page.on('request',count);await search.evaluate(e=>{e.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true}));});await page.waitForTimeout(80);assert.equal(reads,0);await search.evaluate(e=>e.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));await search.fill('가상');await search.press('Enter');await page.locator('.filter-chip').filter({hasText:'가상'}).waitFor();assert(reads>0);await page.getByRole('button',{name:'오늘',exact:true}).click();await page.locator('.repair-table tbody tr').first().waitFor();assert(await page.getByLabel('조회 시작일').inputValue());await page.getByRole('button',{name:'조건 초기화'}).click();await page.locator('.repair-table tbody tr').first().waitFor();assert.equal(await page.getByLabel('조회 시작일').inputValue(),'');page.off('request',count);});
 await t.test('density, column visibility and keyboard resizing store only UI settings',async()=>{await shot('normal-rows');await page.getByRole('button',{name:'압축 행',exact:true}).click();await shot('compact-rows');assert.equal(await page.locator('.repair-table').getAttribute('data-density'),'compact');await page.getByText('열 설정',{exact:true}).click();await page.locator('.column-options').getByLabel('비고',{exact:true}).uncheck();assert(await page.locator('.repair-table thead th').filter({hasText:'비고'}).isHidden());await page.getByRole('separator',{name:'업무번호 열 너비',exact:true}).focus();await page.keyboard.press('ArrowRight');const prefs=await page.evaluate(()=>JSON.parse(localStorage.getItem('oncare-ui-clinical-v1')));assert(Object.keys(prefs).every(k=>['collapsed','groups','density','columns'].includes(k)));assert(!JSON.stringify(prefs).includes('가상'));await page.locator('.column-options').getByRole('button',{name:'열 설정 초기화'}).click();await page.getByText('열 설정',{exact:true}).click();await page.getByRole('button',{name:'일반 행',exact:true}).click();});
 await t.test('fixed columns align after horizontal scrolling and resized work number persists',async()=>{
  const grid=page.locator('.repair-table');
  const fixed=()=>grid.evaluate(el=>[...el.querySelectorAll('thead [data-column]')].slice(0,3).map(th=>{
   const td=el.querySelector('tbody [data-column="'+th.dataset.column+'"]');
   return [th.getBoundingClientRect().left,td.getBoundingClientRect().left];
  }));
  const left=await fixed();
  await grid.evaluate(el=>{el.scrollLeft=450;el.scrollTop=50;});
  const moved=await fixed();
  for(let i=0;i<3;i++){assert(Math.abs(left[i][0]-moved[i][0])<1);assert(Math.abs(moved[i][0]-moved[i][1])<1);}
  assert.equal(await grid.locator('thead th').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(41, 72, 95)');
  await grid.evaluate(el=>{el.scrollLeft=0;el.scrollTop=0;});
  const resize=page.getByRole('separator',{name:'업무번호 열 너비',exact:true});
  await resize.focus();await page.keyboard.press('ArrowRight');
  const offset=await grid.locator('thead [data-column=status]').evaluate(el=>parseFloat(getComputedStyle(el).left));
  assert.equal(offset,48+145+16);
  await page.getByText('열 설정',{exact:true}).click();
  await page.locator('.column-options').getByLabel('상태',{exact:true}).uncheck();
  assert(await grid.locator('thead [data-column=status]').isHidden());
  await page.getByRole('button',{name:'열 설정 초기화'}).click();
  await page.getByText('열 설정',{exact:true}).click();
 });
 await t.test('normal text, KPI and visible status tokens meet WCAG AA contrast',async()=>{
  const low=await page.evaluate(()=>{
   const luminance=rgb=>rgb.match(/[0-9]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
    .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
   return [...document.querySelectorAll('.repair-summary button, .repair-table .status, .repair-table th')]
    .map(el=>{const {color,backgroundColor}=getComputedStyle(el);const vals=[luminance(color),luminance(backgroundColor)].sort((a,b)=>b-a);
     return [el.textContent,(vals[0]+.05)/(vals[1]+.05)];}).filter(([,ratio])=>ratio<4.5);
  });assert.deepEqual(low,[]);
 });
 await t.test('summary and list errors remain errors, retry available, no zero KPI substitution',async()=>{await page.route('**/api/v1/repairs/summary',r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{message:'가상 연결 실패'}})}));await page.getByRole('button',{name:'새로고침',exact:true}).first().click();await page.getByRole('alert').filter({hasText:'가상 연결 실패'}).waitFor();assert.equal(await page.locator('[data-kpi]').count(),0);await page.unroute('**/api/v1/repairs/summary');await page.getByRole('button',{name:'다시 조회',exact:true}).click();await page.locator('.repair-table tbody tr').first().waitFor();});
 await t.test('notification settings remain reachable and no fake unimplemented menus',async()=>{await page.getByLabel('사용자 메뉴',{exact:true}).click();await page.locator('.user-menu-body').getByRole('button',{name:'알림 설정',exact:true}).click();await page.getByRole('heading',{name:'사용자 알림 설정'}).waitFor();await page.locator('.notification-dialog').getByRole('button',{name:'닫기',exact:true}).click();await page.getByLabel('사용자 메뉴',{exact:true}).click();assert.equal(await page.getByRole('button',{name:'통합 대시보드',exact:true}).count(),0);});
 await t.test('repair registration dialogs retain fields and keyboard discard confirmation',async()=>{
  const dlg=page.locator('#editor');
  await page.setViewportSize({width:1366,height:768});
  const openUserMenu=page.locator('.user-menu[open] > summary');
  if(await openUserMenu.count())await openUserMenu.click();
  await page.getByRole('button',{name:'통합 업무등록',exact:true}).click();
  await dlg.getByRole('heading',{name:'통합 업무등록',exact:true}).waitFor();
  await dlg.getByRole('heading',{name:'업무 및 처리 내용',exact:true}).waitFor();
  assert(await dlg.locator('[name=department_id]').getAttribute('required')!==null);
  assert.equal(await dlg.locator('[name=symptom]').getAttribute('maxlength'),'3000');
  await shot('ui-m5-integrated-1366');
  await dlg.getByRole('button',{name:'닫기',exact:true}).click();

  await page.getByRole('button',{name:'전화접수 등록',exact:true}).click();
  await dlg.getByRole('heading',{name:'전화접수 등록',exact:true}).waitFor();
  const symptom=dlg.locator('[name=symptom]');
  await symptom.fill('가상 입력 확인');
  await dlg.getByText('장비 연결 및 선택항목',{exact:true}).click();
  await dlg.locator('[name=selected_asset]').waitFor();
  assert.equal(await dlg.locator('[name=asset_no]').getAttribute('maxlength'),'100');
  await shot('ui-m5-phone-1366');
  page.once('dialog',d=>d.dismiss());await page.keyboard.press('Escape');
  assert.equal(await symptom.inputValue(),'가상 입력 확인');
  page.once('dialog',d=>d.accept());await page.keyboard.press('Escape');
  await dlg.waitFor({state:'hidden'});

  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'완료업무 간편 등록',exact:true}).click();
  await dlg.getByRole('heading',{name:'완료업무 간편 등록',exact:true}).waitFor();
  assert.equal(await dlg.locator('[name=resolution]').getAttribute('required'),'');
  assert.equal(await dlg.locator('[name=completed_at]').getAttribute('required'),'');
  const measurements=await dlg.evaluate(el=>{
   const box=el.getBoundingClientRect(),footer=el.querySelector('.dialog-actions').getBoundingClientRect();
   return {fits:box.width<=innerWidth&&box.bottom<=innerHeight,footerVisible:footer.bottom<=box.bottom,index:el.querySelector('.dialog-body').scrollWidth<=el.querySelector('.dialog-body').clientWidth};
  });
  assert.deepEqual(measurements,{fits:true,footerVisible:true,index:true});
  await shot('ui-m5-quick-390');
  await dlg.getByRole('button',{name:'닫기',exact:true}).click();
  await page.setViewportSize({width:1366,height:768});
 });
 await t.test('all shipped MANAGER menus retain their routes and the common workspace',async()=>{
  const menu=page.locator('.sidebar [data-group] > button');
  const labels=await menu.evaluateAll(buttons=>buttons.map(button=>button.getAttribute('aria-label')));
  assert(labels.length>=25);
  for(const label of labels){
   await clickWorkspaceMenu(page,label);
   await page.locator('.content h1').waitFor();
   assert.equal(await page.locator('.sidebar [aria-current=page]').getAttribute('aria-label'),label);
   assert.equal(await page.locator('.topbar').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(21, 51, 75)');
   assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)),label);
  }
  for(const [label,file,area] of [
   ['신규 웹 신청','work','work'],['장비 목록','equipment','equipment'],['거래명세서 · 입고','purchase','purchase'],
   ['재고관리','stock','stock'],['사용자 관리','users','settings'],['부서 관리','departments','settings']
  ]){
   await clickWorkspaceMenu(page,label);
   const content=page.locator('.content[data-workspace-area='+area+']');
   await content.getByRole('columnheader').first().waitFor();
   assert.equal(await content.getByRole('columnheader').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(41, 72, 95)');
   await shot('ui-m6-'+file+'-pc');
   await page.setViewportSize({width:390,height:844});
   assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)),label+' mobile');
   await shot('ui-m6-'+file+'-mobile');
   await page.setViewportSize({width:1366,height:768});
  }
  await clickWorkspaceMenu(page,'전체 업무일지');
 });
 await t.test('header logout ends the existing session',async()=>{
  await page.getByLabel('사용자 메뉴',{exact:true}).click();
  await page.getByRole('banner').getByRole('button',{name:'로그아웃',exact:true}).last().click();
  await page.getByRole('heading',{name:'전산팀 · 관리자 로그인',exact:true}).waitFor();
  const status=await page.evaluate(async()=> (await fetch('/api/v1/auth/me',{headers:{'x-oncare-surface':'manager'}})).status);
  assert.equal(status,401);
 });
 assert.deepEqual(errors,[]);assert.deepEqual(consoleErrors,[]);await writeFile(new URL('after-metrics.json',out),JSON.stringify(metrics,null,2));
 }finally{await browser?.close();await new Promise(ok=>server.close(ok));await f.close();}
});
