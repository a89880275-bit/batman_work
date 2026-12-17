import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {promisify} from 'node:util';import {execFile,execFileSync} from 'node:child_process';import {mkdir,mkdtemp,readFile,writeFile,access} from 'node:fs/promises';import {join} from 'node:path';import {fileURLToPath} from 'node:url';
import {fixture} from './helpers.mjs';import {createApplication} from '../src/application.mjs';import {createLocalServer} from '../src/server.mjs';import {parseDeptInfo} from '../src/help-context.mjs';
test('Delphi7 real WinHTTP CP949 to HELP anonymous desktop/mobile and public selection',async t=>{
 const compiler='C:\\Program Files (x86)\\Borland\\Delphi7\\Bin\\DCC32.EXE';await access(compiler);assert(process.env.ONCARE_BROWSER_MODULE,'Browser module required');
 const f=await fixture({port:4321});let server,browser;
 try{
  const base=new URL('../.local/help-context/',import.meta.url);await mkdir(base,{recursive:true});const scratch=await mkdtemp(new URL('flow-',base));execFileSync(compiler,['-B','-Q','-N'+scratch,'-E'+scratch,'OnCareHelpContextCli.dpr'],{cwd:fileURLToPath(new URL('../integrations/delphi7/',import.meta.url))});
  const samples=JSON.parse(await readFile(new URL('./fixtures/emr-cp949-cases.json',import.meta.url),'utf8'));const input=join(scratch,'synthetic.txt');await writeFile(input,Buffer.from(samples.find(s=>s.name.startsWith('unsorted')).base64,'base64'));
  for(const code of ['NS01','NS02'])await f.db.query("INSERT INTO departments(code,name,category,external_help_allowed) VALUES($1,$2,'OTHER',true)",[code,'가상 마스터 '+code]);
  const config={...f.config,helpEnabled:true,helpPcMetadata:true};const app=createApplication({config,db:f.db});let issuedKey,issuedBody;
  server=createLocalServer({config,async handle(request,connection){const issuance=new URL(request.url).pathname==='/api/v1/help/context';if(issuance)issuedBody=await request.clone().json();const response=await app.handle(request,connection);if(issuance&&response.ok)issuedKey=await response.clone().text();return response;}});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));config.origin='http://127.0.0.1:'+server.address().port;
  await t.test('Delphi7 compile and actual WinHTTP POST preserve Korean UTF8 and plain response',async()=>{
   const result=await promisify(execFile)(join(scratch,'OnCareHelpContextCli.exe'),[input,config.origin+'/api/v1/help/context']);assert.equal(result.stdout.trim(),'CONTEXT_OK');assert.deepEqual(Object.keys(issuedBody),['deptInfo']);assert(/[가-힣]/.test(issuedBody.deptInfo));assert(issuedBody.deptInfo.includes('\r\n'));assert.match(issuedKey,/^[A-Za-z0-9_-]{43}$/);
  });
  const chromium=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE).chromium;browser=await chromium.launch({headless:true,channel:'msedge'});const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await t.test('fragment cleared, recent department selected, PC reference and real anonymous submit',async()=>{
   await page.goto(config.origin+'/ichacare911/help#context='+issuedKey);await page.getByRole('button',{name:'수리 신청',exact:true}).waitFor();assert.equal(new URL(page.url()).hash,'');const rows=parseDeptInfo(issuedBody),d=(await f.db.query('SELECT id FROM departments WHERE code=$1',[rows[0].code])).rows[0];assert.equal(await page.locator('[name=department_id]').inputValue(),d.id);await page.getByText('신청 PC 참고정보',{exact:false}).waitFor();
   await page.locator('[name=requester_name]').fill('가상 검수자');await page.locator('[name=requester_extension]').fill('8750');await page.locator('[name=equipment_location]').fill('가상 브라우저 검증실');await page.locator('[name=symptom]').fill('가상 고장 테스트');const eq=(await f.db.query('SELECT id FROM equipment_types WHERE active ORDER BY code LIMIT 1')).rows[0];await page.locator('[name=equipment_type_id]').selectOption(eq.id);await page.getByText('등록된 자가조치 가이드가 없습니다.').waitFor();await page.getByRole('button',{name:'수리 신청',exact:true}).click();await page.getByRole('heading',{name:'수리신청이 완료되었습니다.'}).waitFor();assert.match(await page.getByRole('status').last().innerText(),/접수번호:/);assert.equal(Number((await f.db.query('SELECT count(*) n FROM auth_sessions')).rows[0].n),0);assert.equal(Number((await f.db.query("SELECT count(*) n FROM notification_events WHERE event_type='NEW_WEB_REQUEST'")).rows[0].n),1);
  });
  await t.test('mobile expired/reused key fallback, manual selection and no horizontal overflow',async()=>{
   await page.setViewportSize({width:390,height:844});await page.goto(config.origin+'/ichacare911/help#context='+issuedKey);await page.getByText('연계정보를 사용할 수 없습니다.',{exact:false}).waitFor();await page.getByRole('button',{name:'수리 신청',exact:true}).waitFor();assert.equal(new URL(page.url()).hash,'');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(scratch,'mobile-help.png'),fullPage:true});
  });
  await t.test('public department search and separate login flows',async()=>{
   await page.goto(config.origin+'/ichacare911/help');await page.getByRole('button',{name:'수리 신청',exact:true}).waitFor();await page.getByLabel('부서명 검색').fill('NS01');assert.equal(await page.locator('[name=department_id] option').count(),2);
   await page.locator('[name=department_id]').selectOption({label:'가상 마스터 NS01'});
   await page.getByLabel('PC명 (선택)',{exact:true}).fill('TEST-MANUAL-PC');
   await page.getByLabel('장비 IP (선택)',{exact:true}).fill('192.0.2.77');
   await page.getByLabel('신청자 이름 *',{exact:true}).fill('가상 외부 검수자');
   await page.getByLabel('내선번호 *',{exact:true}).fill('8750');
   await page.getByLabel('고장장비 실제 설치장소 *',{exact:true}).fill('가상 외부 검수 위치');
   await page.getByLabel('고장 및 요청내용 *',{exact:true}).fill('가상 일반 URL 신청');
   await page.locator('[name=equipment_type_id]').selectOption({index:1});
   await page.getByText('등록된 자가조치 가이드가 없습니다.').waitFor();
   await page.getByRole('button',{name:'수리 신청',exact:true}).click();
   await page.getByRole('heading',{name:'수리신청이 완료되었습니다.'}).waitFor();
   const manual=(await f.db.query("SELECT help_entry_channel,request_pc_snapshot FROM repair_requests WHERE symptom='가상 일반 URL 신청'")).rows[0];
   assert.equal(manual.help_entry_channel,'DIRECT_WEB');assert.equal(manual.request_pc_snapshot.computer_name,'TEST-MANUAL-PC');
 await page.getByRole('link',{name:'우리 부서 신청내역 조회 로그인'}).click();await page.getByRole('heading',{name:'부서 조회 전용 로그인',exact:true}).waitFor();await page.goto(config.origin+'/ichacare911/manager');await page.getByRole('heading',{name:'전산팀 · 관리자 로그인',exact:true}).waitFor();
  });
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();if(server)await new Promise(ok=>server.close(ok));await f.close();}
});
