import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {client} from './helpers.mjs';
import {preparePhase3} from './phase3-scenarios.mjs';
import {createLocalServer} from '../src/server.mjs';
export async function visibilityScenarios(t,f){const x=f.phase3||await preparePhase3(f),a=client(f),staff=client(f),admin=x.admin;
 assert.equal((await a.login(x.accounts[0])).status,200);assert.equal((await staff.login(f.credentials.find(x=>x.login_id==='test.tech1'))).status,200);
 const ask=async(c,p,m='GET',b,status=200)=>{const r=await c.request(p,m,b);assert.equal(r.status,status,JSON.stringify(r.error));return r.data;};let code,repair;
 const payload=row=>({code:row.code,name:row.name,sort_order:row.sort_order,active:row.active,portal_visible:row.portal_visible,notes:row.notes,expected_version:row.version});
 await t.test('공개 진행코드 기본 비공개·부서 내부 마스터 차단',async()=>{
  code=await ask(admin,'/admin/progress-codes','POST',{code:'P3_PUBLIC_'+randomBytes(4).toString('hex').toUpperCase(),name:'가상 현장 안내 상태',sort_order:900,active:true,notes:'3단계 공개 경계 검증'},201);assert.equal(code.portal_visible,false);
  const g=x.guides[0],l=await ask(a,'/portal/selfcare-results','POST',{command_id:randomUUID(),equipment_type_id:g.equipment_type_id,guide_id:g.id,guide_version:g.version,result:'UNRESOLVED'},201);
  repair=await ask(a,'/portal/repairs','POST',{command_id:randomUUID(),selfcare_log_id:l.id,equipment_type_id:g.equipment_type_id,requester_name:'가상 공개 검증',equipment_location:'가상 위치',symptom:'가상 세부 안내 경계'},201);
  const id=(await ask(staff,'/auth/me')).user.id;repair=await ask(staff,`/repairs/${repair.id}/accept`,'POST',{command_id:randomUUID(),expected_version:repair.version,assigned_user_id:id});repair=await ask(staff,'/repairs/'+repair.id,'PATCH',{command_id:randomUUID(),expected_version:repair.version,detail_status_id:code.id});
  assert.equal((await ask(a,'/portal/repairs/'+repair.id)).public_detail_status,null);for(const kind of ['progress-codes','resolution-templates','work-types'])await ask(a,'/reference/'+kind,'GET',undefined,403);
 });
 await t.test('관리자 선택 공개·중지 후 숨김·내부 이력 보존',async()=>{code=await ask(admin,'/admin/progress-codes/'+code.id,'PATCH',{...payload(code),portal_visible:true});assert.equal((await ask(a,'/portal/repairs/'+repair.id)).public_detail_status,code.name);code=await ask(admin,'/admin/progress-codes/'+code.id,'PATCH',{...payload(code),active:false});assert.equal((await ask(a,'/portal/repairs/'+repair.id)).public_detail_status,null);assert.equal((await ask(staff,'/repairs/'+repair.id)).detail_status_id,code.id);});
 if(process.env.ONCARE_BROWSER_MODULE)await t.test('실제 관리자 공개 체크박스 조회·저장',async()=>{const require=createRequire(import.meta.url),{chromium}=require(process.env.ONCARE_BROWSER_MODULE),server=createLocalServer(f.application);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(f.config.port,'127.0.0.1',resolve);});const browser=await chromium.launch({headless:true,channel:'msedge'});
  try{const context=await browser.newContext();context.setDefaultTimeout(f.browserTimeout||10000);const page=await context.newPage(),account=f.credentials.find(x=>x.login_id==='test.admin');await page.goto(f.config.origin);await page.getByLabel('로그인 아이디').fill(account.login_id);await page.getByLabel('비밀번호 *',{exact:true}).fill(account.password);await page.getByRole('button',{name:'로그인',exact:true}).click();await page.getByRole('button',{name:'세부 진행상태',exact:true}).click();await page.getByRole('textbox',{name:'검색어',exact:true}).fill(code.code);await page.getByRole('button',{name:'검색',exact:true}).click();await page.getByRole('row').filter({has:page.getByRole('cell',{name:code.code,exact:true})}).getByRole('button',{name:'수정',exact:true}).click();const check=page.getByLabel('현장 공개 가능한 세부 진행상태',{exact:true});assert.ok(await check.isChecked());await check.uncheck();await page.locator('#editor').getByRole('button',{name:'저장',exact:true}).click();await page.locator('#editor').waitFor({state:'hidden'});assert.equal((await f.db.query('SELECT portal_visible FROM progress_codes WHERE id=$1',[code.id])).rows[0].portal_visible,false);
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
 });
}
