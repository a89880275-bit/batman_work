import { run } from './guard.mjs';
await run(async({db,config})=>{
  const target=(await db.query('SELECT current_database()=$1 AS matches',[process.env.DB_DATABASE_NAME])).rows[0];
  if(!target.matches)throw new Error('대상 DB 불일치');
  const count=Number((await db.query("SELECT count(*) AS n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'")).rows[0].n);
  const marker=(await db.query("SELECT to_regclass('public.app_environment') AS exists")).rows[0].exists;
  const environment=marker?(await db.query('SELECT name FROM app_environment WHERE singleton=true')).rows[0]?.name:null;
  if(environment&&environment!==config.appEnv)throw new Error('환경 표식 불일치');
  console.log(JSON.stringify({connected:true,database_name_matches:true,app_env:config.appEnv,environment_marker:environment,public_table_count:count}));
});
