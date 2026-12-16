// 사용자가 확인한 개발 DB 전용입니다. 운영/자동 배포에서 실행하지 않습니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { createHash,randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { guardedDatabase } from './guard.mjs';
import { createApplication } from '../src/application.mjs';
import { createDatabase } from '../src/database.mjs';
import { createLocalServer } from '../src/server.mjs';
import { migrate } from '../src/migrations.mjs';
import { client } from '../tests/helpers.mjs';

if(!process.argv.includes('--allow-dev-verification'))throw new Error('명시적인 개발 검증 옵션이 필요합니다.');
const {config,db}=guardedDatabase();
if(config.appEnv!=='LOCAL')throw new Error('이 검증 스크립트는 LOCAL 전용 개발 DB만 지원합니다.');
const credentialFile=new URL('../.local/test-accounts.json',import.meta.url);
const accounts=JSON.parse(await readFile(credentialFile,'utf8'));
const names=['test.admin','test.tech1','test.tech2','test.ward','test.clinic','test.office'];
assert.ok(accounts.length===6&&accounts.every(a=>names.includes(a.login_id)),'지정된 가상6계정 초기화 파일이 필요합니다.');
const account=name=>accounts.find(a=>a.login_id===name);
const saveAccounts=()=>writeFile(credentialFile,JSON.stringify(accounts,null,2),{mode:0o600});
const localConfig={...config,origin:'http://127.0.0.1:4275',port:4275};
const application=createApplication({config:localConfig,db});
const context={config:localConfig,application};
const admin=client(context),tech=client(context),department=client(context),id=randomBytes(5).toString('hex').toUpperCase();
const owned=[];let browser,server,pages={};
async function sign(clientObject,name,change=true){const result=await clientObject.login(account(name),change);await saveAccounts();return result;}
async function register(kind,body){const result=await admin.request('/admin/'+kind,'POST',body);assert.equal(result.status,201);owned.push({kind,id:result.data.id});return result.data;}
function codeBody(kind,row){const data={code:row.code,name:row.name,sort_order:row.sort_order,active:row.active,notes:row.notes||''};if(kind==='departments')data.category=row.category;if(kind==='equipment-types')data.icon_id=row.icon_id;if(kind.endsWith('templates')){data.body=row.body;data.equipment_type_id=row.equipment_type_id;}return data;}
async function updateCode(kind,row,updates={}){const result=await admin.request(`/admin/${kind}/${row.id}`,'PATCH',{...codeBody(kind,row),...updates,expected_version:row.version});assert.equal(result.status,200);return result.data;}
async function browserLogin(page,name){const a=account(name);await page.goto(localConfig.origin);await page.getByLabel('로그인 아이디').fill(a.login_id);await page.getByLabel('비밀번호 *',{exact:true}).fill(a.password);await page.getByRole('button',{name:'로그인',exact:true}).click();}
async function showVerifiedDepartment(page){await page.getByRole('button',{name:'부서 관리',exact:true}).click();await page.getByRole('textbox',{name:'검색어'}).fill('QA_'+id);await page.getByRole('button',{name:'검색',exact:true}).click();await page.getByRole('cell',{name:'검증 전용 부서 수정',exact:true}).waitFor();}

