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
  const chromium=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE).chromium;browser=await chromium.launch({headless:true,channel:'msedge'});const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
  await t.test('fragment cleared, recent department selected, PC reference and real anonymous submit',async()=>{
   const consuming=page.waitForResponse(r=>r.url().endsWith('/api/v1/help/context/consume'));
   await page.goto(config.origin+'/ichacare911/help#context='+issuedKey);await page.getByRole('button',{name:'수리신청 접수',exact:true}).waitFor();assert.equal(new URL(page.url()).hash,'');const rows=parseDeptInfo(issuedBody),d=(await f.db.query('SELECT id FROM departments WHERE code=$1',[rows[0].code])).rows[0];assert.equal(await page.locator('[name=department_id]').inputValue(),d.id);await page.getByText('장비 상세정보 (선택)',{exact:true}).click();await page.getByText('신청 PC 참고정보',{exact:false}).waitFor();
   const consumed=await consuming;
   assert.equal(consumed.status(),200);
   const linked=(await consumed.json()).data;
   assert.equal(linked.outcome,'MATCHED');
   assert.deepEqual(linked.counts,{received:2,matched:2,unregistered:0,eligible:2});
   await page.getByText('EMR 연계 완료',{exact:true}).waitFor();
   assert.equal(await page.getByLabel('부서명 검색').isVisible(),false);
   assert.equal(await page.locator('[name=department_id] option').count(),3);
   assert.equal(await page.locator('[name=computer_name]').inputValue(),linked.pcs[0].computer_name);
   assert.equal(await page.locator('[name=equipment_ip]').inputValue(),linked.pcs[0].ip_address);
   await page.locator('[name=requester_name]').fill('가상 검수자');await page.locator('[name=requester_extension]').fill('8750');await page.locator('[name=equipment_location]').fill('가상 브라우저 검증실');await page.locator('[name=symptom]').fill('가상 고장 테스트');const eq=(await f.db.query('SELECT id FROM equipment_types WHERE active ORDER BY code LIMIT 1')).rows[0];await page.locator('[name=equipment_type_id][value="'+eq.id+'"]').check();await page.getByText('등록된 자가조치 가이드가 없습니다.').waitFor();await page.route('**/api/v1/help/selfcare-results',async route=>{await route.fetch();await route.abort();},{times:1});
   await page.getByRole('button',{name:'수리신청 접수',exact:true}).click();
   await page.getByRole('button',{name:'다시 확인 및 접수',exact:true}).click();
   await page.getByRole('heading',{name:'수리신청이 완료되었습니다.'}).waitFor();assert.match(await page.locator('.help-receipt').innerText(),/접수번호:/);assert.equal(Number((await f.db.query('SELECT count(*) n FROM auth_sessions')).rows[0].n),0);assert.equal(Number((await f.db.query("SELECT count(*) n FROM notification_events WHERE event_type='NEW_WEB_REQUEST'")).rows[0].n),1);
   const capture=process.env.ONCARE_HELP_UI_CAPTURES;
   if(capture){await mkdir(capture,{recursive:true});await page.screenshot({path:join(capture,'after-confirmation.png'),fullPage:true});}
   await page.getByRole('button',{name:'추가 수리신청'}).click();
   assert.equal(await page.locator('[name=department_id]').inputValue(),d.id);
   if(capture)await page.screenshot({path:join(capture,'after-emr-linked.png'),fullPage:true});
   await page.getByLabel('신청자 이름 *',{exact:true}).fill('가상 초안');
   await page.getByRole('button',{name:'부서 변경',exact:true}).click();
   await page.getByLabel('부서명 검색').waitFor();
   assert.equal(await page.getByLabel('신청자 이름 *',{exact:true}).inputValue(),'가상 초안');
  });
  await t.test('mobile reused key fallback, manual selection and no horizontal overflow',async()=>{
   await page.setViewportSize({width:390,height:844});await page.goto(config.origin+'/ichacare911/help#context='+issuedKey);try{await page.getByText('이미 사용된 EMR 부서정보 연계키입니다.',{exact:false}).waitFor();}catch(error){console.error('HELP notice:',await page.locator('main > p[aria-live]').allTextContents(), 'pageErrors:',errors);throw error;}await page.getByRole('button',{name:'수리신청 접수',exact:true}).waitFor();assert.equal(new URL(page.url()).hash,'');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(scratch,'mobile-help.png'),fullPage:true});
  });
  await t.test('unregistered, disallowed and expired keys each give their own message',async()=>{
   const issue=async code=>{
    const response=await page.request.post(config.origin+'/api/v1/help/context',{data:{deptInfo:code+'|가상 부서|192.0.2.5|TEST-PC|20261216093000'}});
    assert.equal(response.status(),200);
    return response.text();
   };
   const open=key=>page.goto(config.origin+'/ichacare911/help#context='+key);
   await open(await issue('UNKNOWN_CW'));
   await page.getByText('EMR 부서정보와 일치하는 등록 부서가 없습니다.',{exact:false}).waitFor();
   await page.getByLabel('부서명 검색').waitFor();
   await f.db.query("UPDATE departments SET external_help_allowed=false WHERE code='NS02'");
   try{
    await open(await issue('NS02'));
    await page.getByText('수리신청이 허용된 부서가 없습니다.',{exact:false}).waitFor();
    await page.getByLabel('부서명 검색').waitFor();
   }finally{await f.db.query("UPDATE departments SET external_help_allowed=true WHERE code='NS02'");}
   const expired=await issue('NS01');
   await f.db.query("UPDATE help_contexts SET created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' WHERE consumed_at IS NULL");
   await open(expired);
   await page.getByText('EMR 부서정보 연계키가 만료되었습니다.',{exact:false}).waitFor();
   await page.getByLabel('부서명 검색').waitFor();
   await open('invalid');
   await page.getByText('EMR 부서정보를 불러오지 못했습니다.',{exact:false}).waitFor();
  });
  await t.test('one matched department auto-selects with PC metadata disabled',async()=>{
   config.helpPcMetadata=false;
   try{
    const response=await page.request.post(config.origin+'/api/v1/help/context',{data:{deptInfo:'NS01|가상 부서|192.0.2.5|TEST-PC|20261216093000'}});
    assert.equal(response.status(),200);
    await page.goto(config.origin+'/ichacare911/help#context='+await response.text());
    await page.getByText('EMR 연계 완료',{exact:true}).waitFor();
    const select=page.locator('[name=department_id]');
    assert.equal(await select.locator('option').count(),2);
    assert.equal(await select.locator('option:checked').textContent(),'가상 마스터 NS01');
    assert.equal(await page.locator('[name=computer_name]').inputValue(),'');
    assert.equal(await page.locator('[name=equipment_ip]').inputValue(),'');
   }finally{config.helpPcMetadata=true;}
  });
  await t.test('public department search and separate login flows',async()=>{
   await page.goto(config.origin+'/ichacare911/help');await page.getByRole('button',{name:'수리신청 접수',exact:true}).waitFor();await page.getByLabel('부서명 검색').fill('NS01');assert.equal(await page.locator('[name=department_id] option').count(),2);
   await page.locator('[name=department_id]').selectOption({label:'가상 마스터 NS01'});
   await page.getByText('장비 상세정보 (선택)',{exact:true}).click();
   await page.getByLabel('PC명 (선택)',{exact:true}).fill('TEST-MANUAL-PC');
   await page.getByLabel('장비 IP (선택)',{exact:true}).fill('192.0.2.77');
   await page.getByLabel('신청자 이름 *',{exact:true}).fill('가상 외부 검수자');
   await page.getByLabel('내선번호 *',{exact:true}).fill('8750');
   await page.getByLabel('고장장비 실제 설치장소 *',{exact:true}).fill('가상 외부 검수 위치');
   await page.getByLabel('고장 및 요청내용 *',{exact:true}).fill('가상 일반 URL 신청');
   await page.getByRole('radio').first().check();
   await page.getByText('등록된 자가조치 가이드가 없습니다.').waitFor();
   await page.getByRole('button',{name:'수리신청 접수',exact:true}).click();
   await page.getByRole('heading',{name:'수리신청이 완료되었습니다.'}).waitFor();
   const manual=(await f.db.query("SELECT help_entry_channel,request_pc_snapshot FROM repair_requests WHERE symptom='가상 일반 URL 신청'")).rows[0];
   assert.equal(manual.help_entry_channel,'DIRECT_WEB');assert.equal(manual.request_pc_snapshot.computer_name,'TEST-MANUAL-PC');
 await page.getByRole('link',{name:'우리 부서 신청내역 조회',exact:true}).first().click();await page.getByRole('heading',{name:'부서 조회 전용 로그인',exact:true}).waitFor();await page.goto(config.origin+'/ichacare911/manager');await page.getByRole('heading',{name:'전산팀 · 관리자 로그인',exact:true}).waitFor();
  });
  await t.test('responsive layout, baseline captures, reset and keyboard equipment selection',async()=>{
   const capture=process.env.ONCARE_HELP_UI_CAPTURES;
   if(capture){
    await mkdir(capture,{recursive:true});
    const baseline=await readFile(new URL('../.netlify/help-department-link-production-artifact/public/help.js',import.meta.url));
    await page.route('**/help.js',route=>route.fulfill({contentType:'text/javascript; charset=utf-8',body:baseline}));
    for(const [width,height,label] of [[1366,768,'pc'],[390,844,'mobile']]){
     await page.setViewportSize({width,height});await page.goto(config.origin+'/ichacare911/help');
     await page.getByRole('button',{name:'수리 신청',exact:true}).waitFor();
     await page.screenshot({path:join(capture,'before-'+label+'.png'),fullPage:true});
    }
    await page.unroute('**/help.js');
   }
   for(const [width,height] of [[1920,1080],[1366,768],[1280,720],[768,1024],[390,844],[360,800]]){
    await page.setViewportSize({width,height});await page.goto(config.origin+'/ichacare911/help');
    await page.getByRole('radio').first().waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(width));
    if(capture)await page.screenshot({path:join(capture,'after-'+width+'.png'),fullPage:true});
   }
   const name=page.getByLabel('신청자 이름 *',{exact:true});
   await name.fill('가상 작성자');
   page.once('dialog',dialog=>dialog.dismiss());
   await page.getByRole('button',{name:'입력 초기화'}).click();assert.equal(await name.inputValue(),'가상 작성자');
   page.once('dialog',dialog=>dialog.accept());
   await page.getByRole('button',{name:'입력 초기화'}).click();assert.equal(await name.inputValue(),'');
   const radio=page.getByRole('radio').first();await radio.focus();await page.keyboard.press('Space');assert(await radio.isChecked());
   await page.getByText('등록된 자가조치 가이드가 없습니다.').waitFor();
  });
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();if(server)await new Promise(ok=>server.close(ok));await f.close();}
});
