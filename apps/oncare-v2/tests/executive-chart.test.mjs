import test from 'node:test';
import assert from 'node:assert/strict';
import {executiveChartRows} from '../public/executive-insight.js';
test('monthly chart covers day one through month end without inventing future performance',()=>{
 const source={unit:'day',rows:[{start:'2026-12-01',end:'2026-12-01',occurred:3,completed:1}]};
 const rows=executiveChartRows(source,{mode:'month',start:'2026-12-01',end:'2026-12-31',today:'2026-12-02'});
 assert.equal(rows.length,31);assert.equal(rows[0].occurred,3);assert.equal(rows[0].completed,1);assert.equal(rows.at(-1).start,'2026-12-31');assert.equal(rows.at(-1).future,true);assert.equal(rows[1].future,false);assert.equal(source.rows.length,1);
 assert.equal(rows.reduce((sum,r)=>sum+r.occurred,0),3);
});
test('leap February and existing custom, weekly and monthly bucket semantics stay intact',()=>{
 assert.equal(executiveChartRows({unit:'day',rows:[]},{mode:'previous-month',start:'2024-02-01',end:'2024-02-29',today:'2024-03-01'}).length,29);
 const trend={unit:'day',rows:[{start:'2026-12-14',end:'2026-12-14',occurred:2,completed:1}]};assert.equal(executiveChartRows(trend,{mode:'custom'}),trend.rows);
 const long={unit:'month',rows:[{start:'2026-01-01',end:'2026-01-31',occurred:9,completed:8}]};assert.equal(executiveChartRows(long,{mode:'year'}),long.rows);
});
