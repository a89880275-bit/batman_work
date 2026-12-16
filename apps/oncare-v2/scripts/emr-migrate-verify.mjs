import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';
import{guardedDatabase}from'./guard.mjs';import{migrate}from'../src/migrations.mjs';import{verifyIsolatedRestore}from'./backup-tools.mjs';
const{db,config}=guardedDatabase();
let stage="target-check";
try{
 assert.equal((await db.query('SELECT current_database()=$1 ok',[process.env.DB_DATABASE_NAME])).rows[0].ok,true);
 assert.equal((await db.query('SELECT name FROM app_environment WHERE singleton')).rows[0].name,config.appEnv);
 const file=new URL('../.local/backups/oncare-2026-12-14T08-23-48-710Z.private.json',import.meta.url),snapshot=JSON.parse(await readFile(file,'utf8'));
 assert.equal(snapshot.environment,config.appEnv);stage="isolated-restore";const restored=await verifyIsolatedRestore(snapshot);assert(restored.all_table_hashes_match);
 stage="migration";const applied=await migrate(db,config.appEnv);assert.deepEqual(await migrate(db,config.appEnv),[]);
 stage="preservation";const additions={departments:['registration_source','emr_first_seen_at','emr_last_seen_at'],users:['emr_only'],auth_sessions:['auth_method','emr_context','emr_valid_until'],repair_requests:['portal_auth_method','request_device_id','request_pc_snapshot','department_location_id']};let rows=0;
 await db.transaction(async tx=>{await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');for(const table of snapshot.tables){let data;if(table.name==='schema_migrations')data=(await tx.query('SELECT to_jsonb(t)::text raw FROM schema_migrations t WHERE version=ANY($1::text[]) ORDER BY to_jsonb(t)::text',[snapshot.migrations.map(x=>x.name)])).rows;else{const name='"'+table.name.replaceAll('"','""')+'"';data=(await tx.query('SELECT (to_jsonb(t)-$1::text[])::text raw FROM '+name+' t ORDER BY (to_jsonb(t)-$1::text[])::text',[additions[table.name]||[]])).rows;}assert.deepEqual(data.map(x=>x.raw),table.raw_rows,table.name+' original values preserved');rows+=data.length;}});
 const report={environment_verified:true,backup_isolated_restore:restored,applied,replay_applied:0,original_tables_verified:snapshot.tables.length,original_rows_preserved:rows,current_tables:Number((await db.query("SELECT count(*) n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'")).rows[0].n),past_receipts_backfilled:false};
 await writeFile(new URL('../.local/emr-implementation/migration-result.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(e){console.error('EMR migration/verification failed at '+stage+': '+(e.code||e.name));process.exitCode=1;}finally{await db.close();}
