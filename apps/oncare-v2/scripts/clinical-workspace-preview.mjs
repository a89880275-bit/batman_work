import {clinicalFixture} from '../tests/clinical-fixture.mjs';
import {createLocalServer} from '../src/server.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const mode=process.argv[2];if(!['--before','--serve'].includes(mode))throw Error('Use --before or --serve. Synthetic data only.');
const f=await clinicalFixture(4501),server=createLocalServer(f.application);await new Promise((ok,no)=>{server.once('error',no);server.listen(4501,'127.0.0.1',ok);});
const out=new URL('../.local/clinical-workspace/',import.meta.url);await mkdir(out,{recursive:true});
if(mode==='--serve'){
 console.log('SYNTHETIC MEMORY DB ONLY: http://127.0.0.1:4501/ichacare911/manager');
 console.log('Demo login: test.admin / ClinicalPreview2026! (local synthetic fixture only)');
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(async()=>{await f.close();process.exit(0);}));
}else{
 let browser;try{
  const {chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);browser=await chromium.launch({headless:true,channel:'msedge'});const page=await browser.newPage();await page.goto(f.config.origin+'/ichacare911/manager');await page.getByLabel('로그인 아이디').fill(f.previewAccount.login_id);await page.getByLabel('비밀번호 *',{exact:true}).fill(f.previewAccount.password);await page.getByRole('button',{name:'로그인',exact:true}).click();await page.locator('.repair-table tbody tr').first().waitFor();
  const metrics=[];for(const [w,h]of[[1920,1080],[1366,768]]){await page.setViewportSize({width:w,height:h});await page.screenshot({path:new URL(`before-${w}.png`,out).pathname.replace(/^\/([A-Za-z]:)/,'$1')});metrics.push(await page.evaluate(()=>({width:innerWidth,height:innerHeight,visibleRows:[...document.querySelectorAll('.repair-table tbody tr')].filter(r=>{const b=r.getBoundingClientRect();return b.top>=0&&b.bottom<=innerHeight;}).length,tableTop:document.querySelector('.repair-table').getBoundingClientRect().top})));}
  await writeFile(new URL('before-metrics.json',out),JSON.stringify(metrics,null,2));console.log(JSON.stringify(metrics));
 }finally{await browser?.close();await new Promise(ok=>server.close(ok));await f.close();}
}
