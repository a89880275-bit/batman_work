import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {weeklyFixture} from './weekly-report-fixture.mjs';
import {worksheetFrom} from './weekly-report-test-helpers.mjs';
import {client} from './helpers.mjs';
import {createLocalServer} from '../src/server.mjs';
import {clickWorkspaceMenu} from './clinical-navigation.mjs';

test('weekly report Edge navigation, snapshot Excel and portrait A4 print',async t=>{
  const f=await weeklyFixture(),server=createLocalServer(f.application);
  const output=fileURLToPath(new URL('../.local/weekly-report/',import.meta.url));
  await mkdir(output,{recursive:true});
  let browser;
  try{
    const account=f.credentials.find(item=>item.user_type==='ADMIN');
    await client(f).login(account);
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(f.config.port,'127.0.0.1',resolve);});
    const {chromium}=createRequire(import.meta.url)(process.env.ONCARE_BROWSER_MODULE);
    browser=await chromium.launch({headless:true,channel:'msedge'});
    const page=await browser.newPage({viewport:{width:1440,height:1080},acceptDownloads:true});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(f.config.origin+'/ichacare911/manager');
    await page.locator('[name=login_id]').fill(account.login_id);
    await page.locator('[name=password]').fill(account.password);
    await page.getByRole('button',{name:'로그인',exact:true}).click();
    await clickWorkspaceMenu(page,'주간 업무보고');
    await page.locator('.weekly-period').waitFor();
    assert.equal(await page.locator('.weekly-period .weekly-status-note').count(),1);
    assert.equal(await page.locator('.weekly-output').evaluate(e=>[...e.childNodes].some(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()==='null')),false);

    const choose=async value=>{
      const response=page.waitForResponse(r=>r.url().includes('/api/v1/reports/weekly-work?date='+value));
      await page.getByLabel('기준일',{exact:true}).fill(value);
      assert.equal((await response).status(),200);
    };
    await t.test('whole-week navigation and previous/current shortcuts',async()=>{
      await choose('2026-12-17');
      await page.getByText('2026-12-14 ~ 2026-12-19',{exact:true}).waitFor();
      await page.getByRole('button',{name:'전주',exact:true}).click();
      await page.getByText('2026-12-07 ~ 2026-12-12',{exact:true}).waitFor();
      await page.getByRole('button',{name:'차주',exact:true}).click();
      await page.getByText('2026-12-14 ~ 2026-12-19',{exact:true}).waitFor();
      for(const [label,key] of [['이번 주','current'],['지난 주','previous']]){
        const response=page.waitForResponse(r=>r.url().endsWith('/reports/weekly-work?week='+key));
        await page.getByRole('button',{name:label,exact:true}).click();
        const data=(await (await response).json()).data;
        await page.getByText(data.period.start+' ~ '+data.period.end,{exact:true}).waitFor();
        assert.equal(await page.getByText('진행 중인 주간보고',{exact:true}).count(),Number(data.period.inProgress));
      }
      await choose('2026-12-17');
    });

    await t.test('KPI, tabulation and both charts match; Excel uses the displayed snapshot',async()=>{
      const expected=['3','3','2','2','2','3'];
      assert.deepEqual(await page.locator('.weekly-kpi dd').allTextContents(),['15','7','8','46.7%']);
      assert.deepEqual(await page.locator('.weekly-table tfoot td').allTextContents(),[...expected,'15','7','8']);
      assert.deepEqual(await page.locator('.weekly-bars.daily .weekly-bar-value').allTextContents(),expected);
      const bars=(await page.locator('.weekly-bars.equipment .weekly-bar-value').allTextContents()).map(Number);
      assert.deepEqual(bars,[...bars].sort((a,b)=>b-a));assert.equal(bars.reduce((a,b)=>a+b,0),15);
      const downloading=page.waitForEvent('download');
      await page.getByRole('button',{name:'엑셀 다운로드'}).click();
      const download=await downloading;
      assert.equal(download.suggestedFilename(),'OnCare_주간업무보고_20261214_20261219.xlsx');
      const path=join(output,download.suggestedFilename());
      await download.saveAs(path);
      assert.match(worksheetFrom((await readFile(path)).toString('base64')),/<c r="B5" s="0"><v>15<\/v><\/c>/);
      await page.screenshot({path:join(output,'weekly-manager-desktop.png'),fullPage:true});
      await page.setViewportSize({width:390,height:844});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(output,'weekly-manager-mobile.png'),fullPage:true});
    });

    await t.test('both print controls and output chrome exclusions',async()=>{
      await page.setViewportSize({width:1440,height:1080});
      await page.evaluate(()=>{window.print=()=>{window.printCalls=(window.printCalls||0)+1;};});
      await page.getByRole('button',{name:'인쇄',exact:true}).click();
      await page.getByRole('button',{name:'PDF 저장',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.printCalls),2);
      await page.emulateMedia({media:'print'});
      assert(await page.locator('.sidebar').isHidden());
      assert(await page.locator('.topbar').isHidden());
      assert(await page.getByRole('button',{name:'엑셀 다운로드'}).isHidden());
      await page.getByRole('heading',{name:'장비별 업무 발생현황',exact:true}).waitFor();
      const options={preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false};
      const pageCount=pdf=>Array.from(pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)).length;
      const standard=await page.pdf({...options,path:join(output,'weekly-a4-portrait.pdf')});
      assert.equal(pageCount(standard),1); // Portrait report includes department statistics.
      const media=standard.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/);assert(media);assert(Number(media[1])<Number(media[2]));
      assert.equal(await page.locator('.weekly-departments tbody td').first().innerText(),'15');
      await page.emulateMedia({media:'screen'});
      await f.db.query(`INSERT INTO equipment_types(code,name,sort_order)
        SELECT 'PRINT_'||i,'가상 분류 '||i,1000+i FROM generate_series(1,42) i`);
      const refreshed=page.waitForResponse(r=>r.url().includes('/api/v1/reports/weekly-work?date=2026-12-14'));
      await page.getByRole('button',{name:'조회',exact:true}).click();
      await refreshed;
      await page.getByText('가상 분류 42',{exact:true}).first().waitFor();
      await page.emulateMedia({media:'print'});
      const expanded=await page.pdf({...options,path:join(output,'weekly-a4-many-equipment.pdf')});
      assert(pageCount(expanded)>1);
    });
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    if(server.listening)await new Promise(resolve=>server.close(resolve));
    await f.close();
  }
});
