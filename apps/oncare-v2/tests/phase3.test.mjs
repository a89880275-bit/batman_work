import test from 'node:test';
import {fixture} from './helpers.mjs';
import {phase3Scenarios} from './phase3-scenarios.mjs';
test('3단계 현장·가이드 50개 시나리오',async t=>{const f=await fixture();t.after(()=>f.close());await phase3Scenarios(t,f);});
