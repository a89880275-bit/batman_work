import test from 'node:test';
import {fixture} from './helpers.mjs';
import {phase3Browser} from './phase3-browser.mjs';
const browserTest=process.env.ONCARE_BROWSER_MODULE?test:test.skip;
browserTest('3단계 실제 Edge PC·모바일',async t=>{const f=await fixture({port:4278});f.screenshotDir=new URL('../.local/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');t.after(()=>f.close());await phase3Browser(t,f);});
