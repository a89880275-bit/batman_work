import test from 'node:test';import {fixture} from './helpers.mjs';import {phase5Scenarios} from './phase5-scenarios.mjs';
test('5단계 장비관리 55개 API·SQL 시나리오',async t=>{const f=await fixture();t.after(()=>f.close());await phase5Scenarios(t,f);});
