// Shared contract helpers are not authentication. No local file or client claim grants access.
import{isIP}from'node:net';import{assert,denied,invalid,AppError}from'./errors.mjs';import * as v from'./validation.mjs';
export function parseEmrLaunchReference(body){
 v.fields(body,['schema_version','request_id','current_department_code','department_candidates','pc']);assert(body.schema_version==='1',invalid());v.uuid(body.request_id);const current=v.text(body.current_department_code,48,{required:true});
 assert(Array.isArray(body.department_candidates)&&body.department_candidates.length>0&&body.department_candidates.length<=50,invalid());
 const departments=body.department_candidates.map(d=>{v.fields(d,['department_code','department_name','last_login_at']);const code=v.text(d.department_code,48,{required:true}),name=v.text(d.department_name,100,{required:true});assert(/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(code),invalid());assert(typeof d.last_login_at==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(d.last_login_at)&&Number.isFinite(Date.parse(d.last_login_at))&&new Date(d.last_login_at.slice(0,19)+'Z').toISOString().slice(0,19)===d.last_login_at.slice(0,19),invalid());return{code,name,last_login_at:new Date(d.last_login_at).toISOString()};});
 assert(new Set(departments.map(d=>d.code.toUpperCase())).size===departments.length&&departments.some(d=>d.code===current),invalid());v.fields(body.pc,['computer_name','ip_address']);const device={computer_name:v.text(body.pc.computer_name,150,{required:true}),ip_address:v.text(body.pc.ip_address,45,{required:true})};assert(isIP(device.ip_address)>0,invalid());
 return{request_id:body.request_id,current_department_code:current,departments,device};
}
export function createHospitalEmrTrust({authenticateBridge,verifyEmrLogin,verifyRequestContext,metadataApproved=false}={}){
 const configured=()=>assert(typeof authenticateBridge==='function'&&typeof verifyEmrLogin==='function'&&typeof verifyRequestContext==='function'&&metadataApproved===true,new AppError(503,'EMR_HOSPITAL_NOT_CONFIGURED','병원 인증 및 내부정보 처리 승인이 확인되지 않았습니다.'));
 return Object.freeze({mode:'HOSPITAL',allowInternalMetadata:metadataApproved===true,
  async verifyIssue(request,body){
   configured();const bridge=await authenticateBridge(request);assert(bridge&&typeof bridge.issuer==='string'&&bridge.issuer.trim(),denied());const reference=parseEmrLaunchReference(body);
   const verified=await verifyEmrLogin({request,bridge,reference});assert(verified&&Array.isArray(verified.departments),denied());
   // Authoritative names, current department, login times and device identity come only from the hospital verifier.
   const codes=new Set(reference.departments.map(d=>d.code));const departments=verified.departments.filter(d=>d.active!==false&&codes.has(d.code)).map(d=>({code:d.code,name:d.name,...(d.last_login_at?{last_login_at:d.last_login_at}:{})}));
   assert(departments.some(d=>d.code===verified.current_department),denied());assert(verified.device?.stable_id,new AppError(403,'EMR_DEVICE_ID_REQUIRED','병원에서 검증된 단말 식별정보가 필요합니다.'));
   assert(typeof verified.grant_id==='string'&&verified.grant_id.trim(),denied());
   return{issuer:bridge.issuer,grant_id:verified.grant_id,departments,current_department:verified.current_department,device:{...verified.device}};
  },
  async verifyNetwork(request,context){try{configured();return(await verifyRequestContext({request,context}))===true;}catch{return false;}}
 });
}
