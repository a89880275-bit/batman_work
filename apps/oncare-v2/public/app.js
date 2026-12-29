import {createWorkspace,sortDepartmentOptions} from './clinical-ui.js';
import {renderAnonymousHelp} from './help.js';
import {renderDepartmentLogin,editExternalDepartment} from './department-login.js';
import {renderEmrAdmin,departmentSelector,emrEntry} from './emr.js';
import{renderInventory}from'./inventory.js';
import { mountNotifications,stopNotifications,renderNotificationAdmin,openNotificationPreferences,activateNotificationSound } from './notifications.js';
import { renderPortal,renderGuideAdmin,clearPortalRetry } from './portal.js';
import { renderRepairs,openRepairDetail } from './repairs.js';
import {renderWeeklyReport} from './weekly-report.js';
import {renderExecutive} from './executive-insight.js';
import {renderEquipment,kinds as equipmentKinds} from './equipment.js';
import {renderPurchases} from './purchases.js';
const state={user:null,csrf:null,env:'LOCAL',section:'repairs',page:1,query:'',message:null};
const root=document.querySelector('#app'),dialog=document.querySelector('#editor');
const labels={'emr-departments':'EMR 부서 현황','emr-devices':'PC 현황관리','emr-locations':'장소관리','emr-auth-logs':'EMR 인증이력',users:'사용자 관리',departments:'부서 관리','work-types':'업무구분 관리','equipment-types':'장비구분 관리','progress-codes':'세부 진행상태','symptom-templates':'장애 증상 문구','resolution-templates':'처리 문구',settings:'시스템 설정','audit-logs':'감사로그','selfcare-guides':'자가조치 가이드 관리','notification-settings':'알림 운영설정'};
const roles={DEPARTMENT:'현장 부서',TECHNICIAN:'수리팀',ADMIN:'관리자',MANAGER_VIEWER:'팀장·임원'};
const categories={WARD:'병동',OUTPATIENT:'외래',CLINICAL_SUPPORT:'진료지원',ADMINISTRATION:'행정',OTHER:'기타'};
const iconNames=['pc','monitor','printer','label','barcode','laptop','tablet','network','keyboard','mouse','device'];
function node(tag,attrs={},...children){const element=document.createElement(tag);for(const [key,value] of Object.entries(attrs)){
  if(key.startsWith('on'))element.addEventListener(key.slice(2),value);else if(key==='class')element.className=value;else if(key==='text')element.textContent=value;
  else if(value!==false&&value!=null)element.setAttribute(key,value===true?'':String(value));
}for(const child of children.flat(Infinity))if(child!==null&&child!==undefined)element.append(child instanceof Node?child:document.createTextNode(String(child)));return element;}
function button(text,fn,cls='',disabled=false){return node('button',{type:'button',class:cls,disabled,onclick:fn},text);}
function brand(){return node('div',{class:'brand'},node('img',{src:'/assets/ilsan-cha-logo.svg',alt:'일산차병원'}),node('span',{class:'wordmark'},'OnCare',node('sup',{},'+')));}
function date(value){return value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'—';}
function message(text,error=true){state.message={text,error};const box=document.querySelector('#message');if(box){box.replaceChildren(node('div',{class:error?'error':'success',role:error?'alert':'status'},text));}}
async function api(path,method='GET',body,refresh=true,options={}){
  if(method!=='GET'&&!state.csrf)await csrf();
  const response=await fetch(`/api/v1${path}`,{method,signal:options.signal,credentials:'same-origin',headers:{...(location.pathname.includes('/help')?{'x-oncare-surface':'help'}:location.pathname.includes('/manager')?{'x-oncare-surface':'manager'}:{}),...(method==='GET'?{}:{'content-type':'application/json','x-csrf-token':state.csrf})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let payload;try{payload=await response.json();}catch{throw new Error('서버 응답을 확인할 수 없습니다.');}
  if(!response.ok){
    if(refresh&&payload.error?.code==='CSRF_REJECTED'){await csrf();return api(path,method,body,false,options);}
    const error=new Error(payload.error?.message||'요청을 처리하지 못했습니다.');error.code=payload.error?.code;error.status=response.status;
    if(response.status===401&&!['/auth/login','/auth/department/login'].includes(path)){stopNotifications('세션 만료');state.user=null;renderLogin('세션이 만료되었습니다. 다시 로그인해 주세요.');}
    throw error;
  }
  return payload.data;
}
async function csrf(){const data=await api('/auth/csrf');state.csrf=data.csrf_token;}
async function me(){const result=await api('/auth/me');state.user=result.user;state.env=result.app_env;return result;}
function field(title,name,value='',options={}){
  let input;if(options.select){input=node('select',{name,required:options.required});for(const [key,label]of (/(^|_)department_id$/.test(name)&&!options.preserveOrder?sortDepartmentOptions(options.select):options.select)){const item=node('option',{value:key},label);item.selected=String(key)===String(value??'');input.append(item);}}
  else if(options.textarea)input=node('textarea',{name,maxlength:options.max||500,required:options.required},value||'');
  else input=node('input',{name,type:options.type||'text',value:value??'',required:options.required,readonly:options.readonly,maxlength:options.max||(options.type==='password'?128:100),
    ...(options.type==='password'?{autocomplete:options.autocomplete||'new-password',minlength:options.min||12}:{autocomplete:'off'}),...(options.type==='number'?{min:0,max:100000,step:1}:{})});
  if(options.type==='datetime-local')input.setAttribute('step','1');
  input.setAttribute('aria-label',title+(options.required?' *':''));
  return node('label',{class:options.full?'full':''},title+(options.required?' *':''),input);
}
function checkbox(title,name,checked){const input=node('input',{type:'checkbox',name});input.checked=checked;return node('label',{class:'check full'},input,title);}
function formData(form){return Object.fromEntries(new FormData(form));}
async function submit(form,work,errorNode){
  const btn=form.querySelector('[type=submit]');btn.disabled=true;errorNode.replaceChildren();
  try{await work();}catch(error){errorNode.append(node('div',{class:'error',role:'alert'},error.message));}finally{btn.disabled=false;}
}
function renderLogin(error=''){stopNotifications();
  const errorNode=node('div',{'aria-live':'polite'}),form=node('form',{class:'login-form form-stack'});
  form.append(node('h2',{},location.pathname.includes('/manager')?'전산팀 · 관리자 로그인':location.pathname.includes('/help')?'부서 조회 전용 로그인':'로그인'),field('로그인 아이디','login_id','',{required:true,max:64}),field('비밀번호','password','',{required:true,type:'password',min:1,autocomplete:'current-password'}),errorNode,node('button',{type:'submit',class:'primary'},'로그인'),node('p',{class:'notice'},'부서 공용 계정 또는 수리팀·관리자 개인 계정으로 로그인하세요. 실제 비밀번호는 채팅에 보내지 마세요.'));
  if(location.pathname.includes('/help'))renderDepartmentLogin(form,{node,field,api,initialError:error,onLogin:async result=>{state.csrf=result.csrf_token;await me();state.message=null;await render();}});
  else form.addEventListener('submit',event=>{event.preventDefault();submit(form,async()=>{const result=await api('/auth/login','POST',formData(form));state.csrf=result.csrf_token;state.notificationLogin=true;await me();state.message=null;await render();},errorNode);});
  root.replaceChildren(node('div',{class:'environment'},'OnCare 2.0 · 7단계 재고·거래·입고관리 · 기존 시연 앱과 분리'),node('main',{class:'login-page'},node('section',{class:'login-intro'},brand(),node('h1',{},'일산차병원',node('br'),'전산장비 통합관리'),node('p',{class:'muted'},'공통 계정과 기준정보를 서버에서 관리합니다.'),node('p',{class:'notice'},'현장 웹 수리 신청과 수리팀 업무일지를 사용할 수 있습니다. 장비 업무관리와 웹 알림을 사용할 수 있습니다.')),form));
  if(error)errorNode.append(node('div',{class:'error',role:'alert'},error));
}
async function logout(){stopNotifications('로그아웃');try{await api('/auth/logout','POST',{});clearPortalRetry();state.user=null;state.csrf=null;state.message=null;renderLogin();}catch(error){message(error.message);}}
function passwordForm(required=false){
  const form=node('form',{class:'form-stack'}),err=node('div',{'aria-live':'polite'});
  form.append(field('현재 비밀번호','current_password','',{type:'password',autocomplete:'current-password',required:true,min:1}),field('새 비밀번호','new_password','',{type:'password',required:true}),field('새 비밀번호 확인','confirm','',{type:'password',required:true}),err,node('button',{type:'submit',class:'primary'},'비밀번호 변경'));
  form.addEventListener('submit',event=>{event.preventDefault();submit(form,async()=>{
    const data=formData(form);if(data.new_password!==data.confirm)throw new Error('새 비밀번호 확인이 일치하지 않습니다.');
    const result=await api('/auth/change-password','POST',{current_password:data.current_password,new_password:data.new_password});state.csrf=result.csrf_token;dialog.close();await me();state.message={text:'비밀번호를 변경하고 다른 세션을 종료했습니다.',error:false};await render();
  },err);});return form;
}
function openDialog(title,content){dialog.replaceChildren(node('div',{class:'dialog-head'},node('h2',{},title),button('닫기',()=>dialog.close())),node('div',{class:'dialog-body'},content));if(!dialog.open)dialog.showModal();}
function renderChange(){root.replaceChildren(node('div',{class:'environment'},'최초 로그인 또는 관리자 초기화 후 비밀번호 변경이 필요합니다.'),node('main',{class:'change-page'},brand(),node('section',{class:'panel'},node('h1',{},'비밀번호 변경'),node('p',{class:'muted'},'12~128자의 새 비밀번호를 설정하세요. 변경 전에는 업무 API를 사용할 수 없습니다.'),passwordForm(true),button('로그아웃',logout))));}
function topActions(){return node('div',{class:'top-actions'},node('div',{class:'identity'},state.user.display_name,node('br'),node('small',{},`${roles[state.user.user_type]}${state.user.department_name?' · '+state.user.department_name:''}`)),button('비밀번호 변경',()=>openDialog('비밀번호 변경',passwordForm())),button('로그아웃',logout));}
function planned(text){return button(`${text} · 개발 예정`,()=>{},'',true);}
function messageBox(){const box=node('div',{id:'message',class:'global-message','aria-live':'polite'});if(state.message)box.append(node('div',{class:state.message.error?'error':'success',role:state.message.error?'alert':'status'},state.message.text));return box;}
async function render(){
  if(!state.user){renderLogin();return;}if(state.user.must_change_password){renderChange();return;}
  if(state.user.user_type==='DEPARTMENT'){stopNotifications();
    const content=node('main',{class:'staff-main'});root.replaceChildren(node('header',{class:'staff-header'},brand(),topActions()),node('div',{class:'environment'},state.env+' · 현장 웹 신청 · 접수 후 진행상태 확인 · 긴급 8750'),content);await renderPortal(content,{node,button,api,field,user:state.user});return;
  }
  const workItems=[['repairs','전체 업무일지']];
  const workRoutes=['repairs','repairs-pending','repairs-completed','repairs-history','repairs-mine','repairs-web'];
  const group=(id,label,icon,items)=>({id,label,icon,items:items.map(([key,label])=>({key,label}))});
  const groups=[group('work','업무관리','work',workItems),group('equipment','장비관리','equipment',[['equipment','장비 목록'],['equipment-installed','부서별 설치현황'],['equipment-movements','설치·이동·회수 이력'],['external-repairs','외부 수리관리'],['equipment-loans','대체 장비 관리'],...(state.user.user_type==='ADMIN'?[['vendors','업체정보 관리']]:[])]),group('purchase','구매 및 검수','purchase',[['purchases','거래명세서 · 입고'],['purchase-items','품목 관리'],['purchase-waiting','입고 장비 설치 대기']]),group('stock','재고 및 소모품','stock',[['inventory','재고관리']]),group('reports','통계 및 보고서','columns',[['weekly-work','주간 업무보고']])];
  const viewer=state.user.user_type==='MANAGER_VIEWER';
  if(viewer){groups.unshift(group('executive','Executive Insight','columns',[['executive','운영 종합현황']]));if(!location.hash)state.section='executive';groups[1].items=groups[1].items.filter(item=>item.key!=='repairs-mine');if(!groups.some(g=>g.items.some(item=>item.key===state.section))&&!workRoutes.filter(key=>key!=='repairs-mine').includes(state.section)){state.section='executive';history.replaceState(null,'','#executive');}}
  if(state.user.user_type==='TECHNICIAN')groups.push(group('department-support','부서 관리','settings',[['departments','부서 관리']]));
  if(state.user.user_type==='ADMIN')groups.unshift(group('executive','Executive Insight','columns',[['executive','운영 종합현황']]));
  if(state.user.user_type==='ADMIN')groups.push(group('settings','환경설정','settings',Object.entries(labels)));
  const currentGroup=groups.find(g=>g.items.some(i=>i.key===state.section))||(workRoutes.includes(state.section)?groups.find(g=>g.id==='work'):groups[0]),title=currentGroup.items.find(i=>i.key===state.section)?.label||'전체 업무일지';
  const shell=createWorkspace({n:node,b:button,brand,groups,selected:state.section,title,area:currentGroup.label,user:state.user,role:roles[state.user.user_type],env:state.env,onLogout:logout,onSelect:key=>{state.drilldown=null;state.section=key;state.page=1;state.query='';state.message=null;location.hash=key;render();},userActions:[button('사용자 정보',()=>openDialog('사용자 정보',node('p',{},state.user.display_name+' · '+roles[state.user.user_type]))),button('비밀번호 변경',()=>openDialog('비밀번호 변경',passwordForm())),...(viewer?[]:[button('알림 설정',()=>openNotificationPreferences()),button('알림음 설정',()=>activateNotificationSound())]),button('로그아웃',logout)]});
  const content=shell.content;content.append(messageBox());root.replaceChildren(shell.shell);
  mountNotifications({node,button,field,api,user:state.user,fromSession:state.notificationLogin,openRepair:async id=>{if(dialog.open){message('입력 중인 업무를 유지했습니다. 현재 창을 정리한 뒤 알림센터에서 업무를 열어 주세요.');return false;}state.section='repairs';location.hash=state.section;await render();await openRepairDetail(id);return true;}},shell.alertSlot);
  state.notificationLogin=false;
  const initialFilters=state.drilldown;state.drilldown=null;
  if(state.section==='executive')return renderExecutive(content,{node,button,api,user:state.user,navigate:(section,filters)=>{state.section=section;state.drilldown=filters;location.hash=section;render();},openRepair:async id=>{state.section='repairs';location.hash='repairs';await render();await openRepairDetail(id);}});
  if(state.section.startsWith('emr-'))return renderEmrAdmin(content,state.section.slice(4),{node,button,field,api,user:state.user,dialog,message});
  if(state.section==='weekly-work')return renderWeeklyReport(content,{node,button,field,api});
  if(state.section==='inventory')return renderInventory(content,{node,button,field,api,user:state.user,dialog,message,initialFilters});
  if(state.section==='notification-settings')return renderNotificationAdmin(content,{node,button,field,api});
  if(['purchases','purchase-items','purchase-waiting'].includes(state.section))return renderPurchases(content,{node,button,field,api,user:state.user,dialog,message,initialFilters},state.section);
  if(['equipment','equipment-installed','equipment-movements','external-repairs','equipment-loans','vendors'].includes(state.section))return renderEquipment(content,{node,button,field,api,user:state.user,dialog,message,initialFilters,openRepair:async id=>{dialog.close();state.section='repairs';await render();await openRepairDetail(id);}},state.section);
  if(state.section==='departments'&&state.user.user_type==='TECHNICIAN'){try{await renderAdmin(content);}catch(error){message(error.message);}return;}
  if(state.section.startsWith('repairs')||state.user.user_type!=='ADMIN'){
    return renderRepairs(content,{node,button,api,field,user:state.user,dialog,message,initialFilters},state.section==='repairs-pending'?'pending':state.section==='repairs-completed'?'completed':state.section==='repairs-history'?'history':state.section==='repairs-web'?'web':state.section==='repairs-mine'?'mine':'all');
  }
  if(state.section==='selfcare-guides')return renderGuideAdmin(content,{node,button,api,field,dialog,openDialog,message});
  try{await renderAdmin(content);}catch(error){if(state.user)message(error.message);}
}
async function allRecords(kind){let list=[],page=1;do{const response=await api(`/admin/${kind}?page=${page}`);list.push(...response.rows);if(list.length>=response.total)break;page++;if(page>100)throw new Error('검색 범위를 줄여 주세요.');}while(true);return list;}
function table(headers,rows){const body=node('tbody');for(const row of rows)body.append(node('tr',{},row.map((cell,index)=>node('td',{class:headers[index]?.secondary?'secondary':''},cell))));return node('div',{class:'table-scroll',tabindex:0,role:'region','aria-label':'가로 스크롤 표'},node('table',{},node('thead',{},node('tr',{},headers.map(h=>node('th',{scope:'col',class:h.secondary?'secondary':''},h.label||h)))),body));}
function badge(active){return node('span',{class:active?'badge':'badge off'},active?'사용':'중지');}
function pager(result){return node('div',{class:'pagination'},node('span',{},`총 ${result.total}개 · ${result.page}페이지`),node('div',{class:'actions'},button('이전',()=>{state.page--;render();},'',state.page<=1),button('다음',()=>{state.page++;render();},'',state.page*result.limit>=result.total)));}
async function renderAdmin(content){
  const section=state.section;if(!labels[section]){state.section='users';return render();}
  const heading=node('div',{class:'heading'},node('div',{},node('h1',{},labels[section]),node('p',{},'변경사항은 서버에서 검증하고 감사 이력에 기록합니다.')));
  if(!['settings','audit-logs'].includes(section))heading.append(button('신규 등록',()=>section==='users'?editUser():editCode(section), 'primary'));
  content.append(heading);
  const panel=node('section',{class:'panel'});content.append(panel);
  if(section==='settings')return renderSettings(panel);
  if(section==='progress-codes'){
    const statuses=await api('/reference/work-statuses');panel.append(node('h2',{},'기본 상태 · 변경 불가'),table(['코드','상태'],statuses.map(r=>[r.code,r.name])),node('h2',{},'관리 가능한 세부 진행상태'));
  }
  const form=node('form',{class:'toolbar'}),input=node('input',{name:'q',value:state.query,placeholder:section==='audit-logs'?'작업 유형·대상 검색':'아이디·코드·명칭 검색','aria-label':'검색어',maxlength:80});
  form.append(input,node('button',{type:'submit'},'검색'));form.addEventListener('submit',e=>{e.preventDefault();state.query=input.value;state.page=1;render();});const loading=node('p',{class:'muted',role:'status'},'조회 중입니다.');panel.append(form,loading);
  let result;try{result=await api(`/admin/${section}?page=${state.page}&q=${encodeURIComponent(state.query)}`);}finally{loading.remove();}
  if(!result.rows.length)panel.append(node('div',{class:'empty'},'조회된 항목이 없습니다.'));
  else if(section==='users')panel.append(table([{label:'아이디'},{label:'사용자'},{label:'유형'},{label:'담당자 지정'},{label:'신규 알림'},{label:'부서'},{label:'상태'},{label:'최근 로그인',secondary:true},{label:'등록일',secondary:true},{label:'관리'}],result.rows.map(r=>[r.login_id,r.display_name,roles[r.user_type],r.is_assignable?'허용':'제외',r.receives_new_repair_alerts?'수신':'제외',r.department_name||'—',badge(r.active),date(r.last_login_at),date(r.created_at),node('div',{class:'actions'},button('수정',()=>editUser(r)),button('암호 초기화',()=>resetUser(r)),button('세션 종료',()=>revokeUser(r)),button('잠금 해제',async()=>{try{await api('/admin/emr/accounts/'+r.id+'/unlock','POST',{});message('로그인 잠금을 해제했습니다.',false);}catch(e){message(e.message);}}))])));
  else if(section==='audit-logs')panel.append(table(['일시','작업자','작업','결과','대상','상세'],result.rows.map(r=>[date(r.occurred_at),r.actor_name||'미인증/시스템',r.action,r.result,r.target_type,button('변경내역',()=>openDialog('감사 내역',node('div',{},node('p',{},`요청 ID: ${r.correlation_id}`),node('pre',{class:'audit-json'},JSON.stringify({before:r.before_value,after:r.after_value},null,2)))))])));
  else panel.append(table(['코드','명칭',...(section==='departments'?['구분','외부 신청']:[]),'순서','상태','관리'],result.rows.map(r=>[r.code,r.name,...(section==='departments'?[categories[r.category],r.external_help_allowed?'허용':'차단']:[]),r.sort_order,badge(r.active),node('div',{class:'actions'},...(state.user.user_type==='ADMIN'?[button('수정',()=>editCode(section,r))]:[]),...(section==='departments'&&state.user.user_type==='ADMIN'?[button('외부 조회 설정',()=>editExternalDepartment(r,{node,field,button,api,openDialog,dialog,message,refresh:render}))]:[]))])));
  panel.append(pager(result));
}
async function editUser(record){try{
  const departments=await allRecords('departments'),form=node('form',{}),grid=node('div',{class:'form-grid'}),err=node('div',{'aria-live':'polite'});
  grid.append(field('로그인 아이디','login_id',record?.login_id||'',{required:true,readonly:!!record,max:64}),field('사용자명','display_name',record?.display_name||'',{required:true}),field('사용자 유형','user_type',record?.user_type||'TECHNICIAN',{select:Object.entries(roles)}),field('소속 부서','department_id',record?.department_id||'',{select:[['','선택 안 함'],...departments.map(d=>[d.id,d.name+(d.active?'':' (중지)')])]}),checkbox('계정 사용','active',record?.active??true));
  grid.append(checkbox('수리업무 담당자 지정 허용','is_assignable',record?.is_assignable??true),checkbox('신규 수리신청 알림 수신','receives_new_repair_alerts',record?.receives_new_repair_alerts??true));
  const roleInput=grid.querySelector('[name=user_type]'), flags=['is_assignable','receives_new_repair_alerts'];
  const syncRole=()=>{const enabled=['ADMIN','TECHNICIAN'].includes(roleInput.value);for(const key of flags){const input=grid.querySelector('[name='+key+']');if(!enabled)input.checked=false;input.disabled=!enabled;}};
  roleInput.addEventListener('change',syncRole);syncRole();
  if(!record)grid.append(field('최초 임시 비밀번호','password','',{type:'password',required:true,full:true}));
  form.append(grid,node('p',{class:'notice'},'부서 계정은 소속 부서를 지정하세요. 신규·초기화 계정은 첫 로그인에서 비밀번호를 변경해야 합니다. 사용자 수정 시 기존 세션이 종료됩니다.'),err,node('div',{class:'dialog-actions'},button('취소',()=>dialog.close()),node('button',{type:'submit',class:'primary'},'저장')));
  form.addEventListener('submit',event=>{event.preventDefault();submit(form,async()=>{const data=formData(form);data.active=form.elements.active.checked;for(const key of flags)data[key]=form.elements[key].checked;data.department_id=data.department_id||null;if(record)data.expected_version=record.version;await api('/admin/users'+(record?'/'+record.id:''),record?'PATCH':'POST',data);dialog.close();await me();state.message={text:'사용자를 저장했습니다.',error:false};await render();},err);});openDialog(record?'사용자 수정':'사용자 등록',form);
}catch(error){message(error.message);}}
async function editCode(kind,record){try{
  const form=node('form',{}),grid=node('div',{class:'form-grid'}),err=node('div',{'aria-live':'polite'});
  grid.append(field(kind==='departments'&&state.user.user_type==='TECHNICIAN'?'부서코드 (선택 · 미입력 시 자동 발급)':'코드','code',record?.code||'',{required:state.user.user_type==='ADMIN',readonly:!!record,max:48}),field('명칭','name',record?.name||'',{required:true}),field('표시 순서','sort_order',record?.sort_order??0,{type:'number',required:true}),checkbox('사용','active',record?.active??true));
  if(kind==='progress-codes')grid.append(checkbox('현장 공개 가능한 세부 진행상태','portal_visible',record?.portal_visible??false));
  if(kind==='departments')grid.append(field('부서구분','category',record?.category||'OTHER',{select:Object.entries(categories)}));
  if(kind==='equipment-types')grid.append(field('아이콘 식별자','icon_id',record?.icon_id||'device',{select:iconNames.map(x=>[x,x])}));
  if(kind==='work-types')grid.append(field('장비 작업 처리 유형','operation_kind',record?.operation_kind||'OTHER',{select:Object.entries(equipmentKinds)}));
  if(kind.endsWith('templates')){const equipment=await allRecords('equipment-types');grid.append(field('장비구분','equipment_type_id',record?.equipment_type_id||'',{select:[['','공통 문구'],...equipment.map(e=>[e.id,e.name])]}),field('문구 내용','body',record?.body||'',{required:true,textarea:true,max:1000,full:true}));}
  grid.append(field('비고','notes',record?.notes||'',{textarea:true,full:true,max:500}));form.append(grid,err,node('div',{class:'dialog-actions'},button('취소',()=>dialog.close()),node('button',{type:'submit',class:'primary'},'저장')));
  if(kind==='departments')grid.append(checkbox('외부 비로그인 수리신청 허용','external_help_allowed',record?.external_help_allowed??true));
  form.addEventListener('submit',event=>{event.preventDefault();submit(form,async()=>{const data=formData(form);if(kind==='departments')data.external_help_allowed=form.elements.external_help_allowed.checked;data.sort_order=Number(data.sort_order);data.active=form.elements.active.checked;if(kind==='progress-codes')data.portal_visible=form.elements.portal_visible.checked;if(Object.hasOwn(data,'equipment_type_id'))data.equipment_type_id=data.equipment_type_id||null;if(record)data.expected_version=record.version;await api('/admin/'+kind+(record?'/'+record.id:''),record?'PATCH':'POST',data);dialog.close();state.message={text:'저장했습니다.',error:false};await render();},err);});openDialog(labels[kind]+(record?' 수정':' 등록'),form);
}catch(error){message(error.message);}}
function resetUser(record){const form=node('form',{class:'form-stack'}),err=node('div',{'aria-live':'polite'});form.append(node('p',{},`${record.login_id}의 기존 세션을 종료하고 다음 로그인에서 암호 변경을 요구합니다.`),field('새 임시 비밀번호','password','',{type:'password',required:true}),err,node('button',{type:'submit',class:'primary'},'초기화'));form.addEventListener('submit',event=>{event.preventDefault();submit(form,async()=>{await api(`/admin/users/${record.id}/reset-password`,'POST',{password:form.elements.password.value,expected_version:record.version});dialog.close();await me();state.message={text:'비밀번호를 초기화했습니다.',error:false};await render();},err);});openDialog('비밀번호 초기화',form);}
function revokeUser(record){openDialog('기존 세션 강제 종료',node('div',{},node('p',{},`${record.login_id}의 모든 세션을 종료합니다.`),button('강제 종료',async()=>{try{await api(`/admin/users/${record.id}/revoke-sessions`,'POST',{});dialog.close();await me();state.message={text:'기존 세션을 종료했습니다.',error:false};await render();}catch(error){dialog.close();message(error.message);}},'danger')));}
async function renderSettings(panel){
  const rows=(await api('/admin/settings')).filter(x=>x.key!=='inventory_cutover_policy'),names={time_zone:'표시 시간대',notification_poll_seconds:'향후 웹 알림 조회 간격 (초)',reminder_minutes:'향후 미접수 재알림 (분)',long_pending_days:'장기 미완료 기준 (일)',maintenance_banner:'안내 문구'};
  panel.append(node('p',{class:'notice'},'실제 알림 주기·재알림은 알림 운영설정 메뉴에서 관리합니다. 이 화면의 이전 단계 조회간격은 읽기 전용 참고값입니다. 미확정 운영정책은 별도로 확인하세요.'));
  for(const row of rows){const form=node('form',{class:'settings-row'}),input=node('input',{name:'value',type:['maintenance_banner','time_zone'].includes(row.key)?'text':'number',value:row.value??'',readonly:row.locked,maxlength:200,'aria-label':names[row.key]||row.key});
    if(row.value===null)input.placeholder='미설정';form.append(node('label',{},names[row.key]||row.key),input,node('button',{type:'submit',disabled:row.locked},row.locked?'고정':'저장'));
    form.addEventListener('submit',e=>{e.preventDefault();submit(form,async()=>{const value=row.key==='maintenance_banner'?input.value:(input.value===''?null:Number(input.value));await api(`/admin/settings/${row.key}`,'PATCH',{value,expected_version:row.version});state.message={text:'설정을 저장했습니다.',error:false};await render();},document.querySelector('#message'));});panel.append(form);
  }
}
const hash=location.hash.slice(1);if(Object.hasOwn(labels,hash)||['executive','repairs','repairs-pending','repairs-completed','repairs-history','repairs-web','repairs-mine','equipment','equipment-installed','equipment-movements','external-repairs','equipment-loans','vendors','inventory','purchases','purchase-items','purchase-waiting','weekly-work'].includes(hash))state.section=hash;
window.addEventListener('hashchange',()=>{if(location.pathname.replace(/\/$/,'')==='/ichacare911/help'&&new URLSearchParams(location.hash.slice(1)).has('context'))location.reload();});
const anonymousHandled=location.pathname.replace(/\/$/,'')==='/ichacare911/help'&&!new URLSearchParams(location.search).has('view')?await renderAnonymousHelp({root,node,button,field,api}):false;
if(!anonymousHandled){try{if(location.pathname.replace(/\/$/,'').endsWith('/emr-auth'))await emrEntry({api,node,root});await csrf();await me();if(state.user.auth_method==='EMR_VERIFIED'&&location.pathname.includes('/help'))await departmentSelector({api,node,root,user:state.user});await me();await render();}catch(error){renderLogin(error.status===401?'':error.message);}




}

document.addEventListener('pointerdown',e=>{document.querySelectorAll('.user-menu[open],.notification-menu[open],.column-picker[open]').forEach(menu=>{if(!menu.contains(e.target))menu.open=false;});});
