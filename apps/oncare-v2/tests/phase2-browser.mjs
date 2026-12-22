import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { client } from './helpers.mjs';
import { createLocalServer } from '../src/server.mjs';
const require=createRequire(import.meta.url);
export async function phase2Browser(t,f){
 const activeText='UI 가상 용지 걸림 '+randomUUID().slice(0,8),pastText='UI 가상 과거 업무 '+randomUUID().slice(0,8);
 const {chromium}=require(process.env.ONCARE_BROWSER_MODULE),server=createLocalServer(f.application);
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(f.config.port,'127.0.0.1',resolve);});
 const browser=await chromium.launch({headless:true,channel:'msedge'}),errors=[];
 try{
  const context=await browser.newContext({viewport:{width:1600,height:1000},acceptDownloads:true});context.setDefaultTimeout(f.browserTimeout||8000);const page=await context.newPage();page.on('pageerror',e=>{errors.push(e.message);console.log('UI 오류:',e.message);});
  t.afterEach(async ctx=>{if(ctx.error){console.log(ctx.error.message);if(f.screenshotDir)await page.screenshot({path:f.screenshotDir+'/phase2-failure.png'}).catch(()=>{});}});
  const account=f.credentials.find(x=>x.login_id==='test.tech1');const c=client(f);assert.equal((await c.login(account)).status,200);
  const login=async p=>{await p.goto(f.config.origin);await p.getByLabel('로그인 아이디').fill(account.login_id);await p.getByLabel('비밀번호 *',{exact:true}).fill(account.password);await p.getByRole('button',{name:'로그인',exact:true}).click();await p.getByRole('heading',{name:'전체 업무일지',exact:true}).waitFor();};
  await t.test('UI 전화접수·부서검색·장비문구·연속저장·중복클릭',async()=>{
   await login(page);await page.getByRole('button',{name:'전화접수 등록',exact:true}).click();const dlg=page.locator('#editor');
   await dlg.getByLabel('부서명 검색').fill('테스트 병동');await dlg.getByLabel('요청부서 *',{exact:true}).selectOption({label:'테스트 병동'});
   await dlg.getByLabel('장비구분 *',{exact:true}).selectOption({label:'프린터'});await dlg.getByRole('button',{name:'용지 걸림',exact:true}).click();
   await dlg.getByLabel('접수 및 의뢰내용 *',{exact:true}).fill(activeText);await dlg.getByRole('button',{name:'정상작동 확인',exact:true}).click();
   await dlg.getByRole('button',{name:'저장 후 계속 등록',exact:true}).evaluate(button=>{button.click();button.click();});await dlg.getByRole('status').filter({hasText:'저장 완료'}).waitFor();await dlg.getByRole('button',{name:'닫기',exact:true}).click();
   await page.getByRole('cell',{name:activeText,exact:true}).waitFor();
  });
  await t.test('UI 상세·처리시작·담당변경·처리문구·완료·재처리',async()=>{
   const row=page.getByRole('row').filter({has:page.getByRole('cell',{name:activeText,exact:true})}).first();await row.getByRole('button').first().click();const dlg=page.locator('#editor');
   await dlg.getByRole('button',{name:'처리 시작',exact:true}).click();await dlg.getByRole('button',{name:'처리 시작',exact:true}).click();await dlg.getByRole('button',{name:'처리내용 저장',exact:true}).waitFor();
   await dlg.getByRole('button',{name:'담당자 변경',exact:true}).click();await dlg.getByLabel('변경사유 *',{exact:true}).fill('UI 가상 담당 조정');const current=await dlg.getByLabel('새 담당자 *',{exact:true}).inputValue();const next=await dlg.locator('[name=assigned_user_id] option').evaluateAll((os,current)=>os.find(o=>o.value&&o.value!==current).value,current);await dlg.getByLabel('새 담당자 *',{exact:true}).selectOption(next);await dlg.getByRole('button',{name:'담당자 변경',exact:true}).click();
   await dlg.getByRole('button',{name:'처리내용 저장',exact:true}).click();await dlg.getByLabel('처리내용',{exact:true}).fill('UI 가상 정상 확인');await dlg.getByRole('button',{name:'케이블 재연결',exact:true}).click();await dlg.getByLabel('세부 진행상태').selectOption({label:'정상작동 확인 중'});await dlg.getByRole('button',{name:'처리내용 저장',exact:true}).click();
   await dlg.getByRole('button',{name:'완료 처리',exact:true}).click();await dlg.getByRole('button',{name:'완료 처리',exact:true}).click();await dlg.getByRole('button',{name:'재처리',exact:true}).waitFor();
   await dlg.getByRole('button',{name:'재처리',exact:true}).click();await dlg.getByLabel('변경사유 *',{exact:true}).fill('UI 가상 재발');await dlg.getByRole('button',{name:'재처리',exact:true}).click();await dlg.getByRole('heading',{name:'처리이력',exact:true}).waitFor();assert.ok(await dlg.getByText('UI 가상 재발',{exact:false}).count());await dlg.getByRole('button',{name:'닫기',exact:true}).click();
  });
  await t.test('UI 완료업무 간편등록·과거일·오류시 입력유지',async()=>{
   await page.getByRole('button',{name:'완료업무 간편 등록',exact:true}).click();const dlg=page.locator('#editor');await dlg.getByLabel('요청부서 *',{exact:true}).selectOption({label:'테스트 외래'});await dlg.getByLabel('실제 업무 발생일시 *',{exact:true}).fill('2026-11-01T09:00');await dlg.getByLabel('실제 완료일시 *',{exact:true}).fill('2026-10-31T10:00');await dlg.getByLabel('접수 및 의뢰내용 *',{exact:true}).fill(pastText);await dlg.getByLabel('처리내용 *',{exact:true}).fill('UI 가상 완료');await dlg.getByRole('button',{name:'저장',exact:true}).click();await dlg.getByRole('alert').waitFor();assert.equal(await dlg.getByLabel('접수 및 의뢰내용 *',{exact:true}).inputValue(),pastText);await dlg.getByLabel('실제 완료일시 *',{exact:true}).fill('2026-11-01T10:00');await dlg.getByRole('button',{name:'저장',exact:true}).click();await dlg.waitFor({state:'hidden'});await page.getByLabel('통합 검색',{exact:true}).fill(pastText);await page.getByRole('button',{name:'조회',exact:true}).click();await page.getByRole('cell',{name:pastText,exact:true}).waitFor();
  });
  await t.test('UI 엑셀 다운로드·필터·새로고침·독립 브라우저',async()=>{
   const download=page.waitForEvent('download');await page.getByRole('button',{name:'엑셀 다운로드',exact:true}).click();const file=await download;assert.equal(file.suggestedFilename(),'OnCare-worklog.xlsx');if(f.screenshotDir)await file.saveAs(f.screenshotDir+'/phase2-browser-export.xlsx');
   await page.getByRole('button',{name:'미완료 업무',exact:true}).click();await page.getByRole('cell',{name:activeText,exact:true}).waitFor();await page.reload();await page.getByRole('cell',{name:activeText,exact:true}).waitFor();
   const ctx=await browser.newContext(),second=await ctx.newPage();await login(second);await second.getByRole('cell',{name:activeText,exact:true}).waitFor();await ctx.close();
   if(f.screenshotDir)await page.screenshot({path:f.screenshotDir+'/phase2-worklog-pc.png',fullPage:true});
  });
  await t.test('UI 모바일 등록·미저장 확인·XSS 안전·개발예정 메뉴',async()=>{
   await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.ok(await page.getByRole('button',{name:'신규 웹 신청',exact:true}).isEnabled());
   await page.getByRole('button',{name:'전화접수 등록',exact:true}).click();await page.getByLabel('접수 및 의뢰내용 *',{exact:true}).fill('<img src=x onerror=alert(1)>');page.once('dialog',d=>d.dismiss());await page.locator('#editor').getByRole('button',{name:'닫기',exact:true}).click();assert.ok(await page.locator('#editor').isVisible());assert.equal(await page.locator('img[src=x]').count(),0);
   if(f.screenshotDir)await page.screenshot({path:f.screenshotDir+'/phase2-register-mobile.png',fullPage:true});page.once('dialog',d=>d.accept());await page.locator('#editor').getByRole('button',{name:'닫기',exact:true}).click();assert.deepEqual(errors,[]);
  });
  await context.close();
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
}
