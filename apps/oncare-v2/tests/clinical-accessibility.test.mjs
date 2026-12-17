import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {clinicalFixture} from './clinical-fixture.mjs';
import {clickWorkspaceMenu} from './clinical-navigation.mjs';
import {createLocalServer} from '../src/server.mjs';

const resolutions=[[2560,1440],[1920,1080],[1680,1050],[1600,900],[1366,768],[1280,720],[768,1024],[390,844]];
const zoomLevels=[1,1.25,1.5];

test('UI-M7 Edge tab zoom, keyboard and contrast',async t=>{
 const out=fileURLToPath(new URL('../.local/clinical-pro/',import.meta.url));
 await mkdir(out,{recursive:true});
 const scratch=await mkdtemp(join(out,'m7-edge-'));
 const extension=join(scratch,'extension');
 await mkdir(extension);
 await writeFile(join(extension,'manifest.json'),JSON.stringify({
  manifest_version:3,name:'OnCare local test zoom',version:'1.0',
  permissions:['tabs'],background:{service_worker:'worker.js'}
 }));
 await writeFile(join(extension,'worker.js'),'chrome.runtime.onInstalled.addListener(()=>{});');
 const f=await clinicalFixture(4537);
 const server=createLocalServer(f.application);
 let context;
 try{
  await new Promise((done,reject)=>{server.once('error',reject);server.listen(4537,'127.0.0.1',done);});
  const {chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);
  context=await chromium.launchPersistentContext(join(scratch,'profile'),{
   headless:true,channel:'msedge',viewport:null,
   args:['--disable-extensions-except='+extension,'--load-extension='+extension]
  });
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const page=context.pages()[0],errors=[],measurements=[];
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(f.config.origin+'/ichacare911/manager');
  await page.getByLabel('로그인 아이디').fill(f.previewAccount.login_id);
  await page.getByLabel('비밀번호 *',{exact:true}).fill(f.previewAccount.password);
  await page.getByRole('button',{name:'로그인',exact:true}).click();
  await page.locator('.repair-table tbody tr').first().waitFor();

  const setZoom=async factor=>{
   const actual=await worker.evaluate(async({origin,factor})=>{
    const tab=(await chrome.tabs.query({})).find(t=>t.url.startsWith(origin+'/'));
    await chrome.tabs.setZoom(tab.id,factor);
    return chrome.tabs.getZoom(tab.id);
   },{origin:f.config.origin,factor});
   assert.equal(actual,factor);
  };
  const geometry=()=>page.evaluate(()=>{
   const header=document.querySelector('.topbar'),bounds=header.getBoundingClientRect();
   const right=header.querySelector('.topbar-right').getBoundingClientRect();
   const leftEnd=header.querySelector('.pro-wordmark').getBoundingClientRect().right;
   return {innerWidth,dpr:devicePixelRatio,overflow:document.documentElement.scrollWidth>innerWidth+1,
    headerOverflow:right.right>bounds.right+1||leftEnd>right.left-2,headerHeight:bounds.height};
  });
  await t.test('eight window sizes at actual 100, 125 and 150 percent Edge zoom',async()=>{
   const problems=[];
   for(const [width,height] of resolutions){
    await setZoom(1);
    await page.setViewportSize({width,height});
    const normal=await geometry();
    for(const zoom of zoomLevels){
     await setZoom(zoom);
     await page.waitForFunction(({dpr,zoom})=>Math.abs(devicePixelRatio/dpr-zoom)<0.01,{dpr:normal.dpr,zoom});
     const m={width,height,zoom,...await geometry()};
     measurements.push(m);
     assert(Math.abs(m.innerWidth-normal.innerWidth/zoom)<=2,JSON.stringify(m));
     if(m.overflow||m.headerOverflow||Math.abs(m.headerHeight-54)>1)problems.push(m);
     if([1366,390].includes(width))await page.screenshot({path:join(out,'ui-m7-'+width+'-'+zoom*100+'.png')});
    }
   }
   await writeFile(join(out,'ui-m7-zoom-matrix.json'),JSON.stringify(measurements,null,2));
   assert.deepEqual(problems,[]);
  });

  await t.test('mobile sidebar opens, traps background, and restores keyboard focus',async()=>{
   await page.setViewportSize({width:390,height:844});
   await setZoom(1.5);
   const toggle=page.getByRole('button',{name:'사이드바 접기 및 펼치기'});
   const close=page.getByRole('button',{name:'주 메뉴 닫기',exact:true});
   assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   assert(await page.locator('#manager-sidebar').evaluate(el=>el.inert));
   await toggle.focus();await page.keyboard.press('Enter');
   assert(await close.evaluate(el=>document.activeElement===el));
   assert(await page.locator('.workspace').evaluate(el=>el.inert));
   assert.equal(await page.locator('.topbar .icon-button').getAttribute('aria-expanded'),'true');
   await page.keyboard.press('Tab');
   assert(await page.locator('#manager-sidebar').evaluate(el=>el.contains(document.activeElement)));
   await page.keyboard.press('Escape');
   assert(await toggle.evaluate(el=>document.activeElement===el));
   assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  });

  await t.test('detail and registration keyboard operations at 150 percent',async()=>{
   const row=page.locator('.repair-table tbody tr').first();
   await row.focus();await page.keyboard.press('Enter');
   const close=page.getByRole('button',{name:'상세 패널 닫기'});
   await page.getByRole('button',{name:'상세보기',exact:true}).waitFor();
   assert(await close.evaluate(el=>document.activeElement===el));
   await page.keyboard.press('Shift+Tab');
   assert(await page.getByRole('button',{name:'상세보기',exact:true}).evaluate(el=>document.activeElement===el));
   await page.keyboard.press('Tab');
   assert(await close.evaluate(el=>document.activeElement===el));
   await page.keyboard.press('Escape');
   assert(await row.evaluate(el=>document.activeElement===el));
   const entry=page.getByRole('button',{name:'전화접수 등록',exact:true});
   await entry.focus();await page.keyboard.press('Enter');
   const dialog=page.locator('#editor');
   await dialog.getByRole('heading',{name:'전화접수 등록'}).waitFor();
   assert(await dialog.evaluate(el=>el.contains(document.activeElement)));
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   assert(await entry.evaluate(el=>document.activeElement===el));
  });

  await t.test('other module views and scrollable tables remain usable at high zoom',async()=>{
   const problems=[];
   for(const zoom of zoomLevels){
    await setZoom(zoom);
    for(const name of ['장비 목록','거래명세서 · 입고','재고관리','사용자 관리','부서 관리','알림 운영설정']){
     await clickWorkspaceMenu(page,name);
     await page.locator('.content h1').waitFor();
     const table=page.getByRole('region',{name:'가로 스크롤 표'}).first();
     if(name!=='알림 운영설정')await table.waitFor();
     const m=await geometry();
     if(m.overflow||m.headerOverflow)problems.push({name,zoom,...m});
    }
   }
   assert.deepEqual(problems,[]);
   await clickWorkspaceMenu(page,'부서 관리');
   const table=page.getByRole('region',{name:'가로 스크롤 표'}).first();
   await table.focus();await page.keyboard.press('ArrowRight');
   await table.evaluate(el=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   await page.waitForFunction(()=>document.activeElement.scrollLeft>0);
  });

  await t.test('visible text contrast across MANAGER modules and registration modal',async()=>{
   await setZoom(1);
   await page.setViewportSize({width:1366,height:768});
   const read=()=>page.evaluate(()=>{
    const parse=color=>(color.match(/[\d.]+/g)||[]).map(Number);
    const lum=rgb=>rgb.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
     .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const textSelector='.topbar :is(.pro-wordmark,.breadcrumb small,.breadcrumb strong,.environment-badge,.connection-compact,.notification-bell,.pro-header-action,.user-identity strong,.user-identity small), .sidebar .active, .content :is(h1,th,.muted,.notice,.status,.kpi-label,.kpi-value,.pro-module-nav .active,button.primary), #editor[open] :is(.dialog-head h2,label,button.primary)';
    return Array.from(document.querySelectorAll(textSelector)).filter(el=>el.getClientRects().length&&el.textContent.trim()&&!el.disabled).map(el=>{
     const foreground=parse(getComputedStyle(el).color);
     let behind=el,background;
     while(behind){
      background=parse(getComputedStyle(behind).backgroundColor);
      if(background.length===3||background[3]===1)break;
      behind=behind.parentElement;
     }
     const values=[lum(foreground),lum(background)].sort((a,b)=>b-a);
     return {text:el.textContent.trim().slice(0,65),ratio:(values[0]+.05)/(values[1]+.05)};
    });
   });
   const checked=[];
   for(const menu of ['전체 업무일지','장비 목록','거래명세서 · 입고','재고관리','사용자 관리']){
    await clickWorkspaceMenu(page,menu);
    await page.locator('.content th').first().waitFor();
    checked.push(...await read());
   }
   await clickWorkspaceMenu(page,'전체 업무일지');
   await page.getByRole('button',{name:'전화접수 등록',exact:true}).click();
   await page.locator('#editor[open] form').waitFor();
   checked.push(...await read());
   await page.keyboard.press('Escape');
   assert(checked.length>50);
   await writeFile(join(out,'ui-m7-contrast.json'),JSON.stringify({checked:checked.length,min:Math.min(...checked.map(x=>x.ratio))},null,2));
   assert.deepEqual(checked.filter(x=>!Number.isFinite(x.ratio)||x.ratio<4.5),[]);
  });
  assert.deepEqual(errors,[]);
 }finally{
  await context?.close();
  if(server.listening)await new Promise(done=>server.close(done));
  await f.close();
 }
});
