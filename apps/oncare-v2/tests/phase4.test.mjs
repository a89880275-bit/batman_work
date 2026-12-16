import test from 'node:test';import {fixture} from './helpers.mjs';import {phase4Scenarios} from './phase4-scenarios.mjs';
test('4단계 알림 54개 API·SQL 시나리오',async t=>{const f=await fixture();t.after(async()=>{await f.phase4?.restore?.();await f.close();});await phase4Scenarios(t,f);});
