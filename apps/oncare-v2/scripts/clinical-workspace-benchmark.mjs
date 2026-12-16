// Compare identical synthetic data with before-snapshot static UI vs current UI.
import http from 'node:http';import {readFile,writeFile} from 'node:fs/promises';import {createRequire} from 'node:module';
import {clinicalFixture} from '../tests/clinical-fixture.mjs';import {createLocalServer} from '../src/server.mjs';
const f=await clinicalFixture(4503),fallback=createLocalServer(f.application);let mode='before',browser;
const snapshot=new URL('../.local/clinical-workspace/baseline/public/',import.meta.url),out=new URL('../.local/clinical-workspace/',import.meta.url);
const server=http.createServer(async(req,res)=>{
 const p=new URL(req.url,f.config.origin).pathname;let name;
 if(mode==='before'){
  if(['/','/ichacare911/manager'].includes(p))name='index.html';else if(/^\/[\w-]+\.(?:js|css)$/.test(p))name=p.slice(1);
  if(name){try{const body=await readFile(new URL(name,snapshot));res.writeHead(200,{'content-type':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html','cache-control':'no-store','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'"});res.end(body);return;}catch{}}
 }
 fallback.emit('request',req,res);
});await new Promise(ok=>server.listen(4503,'127.0.0.1',ok));
try{const{chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);browser=await chromium.launch({headless:true,channel:'msedge'});const records=[];
 for(const value of['before','after']){mode=value;for(let i=0;i<3;i++){const context=await browser.newContext({viewport:{width:1366,height:768}}),page=await context.newPage();await page.goto(f.config.origin+'/ichacare911/manager');await page.getByLabel('로그인 아이디').fill(f.previewAccount.login_id);await page.getByLabel('비밀번호 *',{exact:true}).fill(f.previewAccount.password);let calls=0;page.on('request',r=>{if(r.url().includes('/api/v1/')&&!r.url().includes('/notifications/'))calls++;});const begin=performance.now();await page.getByRole('button',{name:'로그인',exact:true}).click();await page.locator('.repair-table tbody tr').first().waitFor();records.push({version:value,login_to_list_ms:Math.round(performance.now()-begin),non_notification_api_calls:calls});await context.close();}}
 await writeFile(new URL('performance.json',out),JSON.stringify(records,null,2));console.log(JSON.stringify(records));
}finally{await browser?.close();await new Promise(ok=>server.close(ok));await f.close();}
