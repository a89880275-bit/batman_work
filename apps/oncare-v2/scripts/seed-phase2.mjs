// 개발자 명시 실행만 허용합니다. 앱 시작/운영 배포에서 호출하지 않습니다.
import { readFile,writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { guardedDatabase } from './guard.mjs';
import { createApplication } from '../src/application.mjs';
import { client } from '../tests/helpers.mjs';
if(!process.argv.includes('--allow-test-seed'))throw new Error('가상 데이터 초기화 옵션이 필요합니다.');
const {db,config}=guardedDatabase();
try{
 const accounts=JSON.parse(await readFile(new URL('../.local/test-accounts.json',import.meta.url),'utf8'));
 const actor=accounts.find(x=>x.login_id==='test.tech1');if(!actor)throw new Error('가상 수리팀 계정이 필요합니다.');
 const c=client({config,application:createApplication({config,db})}),login=await c.login(actor,false);if(login.status!==200||login.data.user.must_change_password)throw new Error('개발 수리팀 로그인 확인이 필요합니다.');
 const planFile=new URL('../.local/phase2-demo-plan.json',import.meta.url);let plan;
 try{plan=JSON.parse(await readFile(planFile,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;
  const departments=(await c.request('/reference/departments')).data.rows,work=(await c.request('/reference/work-types')).data.rows,equipment=(await c.request('/reference/equipment-types')).data.rows,progress=(await c.request('/reference/progress-codes')).data.rows;
  plan=[['PC','WAITING_PARTS','가상 부품 입고 대기'],['MONITOR','EXTERNAL_REPAIR','가상 외부 업체 수리 대기'],['BARCODE_PRINTER','WAITING_DELIVERY','가상 수리 후 전달 대기']].map(([eq,pr,text],i)=>({start_id:randomUUID(),body:{command_id:randomUUID(),request_source:'PHONE',department_id:departments[i%departments.length].id,work_type_id:work.find(x=>x.code==='01').id,equipment_type_id:equipment.find(x=>x.code===eq).id,detail_status_id:progress.find(x=>x.code===pr).id,assigned_user_id:login.data.user.id,requested_at:new Date(Date.now()-(i+2)*86400000).toISOString(),symptom:'[2단계 가상 예제] '+text,remarks:'사용자 확인용 가상 데이터 — 실제 병원 업무 아님'}}));
  await writeFile(planFile,JSON.stringify(plan,null,2),{flag:'wx',mode:0o600});
 }
 for(const item of plan){const created=await c.request('/repairs','POST',item.body);if(created.status!==201)throw new Error('가상 업무 등록 실패');const started=await c.request('/repairs/'+created.data.id+'/start','POST',{command_id:item.start_id,expected_version:created.data.version});if(started.status!==200)throw new Error('가상 업무 상태 저장 실패');}
 console.log(JSON.stringify({demo_scenarios:plan.length,idempotent:true,production_seed:false}));
}catch{console.error('가상 데이터 등록을 완료하지 못했습니다. 개발 환경과 계정을 확인하세요. 비밀값은 출력하지 않습니다.');process.exitCode=1;}
finally{await db.close();}
