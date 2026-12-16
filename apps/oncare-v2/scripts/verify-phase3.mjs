// 사용자가 승인한 전용 개발 DB에서만 명시 실행합니다. 실제 병원 정보는 넣지 않습니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {guardedDatabase} from './guard.mjs';
import {migrate} from '../src/migrations.mjs';
import {createApplication} from '../src/application.mjs';
import {client} from '../tests/helpers.mjs';
import {preparePhase3,phase3Scenarios} from '../tests/phase3-scenarios.mjs';
import {phase3Browser} from '../tests/phase3-browser.mjs';
if(!process.argv.includes('--allow-dev-verification'))throw new Error('명시적인 개발 검증 옵션이 필요합니다.');
const {db,config}=guardedDatabase();if(config.appEnv!=='LOCAL')throw new Error('이 검증은 LOCAL 개발 DB 전용입니다.');
const file=new URL('../.local/test-accounts.json',import.meta.url),profile=new URL('../.local/phase3-test-fixture.json',import.meta.url),credentials=JSON.parse(await readFile(file,'utf8'));
const f={db,config:{...config,origin:'http://127.0.0.1:4279',port:4279},credentials,browserTimeout:35000,screenshotDir:new URL('../.local/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')};f.application=createApplication(f);
test('실제 Neon 3단계 검증',async t=>{
 t.after(async()=>{await writeFile(file,JSON.stringify(credentials,null,2),{mode:0o600});if(f.phase3){const {admin,...saved}=f.phase3;await writeFile(profile,JSON.stringify(saved,null,2),{mode:0o600});await writeFile(new URL('../.local/phase3-test-accounts.json',import.meta.url),JSON.stringify(saved.accounts.map((a,i)=>({department:saved.depts[i].name,login_id:a.login_id,password:a.password})),null,2),{mode:0o600});}await db.close();});
 await t.test('선행 1~2단계 DB·로그인·마이그레이션 확인',async()=>{assert.equal((await db.query('SELECT current_database()=$1 ok',[process.env.DB_DATABASE_NAME])).rows[0].ok,true);const versions=(await db.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map(x=>x.version);assert.ok(versions.includes('003_repairs.sql'));const c=client(f);assert.equal((await c.login(credentials.find(x=>x.login_id==='test.admin'))).status,200);});
 await t.test('004 비파괴 적용·재실행',async()=>{await migrate(db,'LOCAL');assert.deepEqual(await migrate(db,'LOCAL'),[]);});
 if(process.argv.includes('--browser-only')){f.phase3=JSON.parse(await readFile(profile,'utf8'));f.phase3.admin=client(f);assert.equal((await f.phase3.admin.login(credentials.find(x=>x.login_id==='test.admin'))).status,200);}
 else{await preparePhase3(f);await phase3Scenarios(t,f);}
 if(!process.argv.includes('--api-only')&&process.env.ONCARE_BROWSER_MODULE)await phase3Browser(t,f);
});
