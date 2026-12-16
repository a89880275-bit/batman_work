import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApplication } from './application.mjs';
const root=resolve(fileURLToPath(new URL('../public/',import.meta.url)));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.bcmap':'application/octet-stream','.pfb':'application/octet-stream','.ttf':'font/ttf'};
export function createLocalServer(application) {
  return http.createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,application.config.origin);
      if(url.pathname.startsWith('/api/')) {
        const chunks=[];let bytes=0;
        for await(const chunk of req){bytes+=chunk.length;if(bytes>(url.pathname.startsWith('/api/v1/inventory/')?6291456:((url.pathname.startsWith('/api/v1/purchases')||url.pathname.startsWith('/api/v1/purchase-receipts/'))?262144:16384))){if(url.pathname==='/api/v1/help/context'){res.writeHead(400,{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'});res.end('잘못된 부서정보입니다.');return;}res.writeHead(413,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({error:{code:'BODY_TOO_LARGE',message:'요청이 너무 큽니다.'}}));return;}chunks.push(chunk);}
        const method=req.method;
        const request=new Request(url,{method,headers:req.headers,...(['GET','HEAD'].includes(method)?{}:{body:Buffer.concat(chunks)})});
        const response=await application.handle(request,application.config.appEnv==='LOCAL'?{clientIp:req.socket.remoteAddress}:{});
        for(const [name,value] of response.headers)if(name!=='set-cookie')res.setHeader(name,value);
        const setCookies=response.headers.getSetCookie();if(setCookies.length)res.setHeader('set-cookie',setCookies);
        res.writeHead(response.status);res.end(Buffer.from(await response.arrayBuffer()));return;
      }
      if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
      const pathname=decodeURIComponent(url.pathname);
      if(pathname==='/ichacare911/'||pathname==='/ichacare911'){res.writeHead(302,{location:'/ichacare911/help'});res.end();return;}
      const entry=['/ichacare911/help','/ichacare911/manager','/ichacare911/help/emr-auth'].includes(pathname.replace(/\/$/,''));
      const file=resolve(root,'.'+(pathname==='/'||entry?'/index.html':pathname));
      if(!file.startsWith(root+sep)||!Object.hasOwn(types,extname(file))){res.writeHead(404);res.end('Not found');return;}
      const data=await readFile(file);
      res.writeHead(200,{'content-type':types[extname(file)],'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',
        'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
      res.end(req.method==='HEAD'?undefined:data);
    }catch{res.writeHead(404);res.end('Not found');}
  });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const application=createApplication();
  if(application.config.appEnv!=='LOCAL') throw new Error('로컬 HTTP 서버는 APP_ENV=LOCAL만 지원합니다. TEST/PRODUCTION은 승인된 HTTPS 호스팅을 사용하세요.');
  const server=createLocalServer(application);
  server.listen(application.config.port,'127.0.0.1',()=>console.log(`OnCare 2.0 LOCAL: http://127.0.0.1:${application.config.port} (DB 미설정 시 로그인 불가)`));
  for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(async()=>{await application.db.close();process.exit(0);}));
}

