import test from 'node:test';import {fixture} from './helpers.mjs';import {phase4Browser} from './phase4-browser.mjs';const run=process.env.ONCARE_BROWSER_MODULE?test:test.skip;
run('4단계 실제 Edge 알림·다중탭·연결·권한',async t=>{const f=await fixture({port:4282});f.screenshotDir=new URL('../.local/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');t.after(()=>f.close());await phase4Browser(t,f);});
