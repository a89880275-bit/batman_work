import { createApplication } from '../../src/application.mjs';
export function createHandler(factory=()=>createApplication()) {
  let application;
  return async request=>{
    try { application ||= factory();return await application.handle(request); }
    catch { return Response.json({error:{code:'SERVICE_UNAVAILABLE',message:'서버 설정을 확인해 주세요.'}},{status:503,headers:{'cache-control':'no-store'}}); }
  };
}
export default createHandler();
export const config = { path: '/api/v1/*' };
