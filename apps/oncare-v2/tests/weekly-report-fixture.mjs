import {randomUUID} from 'node:crypto';
import {fixture} from './helpers.mjs';
import {weeklyWorkCodes} from '../src/weekly-report.mjs';

export async function weeklyFixture(port=4543) {
  const f=await fixture({port});
  const {rows:[staff]}=await f.db.query("SELECT id FROM users WHERE user_type='ADMIN'");
  const {rows:[department]}=await f.db.query('SELECT id FROM departments ORDER BY code LIMIT 1');
  const {rows:work}=await f.db.query('SELECT id,code FROM work_types');
  const workIds=new Map(work.map(({id,code})=>[code,id]));
  const {rows:equipment}=await f.db.query('SELECT id,code FROM equipment_types');
  const equipmentIds=new Map(equipment.map(({id,code})=>[code,id]));
  const {rows:[inactive]}=await f.db.query("INSERT INTO equipment_types(code,name,active) VALUES('OLD_REPORT','구형 장비',false) RETURNING id");
  const {rows:[outside]}=await f.db.query("INSERT INTO work_types(code,name) VALUES('OUTSIDE_WR','보고 범위 외') RETURNING id");
  const insert=async(tx,{equipmentId,workId,when,state='REQUESTED',source='PHONE'})=>{
    await tx.query(`
      INSERT INTO repair_requests(request_source,registration_type,department_id,work_type_id,
        equipment_type_id,symptom,resolution,status,requested_at,created_by,updated_by,
        completed_at,completed_by,cancelled_at,cancelled_by,cancel_reason)
      VALUES($1,'NORMAL',$2,$3,$4,'가상 주간검증 업무',
        CASE WHEN $5='COMPLETED' THEN '가상 완료' ELSE '' END,$5,$6,$7,$7,
        CASE WHEN $5='COMPLETED' THEN '2026-12-23T14:00:00+09:00'::timestamptz END,
        CASE WHEN $5='COMPLETED' THEN $7::uuid END,
        CASE WHEN $5='CANCELLED' THEN '2026-12-20T14:00:00+09:00'::timestamptz END,
        CASE WHEN $5='CANCELLED' THEN $7::uuid END,
        CASE WHEN $5='CANCELLED' THEN '가상 취소' END)
    `,[source,department.id,workId,equipmentId,state,when,staff.id]);
  };
  try{
    for(const [i,code] of weeklyWorkCodes.entries()){
      const day=14+i%6;
      await insert(f.db,{equipmentId:equipmentIds.get(equipment[i%equipment.length].code),
        workId:workIds.get(code),when:'2026-12-'+day+'T00:00:00+09:00',
        source:['WEB','PHONE','DIRECT'][i%3],state:i%2===0?'COMPLETED':'IN_PROGRESS'});
    }
    const repair=workIds.get('01'),pc=equipmentIds.get('PC');
    for(const when of ['2026-12-13T23:59:59+09:00','2026-12-20T00:00:00+09:00','2026-12-31T12:00:00+09:00','2027-01-01T12:00:00+09:00']){
      await insert(f.db,{equipmentId:pc,workId:repair,when});
    }
    await insert(f.db,{equipmentId:inactive.id,workId:repair,when:'2026-12-19T23:59:59+09:00',state:'ACCEPTED'});
    await insert(f.db,{equipmentId:pc,workId:repair,when:'2026-12-16T10:00:00+09:00',state:'CANCELLED'});
    await insert(f.db,{equipmentId:pc,workId:outside.id,when:'2026-12-16T11:00:00+09:00'});
    await f.db.transaction(async tx=>{
      // Imported orphan edge case in the isolated fixture only; production requires the FK.
      await tx.query("SET LOCAL session_replication_role='replica'");
      await insert(tx,{equipmentId:randomUUID(),workId:repair,when:'2026-12-15T11:00:00+09:00'});
    });
    await f.db.query('UPDATE notification_preferences SET popup_enabled=false,sound_enabled=false');
    return f;
  }catch(error){
    await f.close();
    throw error;
  }
}
