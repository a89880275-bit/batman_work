import test from 'node:test';
import assert from 'node:assert/strict';
import {executivePeriod,executiveOverview} from '../src/executive-insight.mjs';
import {executiveFixture} from './executive-fixture.mjs';
import {client} from './helpers.mjs';

const custom={period:'custom',from:'2026-12-14',to:'2026-12-19'};
test('Executive periods use KST, Monday–Saturday and equal elapsed comparisons',async t=>{
 const period=(now,q)=>executivePeriod(now,new URLSearchParams(q));
 await t.test('KST midnight and today boundary',()=>{const p=period('2026-12-31T15:00:00Z',{period:'today'});assert.equal(p.start,'2027-01-01');assert.equal(p.startAt,'2026-12-31T15:00:00.000Z');assert.equal(p.previousStart,'2026-12-31');});
 await t.test('Sunday current week ends Saturday and contains no Sunday',()=>{const p=period('2026-12-20T03:00:00Z',{period:'week'});assert.equal(p.start,'2026-12-14');assert.equal(p.end,'2026-12-19');assert.equal(p.inProgress,false);assert.equal(p.excludeSunday,true);});
 await t.test('year boundary previous week',()=>{const p=period('2027-01-01T03:00:00Z',{period:'previous-week'});assert.equal(p.start,'2026-12-21');assert.equal(p.end,'2026-12-26');});
 await t.test('incomplete month compares same elapsed time',()=>{const p=period('2026-12-15T03:00:00Z',{period:'month'});assert.equal(Date.parse(p.effectiveEnd)-Date.parse(p.startAt),Date.parse(p.previousEndAt)-Date.parse(p.previousStartAt));assert.equal(p.inProgress,true);});
 await t.test('year comparison uses corresponding calendar date and clamps leap day',()=>{const a=period('2024-03-01T03:00:00Z',{period:'year'});assert.equal(a.previousEndAt,'2023-03-01T03:00:00.000Z');const b=period('2024-02-29T03:00:00Z',{period:'year'});assert.equal(b.previousEndAt,'2023-02-28T03:00:00.000Z');});
 await t.test('completed calendar month compares full preceding month',()=>{const p=period('2026-12-15T03:00:00Z',{period:'previous-month'});assert.equal(p.start,'2026-11-01');assert.equal(p.end,'2026-11-30');assert.equal(p.previousStart,'2026-10-01');assert.equal(p.previousEnd,'2026-10-31');});
 await t.test('leap day accepted, invalid dates/reversed/oversized periods denied',()=>{assert.equal(period('2026-12-15T03:00:00Z',{period:'custom',from:'2024-02-29',to:'2024-02-29'}).start,'2024-02-29');for(const q of [{period:'bad'},{period:'custom',from:'2025-02-29',to:'2025-03-01'},{period:'custom',from:'2026-12-02',to:'2026-12-01'},{period:'custom',from:'2010-01-01',to:'2026-01-01'}])assert.throws(()=>period('2026-12-15T03:00:00Z',q));});
});
test('Executive SQL/API authorization, reconciliation and existing data preservation',async t=>{
 const f=await executiveFixture();t.after(()=>f.close());
 const x=f.executive,overview=async q=>executiveOverview(f.db,x.actor,new URLSearchParams(q||custom));
 const initial=await overview();
 await t.test('13 codes, cancelled/outside excluded, orphan included, exact cohort KPI',()=>{assert.deepEqual([initial.kpi.occurred,initial.kpi.completed,initial.kpi.pending,initial.kpi.completionRate],[15,7,8,46.7]);assert.equal(initial.kpi.actualCompleted,0);assert.equal(initial.kpi.previous,1);});
 await t.test('daily chart totals equal cohort and actual completion KPI',()=>{assert.equal(initial.trend.rows.reduce((s,r)=>s+r.occurred,0),15);assert.equal(initial.trend.rows.reduce((s,r)=>s+r.completed,0),0);assert.deepEqual(initial.trend.rows.map(r=>r.occurred),[3,3,2,2,2,3]);});
 await t.test('actual completed work from earlier occurrence is independent',async()=>{const r=await overview({period:'custom',from:'2026-12-22',to:'2026-12-22'});assert.equal(r.kpi.occurred,0);assert.equal(r.kpi.actualCompleted,7);assert.equal(r.kpi.completionRate,null);assert.equal(r.trend.rows[0].completed,7);});
 await t.test('repair-only breakdown preserves inactive and missing equipment',()=>{assert.equal(initial.repairCount,3);assert.equal(initial.equipment.reduce((s,r)=>s+r.count,0),3);assert.ok(initial.equipment.some(r=>r.id===null));assert.ok(initial.equipment.some(r=>r.name==='구형 장비'));});
 await t.test('staff is assignment based; unassigned/historical are separate',()=>{assert.equal(initial.staff.length,1);assert.equal(initial.staff[0].total,3);assert.equal(initial.staff[0].completed,3);assert.equal(initial.historical.unassigned,12);});
 await t.test('purchase document counted once, repeated lines and VAT retained',()=>{assert.equal(initial.purchase.documents,1);assert.equal(Number(initial.purchase.amount),4400);assert.equal(initial.inspection.waiting,1);assert.equal(initial.inspection.completed,1);});
 await t.test('existing assets and inventory policy NULL distinguished from zero',()=>{assert.equal(initial.assets.total,1);assert.equal(initial.assets.stored,1);assert.equal(initial.inventory.managed_items,2);assert.equal(initial.inventory.shortage_items,1);assert.equal(initial.inventory.shortage_positions,1);assert.equal(initial.inventory.unconfigured_items,1);});
 await t.test('ledger combines existing purchase receipts and manual movements by item unit',()=>{const row=initial.inventory.movements.find(r=>r.id===x.item.id);assert.equal(Number(row.incoming),11);assert.equal(Number(row.outgoing),3);assert.equal(row.unit,'개');});
 await t.test('deferred metrics contain no invented numbers',()=>{assert.deepEqual(initial.deferred,{repeatFailure:'판정 기준 협의 중',replacement:'판정 기준 협의 중'});});
 await t.test('viewer/admin API succeed; anonymous, technician and department blocked',async()=>{
  const good=await x.viewer.request('/executive/overview?'+new URLSearchParams(custom));assert.equal(good.status,200);
  assert.equal((await client(f).request('/executive/overview')).status,401);
  const adminResult=await x.admin.request('/executive/overview?'+new URLSearchParams(custom));assert.equal(adminResult.status,200);assert.deepEqual(adminResult.data.kpi,good.data.kpi);
  assert.equal((await x.admin.request('/executive/overview','POST',{})).status,403);
  for(const role of ['TECHNICIAN','DEPARTMENT']){const c=client(f);await c.login(f.credentials.find(a=>a.user_type===role));assert.equal((await c.request('/executive/overview')).status,403);}
  assert.equal((await x.viewer.request('/executive/overview','POST',{})).status,403);
 });
 await t.test('dashboard detail filters reconcile approved scope and unclassified rows',async()=>{
  const r=await x.viewer.request('/repairs?executive_scope=true&exclude_cancelled=true&from=2026-12-14&to=2026-12-19');assert.equal(r.data.total,15);
  const u=await x.viewer.request('/repairs?executive_scope=true&work_kind=REPAIR&equipment_type_id=unclassified&from=2026-12-14&to=2026-12-19');assert.equal(u.data.total,1);
  const assets=await x.viewer.request('/equipment?status_group=storage');assert.equal(assets.data.total,1);
  const low=await x.viewer.request('/inventory/balances?active_only=true&shortage=true');assert.equal(low.data.rows.length,1);
  const received=await x.viewer.request('/purchases?received_from=2026-12-16&received_to=2026-12-16&receipt_status=CONFIRMED');assert.equal(received.data.total,1);
  const none=await x.viewer.request('/purchases?received_from=2026-12-15&received_to=2026-12-15&receipt_status=CONFIRMED');assert.equal(none.data.total,0);
 });
 await t.test('empty historical period returns genuine zero and no rate',async()=>{const r=await overview({period:'custom',from:'2020-01-01',to:'2020-01-06'});assert.equal(r.kpi.occurred,0);assert.equal(r.kpi.completionRate,null);assert.equal(r.kpi.changeRate,null);assert.ok(r.dataAvailability.workRecords>0);});
 await t.test('weekly/monthly bucket totals reconcile for long periods',async()=>{for(const dates of [{from:'2026-10-01',to:'2026-12-22'},{from:'2026-01-01',to:'2026-12-22'}]){const r=await overview({period:'custom',...dates});assert.equal(r.trend.rows.reduce((s,b)=>s+b.occurred,0),r.kpi.occurred);assert.equal(r.trend.rows.reduce((s,b)=>s+b.completed,0),r.kpi.actualCompleted);}});
 await t.test('aggregate module is read-only and leaves operational records/schema unchanged',async()=>{
  const tables=['repair_requests','equipment_assets','purchase_documents','purchase_document_items','goods_receipts','inventory_transactions','inventory_balances','users','schema_migrations'];
  const snapshot=async()=>{const results={};for(const table of tables){try{results[table]=(await f.db.query("SELECT md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text,'[]')) hash FROM "+table+' t')).rows[0].hash;}catch(e){if(table!=='schema_migrations')throw e;}}return results;};
  const before=await snapshot(),statements=[];
  const db={transaction:fn=>f.db.transaction(tx=>fn({query:(sql,args)=>{statements.push(sql);return tx.query(sql,args);}}))};
  await executiveOverview(db,x.actor,new URLSearchParams(custom));assert.deepEqual(await snapshot(),before);assert.ok(statements.every(sql=>/^\s*(SELECT|WITH|SET TRANSACTION)/i.test(sql)));
 });
 await t.test('role change or stopped account invalidates old actor authority',async()=>{await f.db.query('UPDATE users SET active=false WHERE id=$1',[x.actor.id]);await assert.rejects(overview());});
});
