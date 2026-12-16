// Isolated local demonstration. Not imported by Netlify or any production entry point.
import http from 'node:http';import{mkdir,writeFile}from'node:fs/promises';import{randomBytes,randomUUID}from'node:crypto';
import{fixture}from'../tests/helpers.mjs';import{createApplication}from'../src/application.mjs';import{createLocalServer}from'../src/server.mjs';
if(process.env.APP_ENV&&process.env.APP_ENV!=='LOCAL')throw Error('LOCAL only');
const port=4485,f=await fixture({port}),key=randomBytes(32).toString('hex');
await mkdir(new URL('../.local/emr-implementation/',import.meta.url),{recursive:true});await writeFile(new URL('../.local/emr-implementation/demo-accounts.private.json',import.meta.url),JSON.stringify({note:'Ephemeral isolated demo only; regenerated each launch',accounts:f.credentials},null,2),{mode:0o600});
let grant;
const trust={mode:'MOCK',allowInternalMetadata:true,verifyIssue:async(req,b)=>b.private_demo_key===key?grant:null,verifyNetwork:async()=>true};
const app=createApplication({db:f.db,config:f.config,emrTrust:trust}),server=createLocalServer(app);
const demo=http.createServer(async(req,res)=>{const chunks=[];let bytes=0;for await(const c of req){bytes+=c.length;if(bytes>16384){res.writeHead(413);res.end();return;}chunks.push(c);}
 res.setHeader('cache-control','no-store');res.setHeader('referrer-policy','same-origin');res.setHeader('content-security-policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' http://127.0.0.1:4485; frame-ancestors 'none'");
 if(req.method==='POST'&&req.url==='/launch'){
  // Browser form is localhost-only and synthetic; never a hospital verification adapter.
  if(req.headers.origin!=='http://127.0.0.1:4486'){res.writeHead(403);res.end();return;}
  const b=new URLSearchParams(Buffer.concat(chunks).toString());const code=(b.get('code')||'DEMO_A').replace(/[^A-Z0-9_-]/g,'').slice(0,40)||'DEMO_A';
  if(!/^192\.0\.2\.\d{1,3}$/.test(b.get('ip')||'192.0.2.20')||Number((b.get('ip')||'192.0.2.20').split('.')[3])>255){res.writeHead(422);res.end('Use synthetic 192.0.2.x address only');return;}
  grant={issuer:'LOCAL_DEMO_ONLY',grant_id:randomUUID(),departments:[{code,name:(b.get('name')||'가상 부서 '+code).slice(0,100)},{code:'DEMO_OTHER',name:'가상 선택 부서'}].filter((x,i,a)=>a.findIndex(d=>d.code===x.code)===i),current_department:code,device:{stable_id:'DEMO_PC_ONLY',computer_name:(b.get('pc')||'DEMO-PC').slice(0,150),ip_address:b.get('ip')||'192.0.2.20'}};
  const response=await app.handle(new Request(f.config.origin+'/api/v1/auth/emr/token',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({private_demo_key:key})}));const json=await response.json();if(!response.ok){res.writeHead(response.status);res.end('Mock authentication failed');return;}
  res.writeHead(303,{location:f.config.origin+'/ichacare911/help/emr-auth#token='+json.data.token});res.end();return;
 }
 if(req.method!=='GET'||req.url!=='/'){res.writeHead(404);res.end();return;}
 res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>OnCare 개발용 모의 EMR</title><style>body{font-family:Malgun Gothic;margin:40px;max-width:700px}input,button{padding:12px}aside{padding:20px;background:#fff5cc}</style><h1>개발용 모의 EMR</h1><aside>실제 병원 인증이 아닙니다. 격리 메모리 DB만 사용하며 종료하면 사라집니다. 가상 부서·PC만 입력하세요.</aside><form method="post" action="/launch"><p>부서코드 <input name="code" value="DEMO_A" required></p><p>가상 부서명 <input name="name" value="가상 테스트 부서"></p><p>가상 PC명 <input name="pc" value="DEMO-PC"></p><p>문서용 IP <input name="ip" value="192.0.2.20" pattern="192[.]0[.]2[.][0-9]{1,3}"></p><button>가상 EMR 인증 후 OnCare 실행</button></form>');
});
server.listen(port,'127.0.0.1');demo.listen(4486,'127.0.0.1',()=>console.log('Isolated mock EMR: http://127.0.0.1:4486 (memory DB only)'));
for(const sig of['SIGINT','SIGTERM'])process.on(sig,()=>{server.close();demo.close();f.close().then(()=>process.exit());});
