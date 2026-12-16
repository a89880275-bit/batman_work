// 비밀정보를 포함하는 백업은 .local 밖으로 출력하지 않습니다. 복구 시험은 새 메모리 DB에서만 수행합니다.
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {verifyIsolatedRestore} from './backup-tools.mjs';
import {guardedDatabase} from './guard.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const quote=x=>'"'+x.replaceAll('"','""')+'"';
if(!process.argv.includes('--backup-and-verify'))throw Error('명시적인 백업 검증 옵션이 필요합니다.');
const {db,config}=guardedDatabase();
if(config.appEnv!=='LOCAL')throw Error('승인된 LOCAL 개발 DB 전용입니다.');
let scratch;
try{
 const snapshot=await db.transaction(async tx=>{
  await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal((await tx.query('SELECT current_database()=$1 ok',[process.env.DB_DATABASE_NAME])).rows[0].ok,true);
  assert.equal((await tx.query('SELECT name FROM app_environment WHERE singleton')).rows[0].name,'LOCAL');
  const applied=(await tx.query('SELECT * FROM schema_migrations ORDER BY version')).rows;
  assert.ok(applied.some(x=>x.version==='006_notifications.sql'));assert.ok(!applied.some(x=>x.version.startsWith('007')),'007 적용 전에 백업해야 합니다.');
  const migrations=[];
  for(const row of applied){const sql=await readFile(new URL('../migrations/'+row.version,import.meta.url),'utf8');assert.equal(createHash('sha256').update(sql).digest('hex'),row.checksum);migrations.push({name:row.version,sql});}
  const tables=[];
  for(const {table_name:name}of(await tx.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name")).rows){
   const jsonFields=(await tx.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND data_type IN ('json','jsonb') ORDER BY ordinal_position",[name])).rows.map(x=>x.column_name);
   const entries=(await tx.query(`SELECT to_jsonb(t) data,${jsonFields.length?'jsonb_build_object('+jsonFields.map(k=>`'${k}',${quote(k)} IS NULL`).join(',')+')':"'{}'::jsonb"} sql_nulls FROM ${quote(name)} t ORDER BY to_jsonb(t)::text`)).rows;
   const rows=entries.map(x=>x.data);
   const pk=(await tx.query(`SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey) WHERE i.indrelid=$1::regclass AND i.indisprimary ORDER BY a.attnum`,[name])).rows.map(x=>x.attname);
   tables.push({name,pk,rows,jsonFields,sql_nulls:entries.map(x=>x.sql_nulls),sha256:hash(rows)});
  }
  const sequences=[];for(const {sequencename:name}of(await tx.query("SELECT sequencename FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename")).rows)sequences.push({name,...(await tx.query(`SELECT last_value::text,is_called FROM ${quote(name)}`)).rows[0]});
  const catalog=(await tx.query("SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position")).rows;
  return {format:'ONCARE_LOCAL_LOGICAL_BACKUP_V1',created_at:new Date().toISOString(),environment:'LOCAL',migrations,tables,sequences,catalog};
 });
 await mkdir(new URL('../.local/',import.meta.url),{recursive:true});
 const name='phase5-backup-'+new Date().toISOString().replaceAll(/[:.]/g,'-')+'.json';
 await writeFile(new URL('../.local/'+name,import.meta.url),JSON.stringify(snapshot),{mode:0o600,flag:'wx'});
 // 새롭고 비어 있는 메모리 DB에만 복구합니다. 실제 Neon의 삭제·초기화 명령은 없습니다.
 await verifyIsolatedRestore(snapshot);
 const result={backup:name,table_count:snapshot.tables.length,row_count:snapshot.tables.reduce((n,t)=>n+t.rows.length,0),restore_target:'fresh isolated PGlite memory database',all_table_hashes_match:true,sequences_restored:snapshot.sequences.length};
 await writeFile(new URL('../.local/phase5-backup-verification.json',import.meta.url),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}catch(error){console.error('백업/격리 복구 검증 실패: '+(error.code||error.name)+'. 비밀값과 쿼리 인자는 출력하지 않습니다.');process.exitCode=1;}finally{await scratch?.close();await db.close();}
