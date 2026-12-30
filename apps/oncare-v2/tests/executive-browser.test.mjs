import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {executiveFixture} from './executive-fixture.mjs';
import {createLocalServer} from '../src/server.mjs';
import {clickWorkspaceMenu} from './clinical-navigation.mjs';

(process.env.ONCARE_BROWSER_MODULE?test:test.skip)('Executive Insight Edge desktop/mobile, drilldown, print and permission UI',async t=>{
 const f=await executiveFixture(4550),server=createLocalServer(f.application);
 const output=fileURLToPath(new URL('../../../docs/executive-insight/',import.meta.url));
 await mkdir(output,{recursive:true});let browser;
 try{
  await new Promise((ok,no)=>{server.once('error',no);server.listen(f.config.port,'127.0.0.1',ok);});
  const {chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);
  browser=await chromium.launch({headless:true,channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  page.setDefaultTimeout(15000);const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  await page.goto(f.config.origin+'/ichacare911/manager');
  await page.locator('[name=login_id]').fill(f.executive.account.login_id);
  await page.locator('[name=password]').fill(f.executive.account.password);
  await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.getByRole('heading',{name:'운영 종합현황',exact:true}).waitFor();
  await page.locator('.executive-kpis').waitFor();
  const selectDates=async(from='2026-12-14',to='2026-12-19')=>{
   await page.getByRole('button',{name:'기간 직접 선택',exact:true}).click();
   await page.getByLabel('조회 시작일',{exact:true}).fill(from);
   await page.getByLabel('조회 종료일',{exact:true}).fill(to);
   const response=page.waitForResponse(r=>r.url().includes('/executive/overview?')&&r.url().includes('from='+from));
   await page.locator('.executive-custom').getByRole('button',{name:'조회',exact:true}).click();assert.equal((await response).status(),200);
   await page.locator('.executive-basis').filter({hasText:from+' ~ '+to}).waitFor();
  };
  await selectDates();
  await t.test('viewer starts on exclusive dashboard; source totals and no operational polling',async()=>{
   assert.deepEqual(await page.locator('.executive-kpi strong').allTextContents(),['15건','7건','8건','46.7%','0건','+1400.0%']);
   assert.equal(requests.filter(r=>r.includes('/executive/overview?')).length,2);
   assert.equal(await page.locator('.executive-chart-pair').count(),6);assert.deepEqual(await page.locator('.executive-chart-date').allTextContents(),['14','15','16','17','18','19']);
   assert.equal(await page.locator('.executive-column.occurred').evaluateAll(xs=>xs.reduce((sum,x)=>sum+Number(x.dataset.count),0)),15);assert.equal(await page.locator('.executive-column.completed').evaluateAll(xs=>xs.reduce((sum,x)=>sum+Number(x.dataset.count),0)),0);
   assert.match(await page.locator('.executive-chart-legend').innerText(),/발생 건수/);assert.match(await page.locator('.executive-chart-legend').innerText(),/완료 건수/);
   assert.equal(requests.filter(r=>r.includes('/notifications/')).length,0);
   assert.equal(await page.getByRole('button',{name:'통합 업무등록',exact:true}).count(),0);
   assert.match(await page.locator('.topbar').innerText(),/팀장·임원/);
  });
  await t.test('PC/tablet/mobile no horizontal overflow; keyboard and readable content',async()=>{
   for(const [w,h]of[[1920,1080],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]){
    await page.setViewportSize({width:w,height:h});
    const dim=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,small:[...document.querySelectorAll('.executive p,.executive td,.executive button')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<14).length}));
    assert.ok(dim.scroll<=dim.client+1,JSON.stringify({w,...dim}));assert.equal(dim.small,0,JSON.stringify(await page.locator('.executive').evaluate(e=>[...e.querySelectorAll('p,td,button')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<14).map(e=>[e.textContent,getComputedStyle(e).fontSize]))));
    if(w>=768){const layout=await page.locator('.executive-main-grid').evaluate(e=>[...e.children].map(c=>({title:c.querySelector('h2').textContent,y:c.getBoundingClientRect().y,width:c.getBoundingClientRect().width})));assert.deepEqual(layout.map(x=>x.title),['일별 업무 추이','장기 미완료 업무','장비구분별 장애 수리','부서별 장애 현황']);assert.ok(Math.abs(layout[0].width-layout[1].width)<2);assert.ok(layout[1].y>layout[0].y);assert.ok(Math.abs(layout[2].y-layout[3].y)<2);const cells=await page.locator('.executive-overdue-card thead th').evaluateAll(xs=>xs.map(x=>x.getBoundingClientRect().width));assert.ok(cells[1]>cells[0]*2);}
    if(w<=390){const clipped=await page.locator('.executive-table td').evaluateAll(cells=>cells.filter(td=>[...td.children].some(child=>child.getBoundingClientRect().bottom>td.getBoundingClientRect().bottom+1)).length);assert.equal(clipped,0,'mobile card content must fit its cell');}
    if(w===1920||w===390||w===768)await page.screenshot({path:output+'implemented-'+w+'.png',fullPage:true});
   }
   await page.setViewportSize({width:1366,height:768});await page.getByRole('button',{name:'새로고침',exact:true}).focus();await page.keyboard.press('Tab');
   assert.ok(await page.evaluate(()=>document.activeElement.tagName==='BUTTON'));
  });
  await t.test('executive visible text meets 4.5 contrast and responsive controls have labels',async()=>{
   const measured=await page.locator('.executive').evaluate(root=>{
    const rgb=color=>(color.match(/[\d.]+/g)||[]).map(Number);
    const lum=c=>c.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
    return [...root.querySelectorAll('h1,h2,p,td,th,button,strong,label,dt,dd')].filter(e=>e.getClientRects().length&&e.textContent.trim()&&!e.disabled).map(e=>{
     let parent=e,bg;
     while(parent){bg=rgb(getComputedStyle(parent).backgroundColor);if(bg.length===3||bg[3]===1)break;parent=parent.parentElement;}
     const values=[lum(rgb(getComputedStyle(e).color)),lum(bg)].sort((a,b)=>b-a);
     return {text:e.textContent.slice(0,45),ratio:(values[0]+.05)/(values[1]+.05)};
    });
   });
   assert.ok(measured.length>50);
   assert.deepEqual(measured.filter(r=>!Number.isFinite(r.ratio)||r.ratio<4.5),[]);
   assert.equal(await page.getByLabel('조회 시작일',{exact:true}).count(),1);
  });
  await t.test('print hides navigation and preserves report values; PDF generated',async()=>{
   await page.emulateMedia({media:'print'});
   assert.equal(await page.locator('.sidebar').isVisible(),false);
   assert.equal(await page.locator('.executive-period').isVisible(),false);
   assert.deepEqual(await page.locator('.executive-kpi strong').allTextContents(),['15건','7건','8건','46.7%','0건','+1400.0%']);
   await page.pdf({path:output+'implemented-report.pdf',format:'A4',landscape:true,printBackground:true});
   await page.emulateMedia({media:'screen'});
  });
  await t.test('pending drilldown applies matching filters and viewer has no write buttons',async()=>{
   const listed=page.waitForResponse(r=>r.url().includes('/api/v1/repairs?')&&r.url().includes('executive_scope=true'));
   await page.getByRole('button',{name:/^전체 미완료 \d+건$/}).click();
   assert.equal((await listed).status(),200);
   await page.getByRole('heading',{name:'미완료 업무',exact:true}).waitFor();
   assert.ok(requests.some(r=>r.includes('/repairs?')&&r.includes('executive_scope=true')));
   assert.equal(await page.getByRole('button',{name:'통합 업무등록',exact:true}).count(),0);
   await clickWorkspaceMenu(page,'운영 종합현황');await page.locator('.executive-kpis').waitFor();
  });
  await t.test('existing weekly B report remains linked',async()=>{
   await page.getByRole('button',{name:'주간 업무보고 열기',exact:true}).click();
   await page.locator('.weekly-period').waitFor();
   await clickWorkspaceMenu(page,'운영 종합현황');await page.locator('.executive-kpis').waitFor();
  });
  await t.test('refresh fetches once; rejected API shows error instead of zero metrics',async()=>{
   const before=requests.filter(r=>r.includes('/executive/overview?')).length;
   const response=page.waitForResponse(r=>r.url().includes('/executive/overview?'));
   await page.getByRole('button',{name:'새로고침',exact:true}).click();assert.equal((await response).status(),200);
   assert.equal(requests.filter(r=>r.includes('/executive/overview?')).length,before+1);
   await page.route('**/api/v1/executive/overview?**',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'DB_UNAVAILABLE',message:'가상 통신 실패'}})}));
   await page.getByRole('button',{name:'새로고침',exact:true}).click();
   await page.getByRole('alert').filter({hasText:'가상 통신 실패'}).waitFor();
   assert.equal(await page.locator('.executive-kpis').count(),0);
   await page.unroute('**/api/v1/executive/overview?**');
   await page.getByRole('button',{name:'새로고침',exact:true}).click();await page.locator('.executive-kpis').waitFor();
  });
  await t.test('administrator retains original start screen and can open dashboard menu and direct URL',async()=>{
   const p=await browser.newPage();p.setDefaultTimeout(15000);
   p.on('pageerror',e=>errors.push(e.message));
   const account=f.credentials.find(x=>x.user_type==='ADMIN');
   await p.goto(f.config.origin+'/ichacare911/manager');
   await p.locator('[name=login_id]').fill(account.login_id);await p.locator('[name=password]').fill(account.password);
   await p.getByRole('button',{name:'로그인',exact:true}).click();
   await p.getByRole('heading',{name:'전체 업무일지',exact:true}).waitFor();
   await clickWorkspaceMenu(p,'운영 종합현황');await p.locator('.executive-kpis').waitFor();
   assert.equal(await p.locator('.executive-kpi').count(),6);
   await p.goto(f.config.origin+'/ichacare911/manager#executive');await p.locator('.executive-kpis').waitFor();
   await clickWorkspaceMenu(p,'전체 업무일지');await p.getByRole('button',{name:'전화접수 등록',exact:true}).waitFor();
   await p.close();
  });
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(ok=>server.close(ok));await f.close();}
});
