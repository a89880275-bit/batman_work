import test from 'node:test';
import { fixture } from './helpers.mjs';
import { phase2Scenarios } from './phase2-scenarios.mjs';
test('2단계 SQL/API 필수 40 시나리오',async t=>{const f=await fixture();t.after(()=>f.close());await phase2Scenarios(t,f);});
