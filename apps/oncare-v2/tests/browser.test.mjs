import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixture } from './helpers.mjs';
import { createLocalServer } from '../src/server.mjs';
const require=createRequire(import.meta.url);
const browserTest=process.env.ONCARE_BROWSER_MODULE?test:test.skip;

browserTest('PC·모바일·역할별 실제 브라우저와 DB 공유·새로고침',async t=>{
  const {chromium}=require(process.env.ONCARE_BROWSER_MODULE);
  const f=await fixture({port:4274});
  const server=createLocalServer(f.application);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(4274,'127.0.0.1',resolve);});
  const browser=await chromium.launch({headless:true,channel:process.env.ONCARE_BROWSER_CHANNEL||'msedge'});
  t.after(async()=>{await browser.close();await new Promise(resolve=>server.close(resolve));await f.close();});
  const adminContext=await browser.newContext({viewport:{width:1440,height:1000}}),admin=await adminContext.newPage();
  const errors=[];admin.on('pageerror',e=>errors.push(e.message));
  const adminPassword=f.credentials[0].password;
  async function signIn(page,account){
    await page.goto(f.config.origin);await page.getByLabel('로그인 아이디').fill(account.login_id);await page.getByLabel('비밀번호 *',{exact:true}).fill(account.password);await page.getByRole('button',{name:'로그인',exact:true}).click();
    await page.getByRole('heading',{name:'비밀번호 변경',exact:true}).waitFor();
    const next=(await import('node:crypto')).randomBytes(22).toString('base64url');
    await page.getByLabel('현재 비밀번호').fill(account.password);await page.getByLabel('새 비밀번호 *',{exact:true}).fill(next);await page.getByLabel('새 비밀번호 확인').fill(next);await page.getByRole('button',{name:'비밀번호 변경',exact:true}).click();account.password=next;
  }
  await t.test('관리자 관리 화면·부서 등록 및 재조회',async()=>{
    await signIn(admin,f.credentials[0]);await admin.getByRole('button',{name:'사용자 관리',exact:true}).click();await admin.getByRole('heading',{name:'사용자 관리',exact:true}).waitFor();
    await admin.getByRole('button',{name:'부서 관리',exact:true}).click();await admin.getByRole('button',{name:'신규 등록',exact:true}).click();
    await admin.getByLabel('코드 *',{exact:true}).fill('TEST_BROWSER');await admin.getByLabel('명칭 *',{exact:true}).fill('브라우저 시험 부서');
    await admin.getByRole('button',{name:'저장',exact:true}).click();await admin.getByRole('cell',{name:'브라우저 시험 부서',exact:true}).waitFor();
    await admin.screenshot({path:new URL('../.local/ui-admin-pc.png',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')});
  });
  await t.test('별도 브라우저 세션에서 같은 DB 조회·새로고침·재로그인 보존',async()=>{
    const secondContext=await browser.newContext(),second=await secondContext.newPage();
    await second.goto(f.config.origin);await second.getByLabel('로그인 아이디').fill(f.credentials[0].login_id);await second.getByLabel('비밀번호 *',{exact:true}).fill(f.credentials[0].password);await second.getByRole('button',{name:'로그인',exact:true}).click();
    await second.getByRole('button',{name:'부서 관리',exact:true}).click();await second.getByRole('cell',{name:'브라우저 시험 부서',exact:true}).waitFor();
    await second.reload();await second.getByRole('cell',{name:'브라우저 시험 부서',exact:true}).waitFor();
    await second.getByRole('button',{name:'로그아웃',exact:true}).click();await second.getByRole('heading',{name:'로그인',exact:true}).waitFor();
    await second.getByLabel('로그인 아이디').fill(f.credentials[0].login_id);await second.getByLabel('비밀번호 *',{exact:true}).fill(f.credentials[0].password);await second.getByRole('button',{name:'로그인',exact:true}).click();await second.getByRole('button',{name:'부서 관리',exact:true}).click();await second.getByRole('cell',{name:'브라우저 시험 부서',exact:true}).waitFor();await secondContext.close();
  });
  await t.test('고정 시간대·기본 상태 표시와 관리자 설정 화면',async()=>{
    await admin.getByRole('button',{name:'시스템 설정',exact:true}).click();await admin.getByLabel('표시 시간대').waitFor();assert.equal(await admin.getByLabel('표시 시간대').inputValue(),'Asia/Seoul');assert.equal(await admin.getByLabel('향후 웹 알림 조회 간격 (초)').inputValue(),'30');
    await admin.getByRole('button',{name:'세부 진행상태',exact:true}).click();await admin.getByRole('heading',{name:'기본 상태 · 변경 불가'}).waitFor();assert.equal(await admin.getByRole('cell',{name:'REQUESTED',exact:true}).count(),1);
  });
  await t.test('담당자에게 관리자 메뉴·가짜 업무 수치를 제공하지 않음',async()=>{
    const context=await browser.newContext(),page=await context.newPage();await signIn(page,f.credentials[1]);await page.getByRole('heading',{name:'전체 업무일지'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'사용자 관리',exact:true}).count(),0);assert.ok(await page.getByRole('button',{name:'신규 웹 신청',exact:true}).isEnabled());await context.close();
  });
  await t.test('부서 모바일 화면·부서 자동표시·초기 사진/관리자 메뉴 없음',async()=>{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();await signIn(page,f.credentials[3]);
    await page.getByRole('heading',{name:'테스트 병동',exact:true}).waitFor();assert.ok(await page.getByRole('button',{name:'전산장비 수리 신청',exact:true}).first().isDisabled());
    assert.equal(await page.locator('input[type=file]').count(),0);assert.equal(await page.getByRole('button',{name:'사용자 관리',exact:true}).count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    await page.screenshot({path:new URL('../.local/ui-department-mobile.png',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')});await context.close();
  });
  await t.test('모바일 관리자 입력·한글 악성문자 안전표시·CSP',async()=>{
    await admin.setViewportSize({width:390,height:844});await admin.getByRole('button',{name:'장비구분 관리',exact:true}).click();await admin.getByRole('button',{name:'신규 등록',exact:true}).click();
    await admin.getByLabel('코드 *',{exact:true}).fill('TEST_SAFE');await admin.getByLabel('명칭 *',{exact:true}).fill('<img src=x onerror=alert(1)>');await admin.getByRole('button',{name:'저장',exact:true}).click();
    await admin.getByRole('cell',{name:'<img src=x onerror=alert(1)>',exact:true}).waitFor();assert.equal(await admin.locator('img[src=x]').count(),0);assert.ok(await admin.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    const response=await admin.request.get(f.config.origin);assert.match(response.headers()['content-security-policy'],/script-src 'self'/);
    await admin.screenshot({path:new URL('../.local/ui-admin-mobile.png',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')});
    assert.deepEqual(errors,[]);
  });
});
