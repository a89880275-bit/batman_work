import { PGlite } from '@electric-sql/pglite';
import { randomBytes } from 'node:crypto';
import { migrate } from '../src/migrations.mjs';
import { seedTestAccounts } from '../src/bootstrap.mjs';
import { createApplication } from '../src/application.mjs';
import { loadConfig } from '../src/config.mjs';
export async function fixture({port=4273,appEnv='LOCAL'}={}) {
  const engine=new PGlite();await engine.waitReady;
  const db={query:(sql,params=[])=>engine.query(sql,params),transaction:fn=>engine.transaction(tx=>fn({query:(sql,params=[])=>tx.query(sql,params),exec:sql=>tx.exec(sql)})),close:()=>engine.close()};
  await migrate(db,appEnv);
  const credentials=await seedTestAccounts(db,appEnv);
  const config=loadConfig({APP_ENV:appEnv,APP_BASE_URL:appEnv==='LOCAL'?`http://127.0.0.1:${port}`:'https://test.invalid',SESSION_SECRET:randomBytes(48).toString('base64url'),PORT:String(port)});
  const application=createApplication({config,db});
  return {engine,db,config,application,credentials,close:()=>engine.close()};
}
export function client(fixture) {
  const jar=new Map();let csrf;
  const request=async(path,method='GET',body,options={})=>{
    const headers=new Headers({'cookie':[...jar].map(([k,v])=>`${k}=${v}`).join('; '),...(options.headers||{})});
    if(method!=='GET'){
      headers.set('origin',options.origin||fixture.config.origin);headers.set('content-type','application/json');if(csrf)headers.set('x-csrf-token',csrf);
    }
    const response=await fixture.application.handle(new Request(fixture.config.origin+'/api/v1'+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}));
    for(const entry of response.headers.getSetCookie()){
      const pair=entry.split(';')[0],at=pair.indexOf('=');jar.set(pair.slice(0,at),pair.slice(at+1));
    }
    const json=await response.json();if(json.data?.csrf_token)csrf=json.data.csrf_token;
    return {response,status:response.status,data:json.data,error:json.error,raw:JSON.stringify(json)};
  };
  return {request,jar,get csrf(){return csrf;},async login(account,change=true){
    await request('/auth/csrf');let result=await request('/auth/login','POST',{login_id:account.login_id,password:account.password});
    if(result.status===200&&change&&result.data.user.must_change_password){
      const next=randomBytes(22).toString('base64url');result=await request('/auth/change-password','POST',{current_password:account.password,new_password:next});
      if(result.status===200)account.password=next;
    }
    if(result.status===200&&account.emrRegression===true){
      // Explicitly marked legacy workflow fixtures represent verified EMR sessions now.
      // This is isolated-test SQL, never imported by production or the demo launcher.
      const code=(await fixture.db.query('SELECT code FROM departments WHERE id=$1',[account.user.department_id])).rows[0].code;
      await fixture.db.query('INSERT INTO emr_departments(issuer,external_code,department_id,verified_name) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',['REGRESSION',code,account.user.department_id,account.user.display_name]);
      await fixture.db.query("UPDATE auth_sessions SET auth_method='EMR_VERIFIED',emr_valid_until=expires_at,emr_context=$2::jsonb WHERE token_hash=$1",[(await import('../src/security.mjs')).digest('session:'+jar.get(fixture.config.cookieName),fixture.config.secret),JSON.stringify({issuer:'REGRESSION',selected:{code,name:account.user.display_name},current_department:code,departments:[{code,name:account.user.display_name}],device:{},device_id:null})]);
    }
    return result;
  }};
}
