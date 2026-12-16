import test from 'node:test';import {fixture} from './helpers.mjs';import {phase5Browser} from './phase5-browser.mjs';
test('5단계 Edge 실제 PC·모바일 업무흐름',async t=>{const f=await fixture({port:4284});f.screenshotDir=new URL('../.local/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');t.after(()=>f.close());await phase5Browser(t,f);});