await test('OnCare 전용 Neon 개발 DB 필수25시나리오',async t=>{
  let newDepartment,extraUser,equipment,work;
  t.after(async()=>{
    // 검증에서 직접 만든 행만 사용중지하고, 원본·원장·감사는 삭제하지 않습니다.
    for(const record of owned.reverse()){
      try{
        const list=await admin.request(`/admin/${record.kind}?q=${record.kind==='users'?'qa.'+id.toLowerCase():'QA_'+id}`);
        const row=list.data?.rows.find(r=>r.id===record.id);if(!row)continue;
        if(record.kind==='users')await admin.request('/admin/users/'+row.id,'PATCH',{login_id:row.login_id,display_name:row.display_name,user_type:row.user_type,department_id:row.department_id,active:false,expected_version:row.version});
        else await updateCode(record.kind,row,{active:false});
      }catch{process.exitCode=1;console.error('검증용 행의 사용중지 상태를 확인해야 합니다. 원본은 삭제하지 않았습니다.');}
    }
    await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await saveAccounts();await db.close();
  });
  await t.test('01 PostgreSQL 연결 성공',async()=>{assert.equal((await db.query('SELECT 1 AS ok')).rows[0].ok,1);assert.equal((await db.query('SELECT current_database()=$1 AS matches',[process.env.DB_DATABASE_NAME])).rows[0].matches,true);assert.equal((await db.query('SELECT name FROM app_environment')).rows[0].name,'LOCAL');});
  await t.test('02 DB 연결 실패 오류처리',async()=>{const broken=createDatabase({...localConfig,databaseUrl:'postgres://unused:unused@127.0.0.1:9/unused'});try{const app=createApplication({config:localConfig,db:broken});const r=await app.handle(new Request(localConfig.origin+'/api/v1/auth/me'));assert.equal(r.status,503);assert.ok(!(await r.text()).includes('postgres://'));}finally{await broken.close();}});
  await t.test('03 마이그레이션 정상 및 재실행',async()=>{assert.deepEqual(await migrate(db,'LOCAL'),[]);assert.equal(Number((await db.query('SELECT count(*) AS n FROM schema_migrations')).rows[0].n),2);});
  await t.test('04 초기코드 중복 생성 방지',async()=>{await db.transaction(async tx=>tx.exec(await readFile(new URL('../migrations/002_initial_codes.sql',import.meta.url),'utf8')));assert.equal(Number((await db.query('SELECT count(*) AS n FROM work_statuses')).rows[0].n),5);for(const [table,expected]of [['work_types',10],['equipment_types',12],['progress_codes',8]])assert.equal(Number((await db.query(`SELECT count(*) AS n FROM ${table} WHERE code NOT LIKE 'QA_%'`)).rows[0].n),expected);});
  await t.test('05 관리자 로그인',async()=>{assert.equal((await sign(admin,'test.admin')).status,200);assert.equal((await admin.request('/auth/me')).data.user.user_type,'ADMIN');});
  await t.test('06 수리팀 로그인',async()=>{assert.equal((await sign(tech,'test.tech1')).status,200);assert.equal((await tech.request('/auth/me')).data.user.user_type,'TECHNICIAN');});
  await t.test('07 부서 로그인·자동부서',async()=>{assert.equal((await sign(department,'test.ward')).status,200);assert.equal((await department.request('/auth/me')).data.user.department_name,'테스트 병동');});
  await t.test('08 실제 브라우저 역할별 메뉴',async()=>{
    assert.ok(process.env.ONCARE_BROWSER_MODULE,'실제 브라우저 모듈 설정이 필요합니다.');
    const {chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);browser=await chromium.launch({headless:true,channel:'msedge'});
    server=createLocalServer(application);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(4275,'127.0.0.1',resolve);});
    for(const [name,type]of [['test.admin','admin'],['test.tech1','tech'],['test.ward','department']]){
      const c=await browser.newContext({viewport:{width:1440,height:1000}}),p=await c.newPage();pages[type]=p;await browserLogin(p,name);
      if(type==='admin')await p.getByRole('heading',{name:'사용자 관리',exact:true}).waitFor();
      else if(type==='tech')await p.getByRole('heading',{name:'수리팀 공통 기반'}).waitFor();else await p.getByRole('heading',{name:'테스트 병동',exact:true}).waitFor();
      assert.equal(await p.getByRole('button',{name:'사용자 관리',exact:true}).count(),type==='admin'?1:0);
    }
  });
  await t.test('09 잘못된 암호 차단',async()=>{const c=client(context);await c.request('/auth/csrf');assert.equal((await c.request('/auth/login','POST',{login_id:'test.tech2',password:randomBytes(22).toString('base64url')})).status,401);});
  await t.test('10 로그인 실패 제한',async()=>{const c=client(context);await c.request('/auth/csrf');for(let i=0;i<config.maxFailures;i++)assert.equal((await c.request('/auth/login','POST',{login_id:'missing.'+id.toLowerCase(),password:'wrong'})).status,401);assert.equal((await c.request('/auth/login','POST',{login_id:'missing.'+id.toLowerCase(),password:'wrong'})).status,429);});
  await t.test('11 로그아웃 후 API 차단',async()=>{const c=client(context);await sign(c,'test.tech1');assert.equal((await c.request('/auth/logout','POST',{})).status,200);assert.equal((await c.request('/auth/me')).status,401);});
  await t.test('12 권한 없는 API 차단',async()=>{assert.equal((await tech.request('/admin/users')).status,403);assert.equal((await department.request('/admin/departments')).status,403);const rows=(await department.request('/reference/departments')).data.rows;assert.equal(rows.length,1);assert.equal(rows[0].code,'TEST_WARD');});
  await t.test('13 중지한 계정의 기존 세션 차단·재개',async()=>{const c=client(context);await sign(c,'test.tech2');let row=(await admin.request('/admin/users?q=test.tech2')).data.rows[0];let r=await admin.request('/admin/users/'+row.id,'PATCH',{login_id:row.login_id,display_name:row.display_name,user_type:row.user_type,department_id:row.department_id,active:false,expected_version:row.version});assert.equal(r.status,200);assert.equal((await c.request('/auth/me')).status,401);row=r.data;r=await admin.request('/admin/users/'+row.id,'PATCH',{login_id:row.login_id,display_name:row.display_name,user_type:row.user_type,department_id:row.department_id,active:true,expected_version:row.version});assert.equal(r.status,200);});
  await t.test('14 암호 변경·관리자 초기화·강제변경',async()=>{const c=client(context),a=account('test.tech2');await sign(c,a.login_id);const row=(await admin.request('/admin/users?q='+a.login_id)).data.rows[0];const password=randomBytes(24).toString('base64url');assert.equal((await admin.request('/admin/users/'+row.id+'/reset-password','POST',{password,expected_version:row.version})).status,200);assert.equal((await c.request('/auth/me')).status,401);a.password=password;await saveAccounts();assert.equal((await c.login(a,false)).data.user.must_change_password,true);assert.equal((await c.request('/reference/work-types')).error.code,'PASSWORD_CHANGE_REQUIRED');assert.equal((await c.login(a,true)).status,200);await saveAccounts();});
  await t.test('15 부서 등록·수정',async()=>{newDepartment=await register('departments',{code:'QA_'+id,name:'검증 전용 부서',category:'OTHER',sort_order:9999,active:true,notes:'개발 DB 검증용'});newDepartment=await updateCode('departments',newDepartment,{name:'검증 전용 부서 수정'});});
  await t.test('16 사용자 등록·수정',async()=>{const r=await admin.request('/admin/users','POST',{login_id:'qa.'+id.toLowerCase(),display_name:'검증 전용 사용자',user_type:'DEPARTMENT',department_id:newDepartment.id,active:true,password:randomBytes(24).toString('base64url')});assert.equal(r.status,201);extraUser=r.data;owned.push({kind:'users',id:extraUser.id});const edit=await admin.request('/admin/users/'+extraUser.id,'PATCH',{login_id:extraUser.login_id,display_name:'검증 전용 사용자 수정',user_type:'DEPARTMENT',department_id:newDepartment.id,active:true,expected_version:extraUser.version});assert.equal(edit.status,200);extraUser=edit.data;});
  await t.test('17 장비구분 등록·수정',async()=>{equipment=await register('equipment-types',{code:'QA_'+id,name:'검증 전용 장비',icon_id:'device',sort_order:9999,active:true,notes:''});equipment=await updateCode('equipment-types',equipment,{name:'검증 전용 장비 수정'});});
  await t.test('18 업무구분 등록·수정',async()=>{work=await register('work-types',{code:'QA_'+id,name:'검증 전용 업무',sort_order:9999,active:true,notes:''});work=await updateCode('work-types',work,{name:'검증 전용 업무 수정'});});
  await t.test('19 장애·처리 문구 등록',async()=>{for(const kind of ['symptom-templates','resolution-templates'])await register(kind,{code:'QA_'+id,name:'검증 전용 문구',body:'가상 장비의 검증용 문구',equipment_type_id:equipment.id,sort_order:9999,active:true,notes:''});});
  await t.test('20 코드 사용중지',async()=>{equipment=await updateCode('equipment-types',equipment,{active:false});assert.ok(!(await tech.request('/reference/equipment-types?q=QA_'+id)).data.rows.some(r=>r.id===equipment.id));});
  await t.test('21 서로 다른 브라우저에서 같은 Neon 데이터 조회',async()=>{const second=await browser.newContext(),p=await second.newPage();pages.second=p;await browserLogin(p,'test.admin');for(const page of [pages.admin,p])await showVerifiedDepartment(page);});
  await t.test('22 새로고침·재접속 데이터 유지',async()=>{const p=pages.second;await p.reload();await showVerifiedDepartment(p);await p.getByRole('button',{name:'로그아웃',exact:true}).click();await browserLogin(p,'test.admin');await showVerifiedDepartment(p);});
  await t.test('23 PC·모바일 실화면',async()=>{await mkdir(new URL('../.local/',import.meta.url),{recursive:true});await pages.admin.screenshot({path:fileURLToPath(new URL('../.local/neon-admin-pc.png',import.meta.url))});await pages.department.setViewportSize({width:390,height:844});assert.ok(await pages.department.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await pages.department.screenshot({path:fileURLToPath(new URL('../.local/neon-department-mobile.png',import.meta.url))});await pages.admin.setViewportSize({width:390,height:844});assert.ok(await pages.admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await pages.admin.screenshot({path:fileURLToPath(new URL('../.local/neon-admin-mobile.png',import.meta.url))});});
  await t.test('24 기존 소스·운영 설정 보호',async()=>{const manifest=JSON.parse(await readFile(new URL('../.local/v1-baseline.json',import.meta.url),'utf8'));assert.equal(manifest.length,58);for(const item of manifest){const bytes=await readFile(new URL('../../../'+item.path,import.meta.url));assert.equal(createHash('sha256').update(bytes).digest('hex').toUpperCase(),item.sha256);}});
  await t.test('25 프런트 비밀정보·Git 제외 규칙 검사',async()=>{for(const file of ['index.html','app.js','style.css']){const text=await readFile(new URL('../public/'+file,import.meta.url),'utf8');assert.ok(!text.includes(config.secret));assert.ok(!text.includes(config.databaseUrl));for(const a of accounts)assert.ok(!text.includes(a.password));}const ignore=await readFile(new URL('../.gitignore',import.meta.url),'utf8');assert.ok(ignore.includes('.env'));assert.ok(ignore.includes('.local/'));assert.ok(!/localStorage/.test(await readFile(new URL('../public/app.js',import.meta.url),'utf8')));});
});
