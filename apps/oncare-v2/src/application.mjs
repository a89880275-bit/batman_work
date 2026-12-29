import {createHelpHandler} from './help-context.mjs';
import * as externalLogin from './external-department-login.mjs';
import * as emr from './emr.mjs';
import{inventoryApi}from'./inventory-api.mjs';
import { randomUUID } from 'node:crypto';
import { loadConfig } from './config.mjs';
import { createDatabase } from './database.mjs';
import { AppError, assert, denied, invalid, unavailable } from './errors.mjs';
import { cookies,cookie,newCsrf,checkCsrf,hashPassword } from './security.mjs';
import { login,authenticate,logout,changePassword } from './auth.mjs';
import * as store from './store.mjs';
import * as v from './validation.mjs';
import * as repairs from './repairs.mjs';
import { exportRepairs } from './repair-export.mjs';
import {weeklyReport} from './weekly-report.mjs';
import {executiveOverview} from './executive-insight.mjs';
import {exportWeeklyReport} from './weekly-report-export.mjs';
import * as portal from './portal.mjs';
import * as notifications from './notifications.mjs';
import * as equipment from './equipment.mjs';
import {exportEquipment} from './equipment-export.mjs';
import * as purchases from './purchases.mjs';
import {exportPurchase} from './purchase-export.mjs';
import {purchaseReport} from './purchase-reports.mjs';
import {mappingHistory,quickItem} from './purchase-mapping.mjs';
const corsMethods=['POST','PUT','PATCH','DELETE'];
function userView(actor) {
  const {credential_version,session_hash,emr_context,emr_valid_until,emr_network_verified,...user}=actor;return {...user,capabilities:emr.capabilities(actor),...(actor.auth_method==='EMR_VERIFIED'?{emr_departments:emr_context?.departments,emr_current:emr_context?.selected,emr_pc:emr_network_verified?emr_context?.device:{}}: {})};
}
export function createApplication({config=loadConfig(),db=createDatabase(config),emrTrust=null}={}) {
  if(emrTrust?.mode==='MOCK'&&config.appEnv==='PRODUCTION')throw new Error('Mock EMR provider is forbidden in production.');
  const baseConfig=config;
  return {config,db,async handle(request,connection={}) {
    if(new URL(request.url).pathname.startsWith('/api/v1/help/'))return createHelpHandler({db,config:baseConfig})(request,connection);
    const surface=request.headers.get('x-oncare-surface');
    const config=['help','manager'].includes(surface)?{...baseConfig,cookieName:baseConfig.cookieName+'-'+surface,csrfCookieName:baseConfig.csrfCookieName+'-'+surface}:baseConfig;
    const correlationId=randomUUID(), headers=new Headers({'content-type':'application/json; charset=utf-8','cache-control':'no-store',
      'x-content-type-options':'nosniff','x-request-id':correlationId,'content-security-policy':"default-src 'none'; frame-ancestors 'none'",'referrer-policy':'no-referrer'});
    const respond=(data,status=200)=>new Response(JSON.stringify({data,meta:{request_id:correlationId}}),{status,headers});
    const attachCsrf=()=>{const value=newCsrf(config);headers.append('set-cookie',cookie(config.csrfCookieName,value,config,3600));return value;};
    const attachSession=raw=>headers.append('set-cookie',cookie(config.cookieName,raw,config,config.absoluteSeconds));
    let auditActor, auditTarget;
    try {
      const url=new URL(request.url), route=url.pathname.replace(/\/$/,'');
      assert(url.origin===config.origin,new AppError(403,'ORIGIN_REJECTED','서버 주소 설정을 확인해 주세요.'));
      assert(route.startsWith('/api/v1/'),store.notFound());
      assert(config.secret,unavailable());
      const jar=cookies(request.headers.get('cookie')||'');
      // 로그인 전 CSRF 발급만 공개하며 DB·계정 정보를 반환하지 않습니다.
      if (request.method==='GET'&&route==='/api/v1/auth/csrf') return respond({csrf_token:attachCsrf()});
      if (corsMethods.includes(request.method)&&route!=='/api/v1/auth/emr/token') checkCsrf(request,config,jar);
      let body;
      if (corsMethods.includes(request.method)) {
        assert(request.headers.get('content-type')?.split(';')[0].trim()==='application/json',new AppError(415,'JSON_REQUIRED','JSON 요청만 허용합니다.'));
        const raw=await request.text();assert(Buffer.byteLength(raw)<=(route.startsWith('/api/v1/inventory/')?6291456:((route.startsWith('/api/v1/purchases')||route.startsWith('/api/v1/purchase-receipts/'))?262144:16384)),new AppError(413,'BODY_TOO_LARGE','요청이 너무 큽니다.'));
        try { body=JSON.parse(raw); } catch { throw invalid('JSON 형식을 확인해 주세요.'); }
        assert(body&&typeof body==='object'&&!Array.isArray(body),invalid());
      }
      const environment=(await db.query('SELECT name FROM app_environment WHERE singleton=true')).rows[0];
      assert(environment?.name===config.appEnv,unavailable());
      if(request.method==='POST'&&route==='/api/v1/auth/emr/token'){try{return respond(await emr.issue(db,config,emrTrust,request,body,correlationId),201);}catch(e){await db.transaction(tx=>store.audit(tx,null,'EMR_ISSUE_REJECTED','emr',null,null,null,'FAILURE',correlationId)).catch(()=>{});throw e;}}
      if(request.method==='POST'&&route==='/api/v1/auth/emr/exchange'){const result=await emr.exchange(db,config,emrTrust,request,body,correlationId);attachSession(result.session);return respond({csrf_token:attachCsrf()});}
      if(request.method==='GET'&&route==='/api/v1/auth/department/options')return respond(await externalLogin.options(db,config,url));
      if(request.method==='POST'&&route==='/api/v1/auth/department/login'){const result=await externalLogin.departmentLogin(db,config,body,correlationId,surface);if(result.error)throw result.error;attachSession(result.session);return respond({user:result.user,csrf_token:attachCsrf()});}
      if (request.method==='POST'&&route==='/api/v1/auth/login') {
        const result=await login(db,config,body,correlationId,surface);if(result.error)throw result.error;
        attachSession(result.session);return respond({user:result.user,csrf_token:attachCsrf()});
      }
      const passiveNotification=(request.method==='GET'&&['/api/v1/notifications/poll','/api/v1/notifications/unread-count'].includes(route))||(request.method==='POST'&&(/^\/api\/v1\/notifications\/\d+\/claim$/.test(route)||route==='/api/v1/notifications/lease-release'));
      const actor=await authenticate(db,config,jar[config.cookieName],{touch:!passiveNotification});
      actor.emr_network_verified=actor.auth_method==='EMR_VERIFIED'&&Boolean(await emrTrust?.verifyNetwork?.(request,actor.emr_context));
      if(surface==='help')assert(actor.user_type==='DEPARTMENT',denied());
      if(surface==='manager')repairs.managerRead(actor);
      auditActor=actor;
      if(route==='/api/v1/auth/emr/departments'&&request.method==='GET'){assert(actor.auth_method==='EMR_VERIFIED',denied());return respond(await emr.allowedDepartments(db,actor));}
      if(route==='/api/v1/auth/emr/select-department'&&request.method==='POST'){const r=await emr.selectDepartment(db,config,emrTrust,request,actor,body,correlationId);attachSession(r.session);return respond({csrf_token:attachCsrf()});}
      if(route.startsWith('/api/v1/admin/emr/'))return respond(await emr.admin(db,actor,route.slice('/api/v1/admin/emr/'.length),request.method,body,correlationId,config,url.searchParams));
      const target=route.match(/^\/api\/v1\/admin\/(users|departments|work-types|equipment-types|progress-codes|symptom-templates|resolution-templates|settings)(?:\/([a-z0-9_-]+))?/i);
      if(target&&corsMethods.includes(request.method))auditTarget={type:target[1],id:target[2]||null};
      if (request.method==='GET'&&route==='/api/v1/auth/me') return respond({user:userView(actor),app_env:config.appEnv});
      if (request.method==='POST'&&route==='/api/v1/auth/logout') {
        v.fields(body,[]);const result=await logout(db,actor,correlationId);headers.append('set-cookie',cookie(config.cookieName,'',config,0));
        headers.append('set-cookie',cookie(config.csrfCookieName,'',config,0));return respond(result);
      }
      if (request.method==='POST'&&route==='/api/v1/auth/change-password') {
        const result=await changePassword(db,config,actor,body,correlationId);attachSession(result.session);
        return respond({user:result.user,csrf_token:attachCsrf()});
      }
      assert(!actor.must_change_password,new AppError(403,'PASSWORD_CHANGE_REQUIRED','먼저 비밀번호를 변경해 주세요.'));
      if(actor.user_type==='MANAGER_VIEWER'){
        // Only declared read surfaces are available. Existing personal account routes return above.
        const readable=/^\/api\/v1\/(repairs|equipment|external-repairs|equipment-loans|vendors|purchases|purchase-items|inventory|reference)(\/|$)/.test(route)
          || route==='/api/v1/reports/weekly-work'||route==='/api/v1/executive/overview';
        assert(request.method==='GET'&&readable,denied());
      }
      const externalAccount=route.match(/^\/api\/v1\/admin\/departments\/([0-9a-f-]+)\/external-login\/account$/i);
      if(externalAccount&&request.method==='POST')return respond(await externalLogin.issueAccount(db,actor,externalAccount[1],body,correlationId),201);
      const externalDepartment=route.match(/^\/api\/v1\/admin\/departments\/([0-9a-f-]+)\/external-login$/i);
      if(externalDepartment){if(request.method==='GET')return respond(await externalLogin.adminView(db,actor,externalDepartment[1]));if(request.method==='PATCH')return respond(await externalLogin.configure(db,actor,externalDepartment[1],body,correlationId));throw store.notFound();}
      if(route==='/api/v1/executive/overview'){assert(request.method==='GET',denied());return respond(await executiveOverview(db,actor,url.searchParams));}
      if(request.method==='GET'&&route==='/api/v1/reports/weekly-work'){
        const report=await weeklyReport(db,actor,url.searchParams);
        return respond({...report,xlsxBase64:exportWeeklyReport(report).toString('base64')});
      }
      if(route.startsWith('/api/v1/inventory/')){(request.method==='GET'?repairs.managerRead:repairs.staff)(actor);if(corsMethods.includes(request.method))auditTarget={type:'inventory',id:null};return await inventoryApi({db,actor,url,method:request.method,body,respond,headers});}
      if(/^\/api\/v1\/(purchases|purchase-items|purchase-receipts|purchase-dispatches)(\/|$)/.test(route)){
        (request.method==='GET'?repairs.managerRead:repairs.staff)(actor);const method=request.method,p=route.slice('/api/v1'.length);
        if(corsMethods.includes(method))auditTarget={type:'purchases',id:null};
        if(method==='GET'&&p==='/purchases/references')return respond(await purchases.refs(db,actor));
        if(method==='GET'&&p==='/purchases/mappings')return respond(await mappingHistory(db,actor,url));
        if(method==='POST'&&p==='/purchase-items/quick')return respond(await quickItem(db,actor,body),201);
        if(method==='GET'&&['/purchases/reports','/purchases/reports/export'].includes(p)){const r=await purchaseReport(db,actor,url);if(p.endsWith('/export')){headers.set('content-type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');headers.set('content-disposition','attachment; filename="OnCare-purchase-report.xlsx"');return new Response(exportPurchase(r.rows,r.kind),{headers});}return respond(r);}
        if(method==='POST'&&p==='/purchase-items/bulk')return respond(await purchases.bulkItems(db,actor,body),201);
        if(method==='GET'&&p==='/purchases/installation-waiting')return respond(await purchases.installationWaiting(db,actor,url));
        if(method==='GET'&&p==='/purchases/export'){const result=await purchases.list(db,actor,url,true);headers.set('content-type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');headers.set('content-disposition','attachment; filename="OnCare-purchases.xlsx"');return new Response(exportPurchase(result.rows),{headers});}
        if(p==='/purchases'){if(method==='GET')return respond(await purchases.list(db,actor,url));if(method==='POST')return respond(await purchases.saveDocument(db,actor,null,body),201);}
        const vendor=p.match(/^\/purchases\/vendors\/([0-9a-f-]+)$/i);if(vendor&&method==='PATCH')return respond(await purchases.vendorDetails(db,actor,vendor[1],body));
        const item=p.match(/^\/purchase-items(?:\/([0-9a-f-]+))?$/i);if(item){if(method==='GET'&&!item[1])return respond((await purchases.refs(db,actor)).items);if(method==='POST'&&!item[1])return respond(await purchases.saveItem(db,actor,null,body),201);if(method==='PATCH'&&item[1])return respond(await purchases.saveItem(db,actor,item[1],body));}
        const receipt=p.match(/^\/purchase-receipts\/([0-9a-f-]+)\/(confirm|cancel|reinspect)$/i);if(receipt&&method==='POST')return respond(receipt[2]==='reinspect'?await purchases.reinspect(db,actor,receipt[1],body):await purchases.receiptAction(db,actor,receipt[1],receipt[2],body));
        const dispatch=p.match(/^\/purchase-dispatches\/([0-9a-f-]+)\/cancel$/i);if(dispatch&&method==='POST')return respond(await purchases.cancelDispatch(db,actor,dispatch[1],body));
        const doc=p.match(/^\/purchases\/([0-9a-f-]+)(?:\/(register|cancel|receipts|dispatches|assets|export))?$/i);if(doc){const[id,action]=[doc[1],doc[2]];if(method==='GET'&&action==='export'){const d=await purchases.detail(db,actor,id);headers.set('content-type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');headers.set('content-disposition','attachment; filename="OnCare-purchase-detail.xlsx"');return new Response(exportPurchase(d.lines,true),{headers});}if(method==='GET'&&!action)return respond(await purchases.detail(db,actor,id));if(method==='PATCH'&&!action)return respond(await purchases.saveDocument(db,actor,id,body));if(method==='POST'){if(['register','cancel'].includes(action))return respond(await purchases.documentAction(db,actor,id,action,body));if(action==='receipts')return respond(await purchases.receive(db,actor,id,body),201);if(action==='dispatches')return respond(await purchases.dispatch(db,actor,id,body),201);if(action==='assets')return respond(await purchases.linkAsset(db,actor,id,body),201);}}
        throw store.notFound();
      }
      if(/^\/api\/v1\/(equipment|vendors|external-repairs|equipment-loans)(\/|$)/.test(route)){
        (request.method==='GET'?repairs.managerRead:repairs.staff)(actor);const method=request.method,p=route.slice('/api/v1'.length);
        if(corsMethods.includes(method))auditTarget={type:'equipment_management',id:null};
        if(method==='GET'&&p==='/equipment/duplicates')return respond(await equipment.duplicateAssets(db,actor,url));
        if(method==='GET'&&['/equipment','/equipment/installed'].includes(p))return respond(await equipment.listAssets(db,actor,url,p.endsWith('/installed')));
        if(method==='GET'&&p==='/equipment/export'){const result=await equipment.listAssets(db,actor,url,url.searchParams.get('installed')==='true',true);headers.set('content-type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');headers.set('content-disposition','attachment; filename="OnCare-equipment.xlsx"');return new Response(exportEquipment(result.rows),{headers});}
        if(method==='GET'&&p==='/equipment/movements')return respond(await equipment.movementList(db,actor,url));
        if(method==='POST'&&p==='/equipment')return respond(await equipment.saveAsset(db,actor,null,body),201);
        if(method==='POST'&&p==='/equipment/work')return respond(await equipment.createWork(db,actor,body,correlationId),201);
        const stateAction=p.match(/^\/equipment\/([0-9a-f-]+)\/state$/i);if(stateAction&&method==='POST')return respond(await equipment.assetState(db,actor,stateAction[1],body));
        const job=p.match(/^\/equipment\/work\/([0-9a-f-]+)(?:\/(followup))?$/i);if(job){if(method==='GET'&&!job[2])return respond(await equipment.workDetail(db,actor,job[1]));if(method==='POST'&&job[2])return respond(await equipment.inspectionFollowup(db,actor,job[1],body,correlationId),201);}
        const eq=p.match(/^\/equipment\/([0-9a-f-]+)(?:\/(history))?$/i);if(eq){if(method==='GET')return respond(eq[2]?await equipment.assetHistory(db,actor,eq[1]):await equipment.detailAsset(db,actor,eq[1]));if(method==='PATCH'&&!eq[2])return respond(await equipment.saveAsset(db,actor,eq[1],body));}
        if(p==='/vendors'){if(method==='GET')return respond(await equipment.vendorList(db,actor,url));if(method==='POST')return respond(await equipment.saveVendor(db,actor,null,body),201);}
        const vendor=p.match(/^\/vendors\/([0-9a-f-]+)$/i);if(vendor&&method==='PATCH')return respond(await equipment.saveVendor(db,actor,vendor[1],body));
        if(p==='/external-repairs'&&method==='GET')return respond(await equipment.externalList(db,actor,url));
        const external=p.match(/^\/external-repairs\/([0-9a-f-]+)(?:\/(status))?$/i);if(external){if(method==='GET'&&!external[2])return respond(await equipment.externalDetail(db,actor,external[1]));if(method==='PATCH'&&external[2])return respond(await equipment.externalStatus(db,actor,external[1],body,correlationId));}
        if(p==='/equipment-loans'&&method==='GET')return respond(await equipment.loanList(db,actor,url));
        const loan=p.match(/^\/equipment-loans\/([0-9a-f-]+)$/i);if(loan&&method==='PATCH')return respond(await equipment.loanDue(db,actor,loan[1],body));
        throw store.notFound();
      }
      if(route==='/api/v1/notifications'||route.startsWith('/api/v1/notifications/')){
        notifications.staff(actor);const p=route.slice('/api/v1/notifications'.length),method=request.method;
        if(method==='GET'&&p==='')return respond(await notifications.list(db,actor,url));
        if(method==='GET'&&p==='/unread-count')return respond(await notifications.unreadCounts(db,actor));
        if(method==='GET'&&p==='/poll')return respond(await notifications.poll(db,actor,url));
        if(method==='POST'&&p==='/lease-release')return respond(await notifications.releaseLease(db,actor,body));
        if(p==='/preferences'){if(method==='GET')return respond(await notifications.preferences(db,actor));if(method==='PATCH')return respond(await notifications.savePreferences(db,actor,body));}
        if(method==='POST'&&p==='/read-all')return respond(await notifications.mark(db,actor,null,'all',body));
        const m=p.match(/^\/(\d+)\/(read|dismiss|claim)$/);if(method==='POST'&&m)return respond(m[2]==='claim'?await notifications.claim(db,actor,m[1],body):await notifications.mark(db,actor,m[1],m[2],body));
        throw store.notFound();
      }
      if(route==='/api/v1/admin/notification-settings'){
        if(request.method==='GET')return respond(await notifications.adminSettings(db,actor));
        if(request.method==='PATCH')return respond(await notifications.saveSettings(db,actor,body));
      }
      if(route.startsWith('/api/v1/portal/')){
        portal.department(actor);const method=request.method,p=route.slice('/api/v1/portal'.length);
        if(corsMethods.includes(method))await db.transaction(tx=>emr.writeGuard(tx,actor));
        if(method==='GET'&&p==='/locations')return respond(await emr.locations(db,actor));
        if(corsMethods.includes(method))auditTarget={type:'portal',id:null};
        if(method==='GET'&&p==='/equipment-types')return respond(await portal.equipmentTypes(db,actor));
        if(method==='GET'&&p==='/summary')return respond(await portal.summaryWeb(db,actor));
        const submission=p.match(/^\/submissions\/([0-9a-f-]+)$/i);if(submission&&method==='GET')return respond(await portal.submission(db,actor,submission[1]));
        const guide=p.match(/^\/guides(?:\/([0-9a-f-]+))?$/i);if(guide&&method==='GET')return respond(await portal.guides(db,actor,url,guide[1]));
        if(method==='POST'&&p==='/selfcare-results')return respond(await portal.selfcareResult(db,actor,body),201);
        if(p==='/repairs'){if(method==='POST')return respond(await portal.createWeb(db,actor,body,correlationId),201);if(method==='GET')return respond(await portal.listWeb(db,actor,url));}
        const item=p.match(/^\/repairs\/([0-9a-f-]+)(?:\/(cancel))?$/i);if(item){if(method==='PATCH'&&!item[2])return respond(await portal.editWeb(db,actor,item[1],body,correlationId));if(method==='GET'&&!item[2])return respond(await portal.detailWeb(db,actor,item[1]));if(method==='POST'&&item[2])return respond(await portal.cancelWeb(db,actor,item[1],body,correlationId));}
        throw store.notFound();
      }
      if(route==='/api/v1/admin/selfcare-guides'&&request.method==='GET')return respond(await portal.guideList(db,actor,url));
      const guideAdmin=route.match(/^\/api\/v1\/admin\/selfcare-guides(?:\/([0-9a-f-]+))?$/i);
      if(guideAdmin&&['POST','PATCH'].includes(request.method)){
        auditTarget={type:'selfcare_guides',id:guideAdmin[1]||null};
        assert((request.method==='POST'&&!guideAdmin[1])||(request.method==='PATCH'&&guideAdmin[1]),store.notFound());
        return respond(await portal.manageGuide(db,actor,guideAdmin[1]||null,body,correlationId),request.method==='POST'?201:200);
      }
      if(route==='/api/v1/repairs'||route.startsWith('/api/v1/repairs/')){
        (request.method==='GET'?repairs.managerRead:repairs.staff)(actor);
        if(corsMethods.includes(request.method))auditTarget={type:'repair_requests',id:null};
        const action=route.match(/^\/api\/v1\/repairs\/([0-9a-f-]+)(?:\/(start|complete|cancel|reopen|assign|history|accept))?$/i);
        if(request.method==='GET'&&route==='/api/v1/repairs/pending-web'){
          const pendingUrl=new URL(url);pendingUrl.searchParams.set('status','REQUESTED');pendingUrl.searchParams.set('request_source','WEB');if(!pendingUrl.searchParams.has('sort')){pendingUrl.searchParams.set('sort','requested_at');pendingUrl.searchParams.set('direction','asc');}
          return respond(await repairs.listRepairs(db,actor,pendingUrl));
        }
        if(request.method==='GET'&&route==='/api/v1/repairs/summary')return respond(await repairs.summaryRepairs(db,actor));
        if(request.method==='GET'&&route==='/api/v1/repairs/references')return respond(await repairs.repairReferences(db,actor));
        if(request.method==='GET'&&route==='/api/v1/repairs/export'){
          const result=await repairs.listRepairs(db,actor,url,true),bytes=exportRepairs(result.rows,url.searchParams.get('mode')==='daily'?'daily':url.searchParams.get('report_type')==='monthly'?'monthly':url.searchParams.get('mode')||'all');
          headers.set('content-type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');headers.set('content-disposition','attachment; filename="OnCare-worklog.xlsx"');return new Response(bytes,{headers});
        }
        if(request.method==='GET'&&route==='/api/v1/repairs')return respond(await repairs.listRepairs(db,actor,url));
        if(request.method==='POST'&&['/api/v1/repairs','/api/v1/repairs/quick-complete'].includes(route))return respond(await repairs.createRepair(db,actor,body,route.endsWith('/quick-complete'),correlationId),201);
        if(action){const [,id,operation]=action;
          if(request.method==='GET')return respond(operation==='history'?await repairs.historyRepair(db,actor,id):!operation?await repairs.detailRepair(db,actor,id):(()=>{throw store.notFound();})());
          if(request.method==='PATCH'&&!operation)return respond(await repairs.changeRepair(db,actor,id,'edit',body,correlationId));
          if(request.method==='POST'&&operation&&operation!=='history')return respond(await repairs.changeRepair(db,actor,id,operation,body,correlationId));
        }
        throw store.notFound();
      }
      if(actor.user_type==='TECHNICIAN'&&route==='/api/v1/admin/departments'){
        if(request.method==='GET')return respond(await store.listRecords(db,actor,'departments',v.pageParams(url),true));
        if(request.method==='POST')return respond(await store.saveRecord(db,actor,'departments',null,body,correlationId),201);
      }
      if (route.startsWith('/api/v1/admin/')) assert(actor.user_type==='ADMIN',denied());
      const params=v.pageParams(url), method=request.method;
      if (method==='GET'&&route==='/api/v1/health') return respond({status:'ok',app_env:config.appEnv,server_time:new Date().toISOString()});
      if (method==='GET'&&route==='/api/v1/health/db') {
        assert(actor.user_type==='ADMIN',denied());await db.query('SELECT 1');return respond({status:'connected'});
      }
      if (method==='GET'&&route==='/api/v1/system/settings') return respond(await store.getSettings(db,actor));
      if (method==='GET'&&route==='/api/v1/reference/work-statuses') return respond((await db.query('SELECT code,name,sort_order FROM work_statuses ORDER BY sort_order')).rows);
      const reference=route.match(/^\/api\/v1\/reference\/([a-z-]+)$/);
      if (reference&&method==='GET') return respond(await store.listRecords(db,actor,reference[1],params));
      if (route==='/api/v1/admin/users'&&method==='GET') return respond(await store.listUsers(db,actor,params));
      if (route==='/api/v1/admin/users'&&method==='POST') {
        v.fields(body,['login_id','display_name','user_type','department_id','active','password','is_assignable','receives_new_repair_alerts']);
        return respond(await store.saveUser(db,actor,null,body,await hashPassword(v.password(body.password)),correlationId),201);
      }
      const user=route.match(/^\/api\/v1\/admin\/users\/([0-9a-f-]+)(?:\/(reset-password|revoke-sessions))?$/i);
      if (user) {
        if (method==='PATCH'&&!user[2]) return respond(await store.saveUser(db,actor,user[1],body,null,correlationId));
        if (method==='POST'&&user[2]==='reset-password') {
          v.fields(body,['password','expected_version']);return respond(await store.resetPassword(db,actor,user[1],await hashPassword(v.password(body.password)),body.expected_version,correlationId));
        }
        if (method==='POST'&&user[2]==='revoke-sessions') {v.fields(body,[]);return respond(await store.forceLogout(db,actor,user[1],correlationId));}
      }
      if (route==='/api/v1/admin/settings'&&method==='GET') return respond(await store.getSettings(db,actor,true));
      const setting=route.match(/^\/api\/v1\/admin\/settings\/([a-z_]+)$/);
      if (setting&&method==='PATCH') return respond(await store.updateSetting(db,actor,setting[1],body,correlationId));
      if (route==='/api/v1/admin/audit-logs'&&method==='GET') return respond(await store.listAudit(db,actor,params));
      const code=route.match(/^\/api\/v1\/admin\/([a-z-]+)(?:\/([0-9a-f-]+))?$/i);
      if (code&&Object.hasOwn(store.registries,code[1])) {
        if (method==='GET'&&!code[2]) return respond(await store.listRecords(db,actor,code[1],params,true));
        if (method==='POST'&&!code[2]) return respond(await store.saveRecord(db,actor,code[1],null,body,correlationId),201);
        if (method==='PATCH'&&code[2]) return respond(await store.saveRecord(db,actor,code[1],code[2],body,correlationId));
      }
      throw store.notFound();
    } catch(error) {
      // 실패한 업무 트랜잭션은 되돌리고, 입력 본문 없이 실패 결과만 별도 감사합니다.
      if(auditActor&&auditTarget)await db.transaction(tx=>store.audit(tx,auditActor,'ADMIN_MUTATION_FAILURE',auditTarget.type,auditTarget.id,null,null,'FAILURE',correlationId)).catch(()=>{});
      let safe=error;
      if (error.code==='23505') safe=new AppError(409,'DUPLICATE_CODE','이미 등록된 아이디 또는 코드입니다.');
      else if (error.code==='23503'||error.code==='23514') safe=invalid('연결된 코드와 입력값을 확인해 주세요.');
      else if (!(error instanceof AppError)) safe=unavailable();
      return new Response(JSON.stringify({error:{code:safe.code,message:safe.message},request_id:correlationId}),{status:safe.status,headers});
    }
  }};
}


