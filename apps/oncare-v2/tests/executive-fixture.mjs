import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {weeklyFixture} from './weekly-report-fixture.mjs';
import {client} from './helpers.mjs';

export async function executiveFixture(port=4549){
 const f=await weeklyFixture(port);
 try{
  const admin=client(f);await admin.login(f.credentials.find(x=>x.user_type==='ADMIN'));
  const call=async(path,method='GET',body,status=200,c=admin)=>{const r=await c.request(path,method,body);assert.equal(r.status,status,path+' '+r.raw.slice(0,200));return r.data;};
  const account={login_id:'executive.demo',password:randomUUID()+'-Exec'};
  const user=await call('/admin/users','POST',{...account,display_name:'가상 팀장',user_type:'MANAGER_VIEWER',active:true},201);
  const viewer=client(f);await viewer.login(account);
  const actor=(await f.db.query('SELECT id,user_type,credential_version FROM users WHERE id=$1',[user.id])).rows[0];
  const command=b=>({command_id:randomUUID(),...b});
  const eq=(await call('/purchases/references')).equipment_types[0];
  const asset=await call('/equipment','POST',command({name:'검증용 대기 PC',equipment_type_id:eq.id}),201);
  const location=await call('/inventory/locations','POST',command({code:'EXEC_TEST',name:'가상 검증 창고',is_default:true}),201);
  const item=await call('/purchase-items','POST',command({code:'EXEC_TONER',name:'검증용 토너',unit:'개',item_class:'TONER',management_mode:'QUANTITY',inventory_enabled:true}),201);
  const unconfigured=await call('/purchase-items','POST',command({code:'EXEC_PART',name:'정책 미설정 부품',unit:'상자',item_class:'PART',management_mode:'QUANTITY',inventory_enabled:true}),201);
  await call('/inventory/manual-receipts','POST',command({item_id:item.id,location_id:location.id,quantity:'10',occurred_on:'2026-12-14',reason:'가상 검증 입고'}),201);
  await call('/inventory/issues','POST',command({item_id:item.id,location_id:location.id,quantity:'3',occurred_on:'2026-12-15',reason:'가상 검증 출고'}),201);
  await call('/inventory/policies','POST',command({item_id:item.id,location_id:location.id,safety_quantity:'9'}));
  await call('/inventory/activate','POST',command({forward_only:true}));
  // Isolated historical fixture only: preserve the production forward-only policy unchanged.
  await f.db.query("UPDATE system_settings SET value=jsonb_set(value,'{cutover_on}','\"2026-12-01\"'::jsonb) WHERE key='inventory_cutover_policy'");
  const vendor=await call('/vendors','POST',command({name:'가상 검증 공급업체',active:true}),201);
  let doc=await call('/purchases','POST',command({synthetic_data:true,vendor_id:vendor.id,delivered_on:'2026-12-14',lines:[1,2].map(i=>({source_sequence:i,item_id:item.id,original_name:'반복 상세행 보존',allocation_mode:'GENERAL_STOCK',quantity:'2',unit_price:'1000',supply_amount:'2000',vat_amount:'200',total_amount:'2200',reviewed:true}))}),201);
  doc=await call('/purchases/'+doc.id+'/register','POST',command({expected_version:doc.version}));
  const draft=await call('/purchases/'+doc.id+'/receipts','POST',command({received_on:'2026-12-15',confirm:false,lines:[{document_item_id:doc.lines[0].id,received_quantity:'1'}]}),201);
  await call('/purchases/'+doc.id+'/receipts','POST',command({received_on:'2026-12-16',confirm:true,lines:[{document_item_id:doc.lines[1].id,received_quantity:'1'}]}),201);
  await f.db.query("UPDATE repair_requests SET completed_at='2026-12-22T00:00:00+09:00' WHERE status='COMPLETED'");
  const staff=(await f.db.query("SELECT id FROM users WHERE user_type='TECHNICIAN' ORDER BY login_id LIMIT 1")).rows[0];
  await f.db.query("UPDATE repair_requests SET assigned_user_id=$1 WHERE requested_at='2026-12-14T00:00:00+09:00'",[staff.id]);
  f.executive={admin,viewer,actor,account,call,command,asset,location,item,unconfigured,doc,draft,staff};
  return f;
 }catch(error){await f.close();throw error;}
}
