import test from 'node:test';
import { fixture } from './helpers.mjs';
import { phase2Browser } from './phase2-browser.mjs';
const browserTest=process.env.ONCARE_BROWSER_MODULE?test:test.skip;
browserTest('2단계 실제 Edge PC·모바일 조작',async t=>{const f=await fixture({port:4276});t.after(()=>f.close());f.screenshotDir=new URL('../.local/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');await phase2Browser(t,f);});
