// UI-only synthetic fixture. No .env or external database.
import {fixture,client} from './helpers.mjs';
import {randomUUID} from 'node:crypto';
export async function clinicalFixture(port=4501){
 const f=await fixture({port});const account=f.credentials.find(c=>c.user_type==='ADMIN'),c=client(f);await c.login(account);
 const password='ClinicalPreview2026!';const changed=await c.request('/auth/change-password','POST',{current_password:account.password,new_password:password});if(changed.status!==200)throw Error('Synthetic preview account setup failed');account.password=password;
 const refs=(await c.request('/repairs/references')).data,departments=(await c.request('/reference/departments')).data.rows,equipment=(await c.request('/reference/equipment-types')).data.rows,work=(await c.request('/reference/work-types')).data.rows;
 const user=refs.users.find(u=>u.id===changed.data.user.id)||refs.users[0];
 const symptoms=['프린터 용지 걸림 및 출력 상태 확인','진료실 PC 화면이 켜지지 않음','바코드 스캐너 인식 불량','네트워크 연결 및 업무용 프로그램 점검','모니터 깜박임과 케이블 접촉 점검','업무용 PC 입력장치 교체 요청'];
 for(let i=0;i<36;i++){
  const completed=i%4===0,days=i%9===0?9:i%7===0?3:0,time=new Date(Date.now()-days*86400000-(i+1)*180000).toISOString();
  const body={command_id:randomUUID(),request_source:i%3?'PHONE':'DIRECT',department_id:departments[i%departments.length].id,work_type_id:work.find(w=>w.code==='01').id,equipment_type_id:equipment[i%equipment.length].id,assigned_user_id:user.id,requested_at:time,symptom: '가상 · '+symptoms[i%symptoms.length],requester_name:'가상 담당자',equipment_location:'가상 검수구역 '+(i%5+1),model_name:i%2?'테스트 업무용 장비':'',resolution:completed?'가상 · 연결 점검 후 정상 동작 확인':''};
  if(completed)Object.assign(body,{completed_at:new Date(Date.parse(time)+60000).toISOString(),completed_by:user.id});
  const r=await c.request(completed?'/repairs/quick-complete':'/repairs','POST',body);if(r.status!==201)throw Error('Synthetic repair fixture failed');
  if(i%8===1)await f.db.query("UPDATE repair_requests SET status='IN_PROGRESS',started_at=now() WHERE id=$1",[r.data.id]);
  if(i===2||i===6)await f.db.query("UPDATE repair_requests SET request_source='WEB',status='REQUESTED',accepted_at=NULL,assigned_user_id=NULL,urgent=$2 WHERE id=$1",[r.data.id,i===2]);
 }
 await f.db.query('UPDATE notification_preferences SET popup_enabled=false,sound_enabled=false');
 f.previewAccount={login_id:account.login_id,password};return f;
}
