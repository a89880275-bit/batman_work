import { createApplication } from '../../src/application.mjs';
export function createHandler(factory=()=>createApplication()) {
  let application;
  return async (request,context)=>{
    try { application ||= factory();return await application.handle(request,{clientIp:context?.ip}); }
    catch { if(new URL(request.url).pathname==='/api/v1/help/context')return new Response('서버 오류가 발생했습니다.',{status:500,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}});return Response.json({error:{code:'SERVICE_UNAVAILABLE',message:'서버 설정을 확인해 주세요.'}},{status:503,headers:{'cache-control':'no-store'}}); }
  };
}
export default createHandler();
export const config = { path: '/api/v1/*' };
