// 명시적으로 승인한 개발 DB에 가상 업무를 등록하여 검증합니다. 운영 실행은 금지합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { guardedDatabase } from './guard.mjs';
import { createApplication } from '../src/application.mjs';
import { migrate } from '../src/migrations.mjs';
import { client } from '../tests/helpers.mjs';
import { phase2Scenarios } from '../tests/phase2-scenarios.mjs';
import { phase2Browser } from '../tests/phase2-browser.mjs';
if(!process.argv.includes('--allow-dev-verification'))throw new Error('개발검증 옵션이 필요합니다.');
const {db,config}=guardedDatabase();if(config.appEnv!=='LOCAL')throw new Error('LOCAL 개발 DB만 지원합니다.');
const file=new URL('../.local/test-accounts.json',import.meta.url),credentials=JSON.parse(await readFile(file,'utf8'));
const f={db,credentials,config:{...config,origin:'http://127.0.0.1:4277',port:4277},screenshotDir:new URL('../.local/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')};
f.browserTimeout=30000;
f.application=createApplication(f);f.saveExport=bytes=>writeFile(new URL('../.local/phase2-api-export.xlsx',import.meta.url),bytes);
test('실제 Neon 2단계 검증',async t=>{
 t.after(async()=>{await writeFile(file,JSON.stringify(credentials,null,2),{mode:0o600});await db.close();});
 await t.test('1단계 선행 DB·인증·기초정보 확인',async()=>{
  const names=(await db.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map(x=>x.version);assert.ok(names.includes('001_foundation.sql')&&names.includes('002_initial_codes.sql'));
  assert.equal((await db.query('SELECT current_database()=$1 ok',[process.env.DB_DATABASE_NAME])).rows[0].ok,true);
  for(const name of ['test.admin','test.tech1']){const c=client(f);assert.equal((await c.login(credentials.find(a=>a.login_id===name))).status,200);for(const kind of ['departments','work-types','equipment-types','symptom-templates','resolution-templates'])assert.ok((await c.request('/reference/'+kind)).data.rows.length);}
 });
 await t.test('003 비파괴 마이그레이션·재실행',async()=>{await migrate(db,'LOCAL');assert.deepEqual(await migrate(db,'LOCAL'),[]);});
 if(!process.argv.includes('--browser-only'))await phase2Scenarios(t,f);
 if(process.env.ONCARE_BROWSER_MODULE)await phase2Browser(t,f);
});
