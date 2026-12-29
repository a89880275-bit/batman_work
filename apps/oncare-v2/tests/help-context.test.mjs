import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {fixture,client} from './helpers.mjs';import {createApplication} from '../src/application.mjs';import {parseDeptInfo} from '../src/help-context.mjs';import {helpRateIdentity} from '../src/help-network.mjs';
test('HELP plain key contract, anonymous submission and existing authentication isolation',async t=>{
 const f=await fixture();t.after(()=>f.close());const config={...f.config,helpEnabled:true,helpPcMetadata:true};f.application=createApplication({config,db:f.db});
 const departments=(await f.db.query('SELECT id,code,name FROM departments WHERE active ORDER BY code')).rows;const d=departments[0],d2=departments[1];const eq=(await f.db.query('SELECT id FROM equipment_types WHERE active ORDER BY code')).rows[0];
 await f.db.query('UPDATE departments SET external_help_allowed=true WHERE id=$1',[d.id]);
 const info=`${d.code}|untrusted name|192.0.2.10|FAKE-PC|2026-12-16 09:30:00\r\n${d2.code}|untrusted older|192.0.2.10|FAKE-PC|20261215093000\r\n${d.code}|old|192.0.2.10|OLD-PC|20261214093000\r\nUNKNOWN|unknown|192.0.2.10|FAKE-PC|20261216083000`;
 const jar=new Map();let csrf;
 async function request(path,method='GET',body,{ip='192.0.2.10',headers={},raw=false}={}){
  const h=new Headers({cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),'content-type':'application/json; charset=utf-8',accept:'text/plain','x-oncare-surface':'help',origin:config.origin,...headers});if(csrf)h.set('x-csrf-token',csrf);
  const r=await f.application.handle(new Request(config.origin+'/api/v1'+path,{method,headers:h,...(body===undefined?{}:{body:raw?body:JSON.stringify(body)})}),{clientIp:ip});
  for(const s of r.headers.getSetCookie()){const pair=s.split(';')[0],at=pair.indexOf('=');jar.set(pair.slice(0,at),pair.slice(at+1));}
  const text=await r.text();let json;try{json=JSON.parse(text);}catch{}if(json?.data?.csrf_token)csrf=json.data.csrf_token;return{status:r.status,text,data:json?.data,error:json?.error,headers:r.headers};
 }
 let key,log,formBody;
 await t.test('parser recent order, strict calendar, CRLF and duplicate handling',()=>{
  const rows=parseDeptInfo({deptInfo:info});assert.equal(rows.length,3);assert.equal(rows[0].pc.computer_name,'FAKE-PC');
  for(const value of ['',info.replace('2026-12-16','2026-02-30'),info.replace('192.0.2.10','not-ip'),info+'\r\nbad',info.replace('FAKE-PC','BAD\u0000PC')])assert.throws(()=>parseDeptInfo({deptInfo:value}));
  assert.throws(()=>parseDeptInfo({deptInfo:info,auth_method:'EMR_VERIFIED'}));
 });
 await t.test('public bootstrap provides only opted-in department IDs and names',async()=>{
  for(const ip of ['198.51.100.1',null,'2001:db8::1']){
   const result=await request('/help/bootstrap','GET',undefined,{ip,headers:{'x-forwarded-for':'192.0.2.10'}});
   assert.equal(result.status,200);
   assert.deepEqual(result.data.departments,[{id:d.id,name:d.name}]);
  }
  assert.equal(helpRateIdentity({clientIp:'::ffff:192.0.2.1'}),'192.0.2.1');
  assert.equal(helpRateIdentity({}),'unknown');
 });
 await t.test('exact HTTP200 plain43, no cookies/session, only hash retained',async()=>{
  const before=Number((await f.db.query('SELECT count(*) n FROM auth_sessions')).rows[0].n),r=await request('/help/context','POST',{deptInfo:info});assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/^text\/plain/);assert.match(r.text,/^[A-Za-z0-9_-]{43}$/);assert(!r.headers.get('set-cookie'));key=r.text;
  assert.equal(Number((await f.db.query('SELECT count(*) n FROM auth_sessions')).rows[0].n),before);const row=(await f.db.query('SELECT *,extract(epoch FROM expires_at-created_at) ttl FROM help_contexts')).rows[0];assert.equal(Number(row.ttl),60);assert(!JSON.stringify(row).includes(key));assert(!JSON.stringify(row.context).includes('untrusted name'));assert(!JSON.stringify(row.context).includes('OLD-PC'));assert.equal(Number((await f.db.query("SELECT count(*) n FROM departments WHERE code='UNKNOWN'")).rows[0].n),0);
 });
 await t.test('bad input 400 plain, malformed UTF8 and JSON rejected',async()=>{
  for(const body of ['{',JSON.stringify({deptInfo:''}),JSON.stringify({deptInfo:info,extra:true}),Buffer.from([0xff])]){const r=await request('/help/context','POST',body,{raw:true});assert.equal(r.status,400);assert.match(r.headers.get('content-type'),/^text\/plain/);}
 });
 await t.test('bootstrap CSRF, atomic consume and master names; no EMR session',async()=>{
  await request('/auth/csrf');assert.equal((await request('/help/bootstrap')).status,200);
  const results=await Promise.all([request('/help/context/consume','POST',{context_key:key}),request('/help/context/consume','POST',{context_key:key})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);const r=results.find(r=>r.status===200);assert.deepEqual(r.data.departments.map(x=>x.id),[d.id]);assert.equal(r.data.departments[0].name,d.name);assert.equal(r.data.pcs[0].computer_name,'FAKE-PC');assert(![...jar.keys()].some(k=>k.includes('session')));assert.equal((await request('/auth/me')).status,401);
  assert.equal((await request('/help/context/consume','POST',{context_key:key})).status,400);
 });
 await t.test('invalid keys stay invalid and anonymous users cannot read, modify or delete',async()=>{
  for(const[path,method]of [['/help/context/consume','POST'],['/help/repairs','POST'],['/portal/repairs','GET'],['/portal/repairs/'+randomUUID(),'PATCH']]){const r=await request(path,method,method==='GET'?undefined:{},{ip:'198.51.100.2'});assert([400,401,403,422].includes(r.status));}
  assert.equal((await request('/help/repairs')).status,404);assert.equal((await request('/help/repairs','DELETE')).status,404);
 });
 await t.test('anonymous selfcare, submission, idempotency, manager notification and phone work unchanged',async()=>{
  const r=await request('/help/selfcare-results','POST',{command_id:randomUUID(),equipment_type_id:eq.id,result:'NO_GUIDE'});assert.equal(r.status,201,JSON.stringify(r.error));log=r.data.id;
  formBody={equipment_ip:'192.0.2.10',command_id:randomUUID(),department_id:d.id,equipment_type_id:eq.id,requester_name:'가상 검수자',requester_extension:'8750',equipment_location:'가상 검증실',symptom:'가상 화면 꺼짐',selfcare_log_id:log};
  const result=await request('/help/repairs','POST',formBody);assert.equal(result.status,201,JSON.stringify(result.error));assert.deepEqual(Object.keys(result.data).sort(),['repair_no','requested_at']);assert.equal((await request('/help/repairs','POST',formBody)).data.repair_no,result.data.repair_no);
  assert.equal((await request('/help/repairs','POST',{...formBody,symptom:'different'})).status,409);
  const row=(await f.db.query('SELECT * FROM repair_requests WHERE repair_no=$1',[result.data.repair_no])).rows[0];assert.equal(row.status,'REQUESTED');assert.equal(row.help_entry_channel,'EMR_CONTEXT');assert.equal(row.request_source,'WEB');assert.equal(row.portal_auth_method,'ANONYMOUS_HELP');assert.equal(row.request_pc_snapshot.source,'UNVERIFIED_FILE');assert.equal(row.requester_extension,'8750');
  const u=(await f.db.query('SELECT * FROM users WHERE id=$1',[row.created_by])).rows[0];assert(!u.active&&u.emr_only);assert.equal(Number((await f.db.query('SELECT count(*) n FROM user_roles WHERE user_id=$1',[u.id])).rows[0].n),0);assert.equal(Number((await f.db.query("SELECT count(*) n FROM notification_events WHERE repair_id=$1 AND event_type='NEW_WEB_REQUEST'",[row.id])).rows[0].n),1);
  const manager=client(f);assert.equal((await manager.login(f.credentials.find(a=>a.user_type==='ADMIN'))).status,200);const list=await manager.request('/repairs');assert.equal(list.status,200);assert(JSON.stringify(list.data).includes(row.repair_no));
 });
 await t.test('separate form cannot read idempotent response or reuse selfcare',async()=>{
  jar.delete([...jar.keys()].find(k=>k.endsWith('help-form')));await request('/help/bootstrap');const r=await request('/help/repairs','POST',formBody);assert.equal(r.status,422);assert(!r.text.includes('repair_no'));
 });
 await t.test('external mobile can submit equipment details but cannot target a blocked department',async()=>{
  const options={ip:'198.51.100.2',headers:{'user-agent':'Android Mobile'}};
  const valid={...formBody,command_id:randomUUID(),symptom:'가상 외부 신청',computer_name:'TEST-EXTERNAL',equipment_ip:'192.0.2.99'};
  const log=await request('/help/selfcare-results','POST',{command_id:randomUUID(),equipment_type_id:eq.id,result:'NO_GUIDE'},options);
  valid.selfcare_log_id=log.data.id;
  assert.equal((await request('/help/repairs','POST',{...valid,department_id:d2.id},options)).status,422);
  assert.equal((await request('/help/repairs','POST',{...valid,equipment_ip:'invalid'},options)).status,422);
  const result=await request('/help/repairs','POST',valid,options);assert.equal(result.status,201);
  assert.deepEqual(Object.keys(result.data).sort(),['repair_no','requested_at']);
  const row=(await f.db.query('SELECT help_entry_channel,request_pc_snapshot FROM repair_requests WHERE repair_no=$1',[result.data.repair_no])).rows[0];
  assert.equal(row.help_entry_channel,'MOBILE_WEB');assert.equal(row.request_pc_snapshot.source,'USER_INPUT');
  assert.equal(row.request_pc_snapshot.ip_address,'192.0.2.99');
 });
 await t.test('expiry, cleanup and cross-purpose key rejection',async()=>{
  const expired=await request('/help/context','POST',{deptInfo:info});await f.db.query("UPDATE help_contexts SET created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' WHERE consumed_at IS NULL");assert.equal((await request('/help/context/consume','POST',{context_key:expired.text})).status,400);
  assert.equal((await request('/auth/emr/exchange','POST',{token:expired.text})).status,403);await request('/help/context','POST',{deptInfo:info});assert.equal(Number((await f.db.query('SELECT count(*) n FROM help_contexts WHERE expires_at<=now()')).rows[0].n),0);
 });
 await t.test('PC metadata defaults to no storage, unchanged master & auth tables',async()=>{
  f.application=createApplication({db:f.db,config:{...config,helpPcMetadata:false}});await request('/help/context','POST',{deptInfo:info});const rows=(await f.db.query('SELECT context FROM help_contexts ORDER BY created_at DESC LIMIT 1')).rows;assert.deepEqual(rows[0].context.pcs,[]);assert.equal(Number((await f.db.query('SELECT count(*) n FROM emr_devices')).rows[0].n),0);
 });
 await t.test('rate returns429 and backend errors return500 plain without internals',async()=>{
  for(let i=0;i<61;i++)await request('/help/context','POST',{deptInfo:''},{ip:'192.0.2.88'});assert.equal((await request('/help/context','POST',{deptInfo:info},{ip:'192.0.2.88'})).status,429);
  const broken=createApplication({config,db:{query(){throw Error('secret-test-only');}}});const r=await broken.handle(new Request(config.origin+'/api/v1/help/context',{method:'POST',body:'{}'}),{clientIp:'192.0.2.10'});assert.equal(r.status,500);assert(!(await r.text()).includes('secret-test-only'));
 });
 await t.test('explicitly cleared optional PC name is not silently restored from EMR reference',async()=>{
  const old=config.helpPcMetadata;config.helpPcMetadata=true;try{
   const issued=await request('/help/context','POST',{deptInfo:info});assert.equal(issued.status,200);assert.equal((await request('/help/context/consume','POST',{context_key:issued.text})).status,200);
   const selfcare=await request('/help/selfcare-results','POST',{command_id:randomUUID(),equipment_type_id:eq.id,result:'NO_GUIDE'});assert.equal(selfcare.status,201);
   const r=await request('/help/repairs','POST',{...formBody,command_id:randomUUID(),selfcare_log_id:selfcare.data.id,computer_name:'',equipment_ip:'192.0.2.10',symptom:'가상 PC명 삭제 유지'});assert.equal(r.status,201,JSON.stringify(r.error));
   const row=(await f.db.query('SELECT request_pc_snapshot FROM repair_requests WHERE repair_no=$1',[r.data.repair_no])).rows[0];assert.equal(row.request_pc_snapshot.computer_name,'');assert.equal(row.request_pc_snapshot.source,'USER_INPUT');
  }finally{config.helpPcMetadata=old;}
 });

});
