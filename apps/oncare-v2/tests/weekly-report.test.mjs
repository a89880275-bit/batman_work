import test from 'node:test';
import assert from 'node:assert/strict';
import {weeklyPeriod} from '../src/weekly-report.mjs';
import {weeklyFixture} from './weekly-report-fixture.mjs';
import {client} from './helpers.mjs';

import {worksheetFrom} from './weekly-report-test-helpers.mjs';

test('Seoul report period ends at Sunday, including year transitions',()=>{
  const query=value=>new URLSearchParams(value);
  assert.equal(weeklyPeriod('2026-12-19',query('')).start,'2026-12-07');
  assert.equal(weeklyPeriod('2026-12-20',query('')).start,'2026-12-14');
  assert.equal(weeklyPeriod('2026-12-19',query('week=current')).inProgress,true);
  assert.equal(weeklyPeriod('2026-12-20',query('week=current')).inProgress,false);
  assert.equal(weeklyPeriod('2026-12-20',query('week=previous')).start,'2026-12-07');
  const mixed=weeklyPeriod('2026-12-31',query('date=2027-01-01'));
  assert.equal(mixed.start,'2026-12-28');assert.equal(mixed.end,'2027-01-02');
  assert.throws(()=>weeklyPeriod('2026-12-20',query('date=2026-02-30')));
  assert.throws(()=>weeklyPeriod('2026-12-20',query('date=2026-12-20&week=current')));
});

test('weekly report API and workbook from the same grouped snapshot',async t=>{
  const f=await weeklyFixture();
  t.after(()=>f.close());
  const admin=client(f),tech=client(f),department=client(f),path='/reports/weekly-work';
  await t.test('rejects anonymous, department and unchanged temporary password sessions',async()=>{
    assert.equal((await client(f).request(path)).status,401);
    await department.login(f.credentials.find(x=>x.user_type==='DEPARTMENT'));
    assert.equal((await department.request(path)).status,403);
    const account=f.credentials.find(x=>x.user_type==='ADMIN');
    await admin.login(account,false);
    assert.equal((await admin.request(path)).status,403);
    await admin.login(account);
    await tech.login(f.credentials.find(x=>x.user_type==='TECHNICIAN'));
    assert.equal((await tech.request(path+'?date=2026-02-30')).status,422);
  });
  let snapshot;
  await t.test('all 13 types, current status, Sunday cutoff and unmapped equipment',async()=>{
    const result=await admin.request(path+'?date=2026-12-17');
    assert.equal(result.status,200,result.raw.slice(0,180));
    snapshot=result.data;
    assert.deepEqual(snapshot.totals,{days:[3,3,2,2,2,3],total:15,completed:7,pending:8});
    assert.equal(snapshot.completionRate,46.7);
    assert.equal(snapshot.rows.length,Number((await f.db.query('SELECT count(*) n FROM equipment_types')).rows[0].n)+1);
    assert.equal(snapshot.rows.find(row=>row.name==='구형 장비').total,1);
    assert.equal(snapshot.rows.find(row=>row.name==='미분류').total,1);
    assert.equal(snapshot.rows.reduce((sum,row)=>sum+row.total,0),snapshot.totals.total);
    assert.equal((await tech.request(path+'?date=2026-12-17')).data.totals.total,15);
  });
  await t.test('numeric XLSX cells, total consistency and current-state requery',async()=>{
    const sheet=worksheetFrom(snapshot.xlsxBase64);
    assert.match(sheet,/<c r="B5" s="0"><v>15<\/v><\/c>/);
    assert.match(sheet,/<c r="H5" s="2"><v>46\.7<\/v><\/c>/);
    assert.match(sheet,/<c r="B7" s="0"><v>\d+<\/v><\/c>/);
    const end=7+snapshot.rows.length;
    for(const [i,value] of [...snapshot.totals.days,15,7,8].entries()){
      assert(sheet.includes('r="'+String.fromCharCode(66+i)+end+'" s="1"><v>'+value+'</v>'));
    }
    const {rows:[job]}=await f.db.query("SELECT id FROM repair_requests WHERE status='IN_PROGRESS' AND requested_at>='2026-12-14T00:00:00+09:00' LIMIT 1");
    const {rows:[actor]}=await f.db.query("SELECT id FROM users WHERE user_type='ADMIN'");
    await f.db.query("UPDATE repair_requests SET status='COMPLETED',resolution='가상 재집계',completed_at='2026-12-23T14:00:00+09:00',completed_by=$1 WHERE id=$2",[actor.id,job.id]);
    const refreshed=(await admin.request(path+'?date=2026-12-17')).data;
    assert.equal(refreshed.totals.completed,8);
    assert.equal(snapshot.totals.completed,7);
    assert.equal(worksheetFrom(snapshot.xlsxBase64),sheet);
  });
  await t.test('year transition and empty period output numbers and dash rate',async()=>{
    const year=(await admin.request(path+'?date=2027-01-01')).data;
    assert.deepEqual(year.totals.days,[0,0,0,1,1,0]);
    const empty=(await admin.request(path+'?date=2026-01-01')).data;
    assert.equal(empty.totals.total,0);assert.equal(empty.completionRate,null);
    const sheet=worksheetFrom(empty.xlsxBase64);
    assert.match(sheet,/<c r="B7" s="0"><v>0<\/v><\/c>/);
    assert.match(sheet,/<c r="H5" s="0" t="inlineStr"><is><t xml:space="preserve">-<\/t>/);
  });
});
