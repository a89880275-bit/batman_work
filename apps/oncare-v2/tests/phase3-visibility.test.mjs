import test from 'node:test';import {fixture} from './helpers.mjs';import {visibilityScenarios} from './phase3-visibility.mjs';
test('3단계 공개 진행정보 보안 경계',async t=>{const f=await fixture({port:4281});t.after(()=>f.close());await visibilityScenarios(t,f);});
