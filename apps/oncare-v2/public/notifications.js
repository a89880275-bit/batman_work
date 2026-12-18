import {icon} from './clinical-ui.js';
let state=null;
const titles={NEW_WEB_REQUEST:'신규 신청',UNACCEPTED_REMINDER:'미접수 재알림',ASSIGNED:'담당자 지정',REASSIGNED:'담당자 변경',REQUEST_CANCELLED:'신청 취소'};
const fmt=x=>x?new Date(x).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'없음';
const isForeground=()=>document.visibilityState==='visible'&&document.hasFocus();
function browserId(){try{let id=localStorage.getItem('oncare-notification-browser-id');if(!id){id=crypto.randomUUID();localStorage.setItem('oncare-notification-browser-id',id);}return id;}catch{return crypto.randomUUID();}}
export function stopNotifications(reason='종료'){const s=state;if(!s)return;state=null;s.stopped=true;clearTimeout(s.timer);clearTimeout(s.retry);clearTimeout(s.delay);for(const timer of s.toastTimers?.values()||[])clearTimeout(timer.timeout);s.toastTimers?.clear();s.abort?.abort();s.release?.();s.channel?.close();s.audio?.close().catch(()=>{});s.root?.remove();s.toasts?.remove();s.dialog?.remove();window.removeEventListener('online',s.online);window.removeEventListener('focus',s.visible);document.removeEventListener('visibilitychange',s.visible);s.status=reason;}
export function mountNotifications(h,slot){if(!['ADMIN','TECHNICIAN'].includes(h.user.user_type)){stopNotifications();return;}if(state&&state.user.id!==h.user.id)stopNotifications();
 if(!state){const n=h.node,s=state={h,user:h.user,slot,browser:browserId(),tab:crypto.randomUUID(),cursor:'0',fromSession:Boolean(h.fromSession),primed:false,busy:false,leader:false,stopped:false,failures:0,lastOk:null,status:'연결 확인 중',prefs:null,settings:null,active:new Map(),toastItems:new Map(),toastTimers:new Map(),seenEvents:new Set(),retryClaims:new Map(),overflowEvents:new Set(),overflowUnlisted:0,locks:!!navigator.locks,audio:null,lastSound:0};
  s.root=n('div',{class:'notification-controls'});s.toasts=n('aside',{class:'notification-toasts','aria-label':'수리업무 알림','aria-live':'polite'});s.overflow=n('div',{class:'notification-overflow',hidden:true,'data-notification-overflow':'',role:'status'});s.toasts.append(s.overflow);s.dialog=n('dialog',{class:'notification-dialog'});document.body.append(s.toasts,s.dialog);
  try{s.channel=new BroadcastChannel('oncare-notification:'+h.user.id);s.channel.onmessage=async e=>{if(s.stopped)return;const m=e.data;if(m.type==='STATE'&&m.tab!==s.tab){s.lastLeader=Date.now();if(m.cursor){s.cursor=m.cursor;s.primed=true;}s.count=m.count;s.newCount=m.newCount;s.lastOk=m.lastOk;s.status=m.status;controls(s);}if(m.type==='HELLO'&&s.primed)s.channel?.postMessage({type:'STATE',tab:s.tab,cursor:s.cursor,count:s.count,newCount:s.newCount,lastOk:s.lastOk,status:s.status});if(m.type==='REFRESH'&&s.leader)refresh(s);if(m.type==='TAKEOVER'&&s.leader&&m.tab!==s.tab){if(m.reason!=='audio'&&isForeground()){refresh(s);return;}s.channel?.postMessage({type:'STATE',tab:s.tab,cursor:s.cursor,count:s.count,newCount:s.newCount,lastOk:s.lastOk,status:s.status});s.yieldUntil=Date.now()+10000;await releaseLease(s);s.abort?.abort();s.retryClaims.clear();s.release?.();s.leader=false;clearTimeout(s.timer);clearTimeout(s.retry);s.retry=setTimeout(()=>elect(s),11000);}};s.channel.postMessage({type:'HELLO',tab:s.tab});}catch{}
  s.online=()=>{s.failures=0;refresh(s);};s.visible=()=>{if(document.visibilityState==='visible'){s.channel?.postMessage({type:'TAKEOVER',tab:s.tab});if(s.leader)refresh(s);else{clearTimeout(s.retry);s.retry=setTimeout(()=>elect(s),250);}}};window.addEventListener('online',s.online);window.addEventListener('focus',s.visible);document.addEventListener('visibilitychange',s.visible);elect(s);
 }else{state.h=h;state.slot=slot;}
 slot.append(state.root);controls(state);
}
function request(s,path,method='GET',body,signal){return s.h.api('/notifications'+path,method,body,true,{signal});}
function controls(s){if(s.stopped)return;const {node:n,button:b}=s.h;const menuOpen=Boolean(s.root.querySelector('.notification-menu')?.open);
 const bell=b('',()=>center(s),'notification-bell');bell.append(icon('bell'),n('span',{},n('span',{class:'notification-bell-label'},'알림 '),s.count??'—'),n('span',{class:'notification-new-count',title:'신규 미확인'},n('span',{class:'notification-new-count-label'},'신규 미확인 '),s.newCount??'—'));bell.setAttribute('aria-label','알림 '+(s.count??'—')+' · 신규 미확인 '+(s.newCount??'—'));bell.title='알림센터 열기';
 const connection=n('span',{class:'connection connection-compact '+(s.failures?'offline':''),'data-notification-connection':'',title:s.status+' · 마지막 정상 조회 '+fmt(s.lastOk)},s.status);
 const menuAction=(label,fn)=>b(label,()=>{const current=s.root.querySelector('.notification-menu');if(current)current.open=false;return fn();});
 const more=n('details',{class:'notification-menu'},n('summary',{'aria-label':'알림 메뉴'},icon('settings')),n('div',{class:'notification-menu-body'},menuAction('알림 새로고침',()=>refresh(s)),menuAction('알림 설정',()=>preferences(s)),menuAction(s.audio?.state==='running'?'알림음 활성화됨':'알림음 활성화',()=>activateSound(s,true))));
 more.open=menuOpen;s.root.replaceChildren(connection,bell,more);
 if(s.notice)s.root.append(n('small',{'data-notification-notice':'',class:'notice',role:'status'},s.notice));
 if(s.failures)s.root.append(n('small',{class:'error'},'신규 알림 확인이 지연될 수 있습니다. 마지막 확인 건수를 유지합니다.'));
}
async function elect(s){if(s.stopped||s.leader||Date.now()<(s.yieldUntil||0))return;
 if(s.locks){await navigator.locks.request('oncare-notification-leader:'+s.user.id,{ifAvailable:true},async lock=>{if(!lock){if(!s.askedLeader){s.channel?.postMessage({type:'REFRESH',tab:s.tab});s.askedLeader=true;}return;}if(s.stopped)return;s.leader=true;if(!s.primed)s.cursor='0';let release;const held=new Promise(r=>release=r);s.release=release;refresh(s);await held;s.leader=false;clearTimeout(s.timer);});if(!s.stopped){clearTimeout(s.retry);s.retry=setTimeout(()=>elect(s),5000);}}
 else{if(s.lastLeader&&Date.now()-s.lastLeader<Math.max(45000,(s.settings?.poll_seconds||10)*2200)){s.retry=setTimeout(()=>elect(s),5000);return;}s.leader=true;refresh(s);}
}
async function releaseLease(s){if(s.locks)return;try{await request(s,'/lease-release','POST',{browser_id:s.browser,tab_id:s.tab});}catch{}}
function refresh(s){if(s.stopped)return;if(!s.leader){s.channel?.postMessage({type:'REFRESH',tab:s.tab});if(!s.locks){clearTimeout(s.retry);s.retry=setTimeout(()=>elect(s),250);}return;}if(s.busy)return;clearTimeout(s.timer);poll(s);}
async function poll(s){if(s.stopped||s.busy||!s.leader)return;s.busy=true;s.status='연결 확인 중';controls(s);s.abort=new AbortController();s.delay=setTimeout(()=>{if(s.busy&&!s.stopped){s.status='연결 지연';controls(s);}},5000);const deadline=setTimeout(()=>s.abort?.abort(),45000);
 try{const query=new URLSearchParams({browser_id:s.browser,tab_id:s.tab,cursor:s.cursor,bootstrap:String(!s.primed),from_session:String(s.fromSession),latest:'true',coordination:s.locks?'locks':'lease',visible:[...s.active.keys()].join(',')});const data=await request(s,'/poll?'+query,'GET',undefined,s.abort.signal);if(s.stopped||!s.leader)return;
  if(!data.leader){s.leader=false;s.status='다른 탭에서 확인 중';s.retry=setTimeout(()=>elect(s),5000);return;}
  s.count=data.unread_count;s.newCount=data.unread_new_request_count;const previousPrefs=s.prefs;s.prefs=data.preferences;applyPopupSettings(s,previousPrefs);s.settings=data.settings;s.lastOk=data.server_time;
  for(const item of data.updates||[])if(item.read_at||item.dismissed_at||item.resolved_at||item.status==='CANCELLED'||(['NEW_WEB_REQUEST','UNACCEPTED_REMINDER'].includes(item.event_type)&&item.status!=='REQUESTED'))removeToast(s,item.recipient_id);
  await showBatch(s,data);
  if(s.stopped||!s.leader)return;
  s.cursor=data.cursor;s.seenEvents.clear();s.primed=true;s.fromSession=false;s.failures=0;s.status='정상 연결';
  document.querySelectorAll('[data-notification-pending]').forEach(el=>el.textContent=(el.dataset.notificationPending==='number'?'':'신규 웹 신청 ')+(data.pending_web_count??''));
  s.channel?.postMessage({type:'STATE',tab:s.tab,cursor:s.cursor,count:s.count,newCount:s.newCount,lastOk:s.lastOk,status:s.status});
 }catch(e){if(s.stopped||!s.leader)return;if(e.status===401||e.status===403){stopNotifications('세션 만료');return;}s.failures++;s.status=navigator.onLine===false?'연결 끊김':'연결 끊김';controls(s);}
 finally{clearTimeout(s.delay);clearTimeout(deadline);s.busy=false;if(!s.stopped){controls(s);if(s.leader){const interval=(s.settings?.poll_seconds||10)*1000,backoff=Math.min(300000,interval*2**Math.min(s.failures,4));s.timer=setTimeout(()=>poll(s),s.failures?backoff:interval);}}}
}
const popupLimit=s=>Math.max(1,Math.min(3,Number(s.prefs?.popup_max_visible)||3));
const popupSeconds=s=>Math.max(1,Math.min(120,Number(s.prefs?.popup_auto_close_seconds)||15));
const compareEvents=(a,b)=>BigInt(a.event_id)>BigInt(b.event_id)?-1:BigInt(a.event_id)<BigInt(b.event_id)?1:0;
function overflow(s,item){s.overflowEvents.add(String(item.event_id));overflowSummary(s);}
function overflowSummary(s){const count=s.overflowEvents.size+s.overflowUnlisted;s.overflow.hidden=!count||!s.prefs?.popup_enabled;if(count){const{node:n,button:b}=s.h;s.overflow.replaceChildren(n('span',{},'팝업 표시 제한으로 '+count+'건을 알림센터에서 확인하세요.'),b('전체 알림 보기',()=>center(s)));}}
function orderToasts(s){const sorted=[...s.toastItems.entries()].sort((a,b)=>compareEvents(a[1],b[1]));s.toasts.append(...sorted.map(([id])=>s.active.get(id)),s.overflow);}
function removeToast(s,id){id=String(id);const timer=s.toastTimers.get(id);if(timer)clearTimeout(timer.timeout);s.toastTimers.delete(id);s.toastItems.delete(id);s.active.get(id)?.remove();s.active.delete(id);}
function startToastTimer(s,id){const old=s.toastTimers.get(id);if(old)clearTimeout(old.timeout);const timer={remaining:popupSeconds(s)*1000,started:performance.now(),paused:new Set(old?.paused||[]),timeout:null};s.toastTimers.set(id,timer);if(!timer.paused.size)timer.timeout=setTimeout(()=>removeToast(s,id),timer.remaining);}
function pauseToast(s,id,reason){const timer=s.toastTimers.get(id);if(!timer)return;if(!timer.paused.size){timer.remaining=Math.max(0,timer.remaining-(performance.now()-timer.started));clearTimeout(timer.timeout);}timer.paused.add(reason);}
function resumeToast(s,id,reason){const timer=s.toastTimers.get(id);if(!timer||!timer.paused.delete(reason)||timer.paused.size)return;timer.started=performance.now();timer.timeout=setTimeout(()=>removeToast(s,id),timer.remaining);}
function applyPopupSettings(s,previous){if(!s.prefs)return;const ordered=[...s.toastItems.entries()].sort((a,b)=>compareEvents(a[1],b[1]));for(const[id,item]of ordered.slice(s.prefs.popup_enabled?popupLimit(s):0)){overflow(s,item);removeToast(s,id);}if(previous&&previous.popup_auto_close_seconds!==s.prefs.popup_auto_close_seconds)for(const id of s.active.keys())startToastTimer(s,id);overflowSummary(s);}
async function showBatch(s,data){
 let sounded=false,otherChannels=0;
 for(const item of [...(data.events||[])].sort(compareEvents)){
  if(s.stopped||!s.leader)return;
  const event=String(item.event_id);
  if(s.seenEvents.has(event)||item.read_at||item.dismissed_at||item.resolved_at)continue;
  const desktop=!isForeground()&&s.prefs.browser_notification_enabled&&
   'Notification'in window&&Notification.permission==='granted';
  const canSound=s.prefs.sound_enabled&&['NEW_WEB_REQUEST','UNACCEPTED_REMINDER'].includes(item.event_type);
  const canPopup=s.prefs.popup_enabled&&!desktop;
  let evict;
  if(canPopup&&s.active.size>=popupLimit(s)){
   const oldest=[...s.toastItems.entries()].sort((a,b)=>compareEvents(a[1],b[1])).at(-1);
   if(compareEvents(item,oldest[1])>=0){overflow(s,item);s.seenEvents.add(event);continue;}
   evict=oldest;
  }else if(!canPopup&&(desktop||canSound)&&otherChannels>=popupLimit(s)){
   overflow(s,item);s.seenEvents.add(event);continue;
  }
  if(!canPopup&&!desktop&&!canSound){s.seenEvents.add(event);continue;}
  const attempt=s.retryClaims.get(event)||crypto.randomUUID();
  s.retryClaims.set(event,attempt);
  const claim=await request(s,'/'+item.recipient_id+'/claim','POST',{
   browser_id:s.browser,attempt_id:attempt,...(!s.locks?{tab_id:s.tab}:{})
  },s.abort.signal);
  if(s.stopped||!s.leader)return;
  s.retryClaims.delete(event);s.seenEvents.add(event);
  if(!claim.claimed)continue;
  const sent=desktop&&!isForeground()&&systemNotification(s,item);
  if(!sent&&s.prefs.popup_enabled){
   if(evict){overflow(s,evict[1]);removeToast(s,evict[0]);}
   if(s.active.size<popupLimit(s))toast(s,item);
   else overflow(s,item);
  }
  otherChannels++;
  if(canSound&&!sounded){sound(s);sounded=true;}
 }
 s.retryClaims.clear();
 s.overflowUnlisted+=Number(data.overflow_unlisted_count||0);
 overflowSummary(s);
}
const requestSources={EMR_CONTEXT:'EMR 연계',DIRECT_WEB:'웹 직접 접속',MOBILE_WEB:'모바일 접속',WEB:'웹 신청',PHONE:'전화접수',DIRECT:'전산팀 직접등록'};
async function openNotificationRepair(s,item){
 if(s.stopped)return;
 try{
  if(await s.h.openRepair(item.repair_id)){
   await request(s,'/'+item.recipient_id+'/read','POST',{});
   removeToast(s,item.recipient_id);refresh(s);
  }
 }catch(error){notice(s,error.message);}
}
function toast(s,item){
 const {node:n,button:b}=s.h,id=String(item.recipient_id);
 if(s.active.has(id))return;
 const isNew=item.event_type==='NEW_WEB_REQUEST';
 const fields=[['요청부서',item.department_name],['신청자',item.requester_name],
  ['내선번호',item.requester_extension],['장비구분',item.equipment_name],
  ['접수일시',fmt(item.requested_at)],['접수경로',requestSources[item.help_entry_channel||item.request_source]]];
 const details=n('dl',{class:'notification-toast-details'},...fields.flatMap(([label,value])=>
  [n('dt',{},label),n('dd',{},value||'—')]));
 const card=n('article',{class:'notification-toast '+(item.priority==='HIGH'?'urgent':'')+(isNew?' new-web':''),'data-notification-event':item.event_id},
  n('div',{class:'notification-toast-heading'},n('strong',{},item.title+(item.is_test?' · 개발 테스트':'')),n('span',{},item.repair_no)),
  details,n('p',{class:'notification-toast-symptom'},n('strong',{},'장애내용'),item.symptom||'—'));
 if(item.urgent)card.append(n('small',{},'긴급 표시 (8750 전화 안내)'));
 const error=n('div',{'aria-live':'polite'});
 card.append(n('div',{class:'actions'},b(isNew?'신청내용 확인':'상세보기',()=>openNotificationRepair(s,item),'primary'),
  ...(item.event_type==='UNACCEPTED_REMINDER'?[b('접수하기',()=>accept(s,item,error))]:[]),
  b('닫기',()=>removeToast(s,id))),error);
 s.active.set(id,card);s.toastItems.set(id,item);startToastTimer(s,id);
 card.addEventListener('mouseenter',()=>pauseToast(s,id,'hover'));
 card.addEventListener('mouseleave',()=>resumeToast(s,id,'hover'));
 card.addEventListener('focusin',()=>pauseToast(s,id,'focus'));
 card.addEventListener('focusout',e=>{if(!card.contains(e.relatedTarget))resumeToast(s,id,'focus');});
 s.toasts.append(card);orderToasts(s);
}
async function accept(s,item,error){const {node:n,button:b}=s.h;try{const latest=await s.h.api('/repairs/'+item.repair_id);if(latest.status!=='REQUESTED')throw {message:`이미 접수되거나 종료된 업무입니다. 담당자: ${latest.assigned_name||'미지정'} · 접수일시: ${fmt(latest.accepted_at)}`};await s.h.api('/repairs/'+item.repair_id+'/accept','POST',{command_id:crypto.randomUUID(),expected_version:latest.version,assigned_user_id:s.user.id});removeToast(s,String(item.recipient_id));refresh(s);s.channel?.postMessage({type:'REFRESH'});}catch(e){let text=e.message;if(e.status===409){try{const r=await s.h.api('/repairs/'+item.repair_id);text=`이미 접수된 업무입니다. 담당자: ${r.assigned_name||'미지정'} · 접수일시: ${fmt(r.accepted_at)}`;}catch{}}error.replaceChildren(n('p',{class:'error'},text),b('최신 업무정보 조회',()=>s.h.openRepair(item.repair_id)));}}
async function activateSound(s,save){try{if(!s.audio)s.audio=new(window.AudioContext||window.webkitAudioContext)();await s.audio.resume();if(s.audio.state!=='running')throw Error('자동재생 차단');s.notice='';if(save){const checkbox=s.dialog.querySelector('[name=sound_enabled]');if(checkbox)checkbox.checked=true;await loadPrefs(s);await savePrefs(s,{sound_enabled:true});s.channel?.postMessage({type:'TAKEOVER',tab:s.tab,reason:'audio'});clearTimeout(s.retry);s.retry=setTimeout(()=>elect(s),300);}controls(s);return true;}catch{notice(s,'브라우저가 소리를 차단했거나 지원하지 않습니다. 알림음 활성화 버튼을 다시 선택하세요.');return false;}}
function sound(s,force=false){if(!s.audio||s.audio.state!=='running'){notice(s,'알림음 활성화가 필요합니다. 화면 알림과 알림센터는 계속 사용할 수 있습니다.');return false;}if(s.audio.currentTime<(s.soundUntil||0)||(!force&&Date.now()-s.lastSound<5000))return false;s.lastSound=Date.now();const oscillator=s.audio.createOscillator(),gain=s.audio.createGain(),at=s.audio.currentTime;s.soundUntil=at+.4;oscillator.type='sine';oscillator.frequency.setValueAtTime(880,at);oscillator.frequency.setValueAtTime(660,at+.15);gain.gain.setValueAtTime((force?(s.previewVolume??s.prefs?.sound_volume??50):(s.prefs?.sound_volume??50))/100*.12,at);gain.gain.exponentialRampToValueAtTime(.001,at+.4);oscillator.connect(gain);gain.connect(s.audio.destination);oscillator.start(at);oscillator.stop(at+.4);return true;}
function systemNotification(s,item,test=false){try{if(!('Notification'in window)||Notification.permission!=='granted')return false;const notification=new Notification(test?'OnCare 알림 테스트':'OnCare 수리업무 알림',{body:'확인하지 않은 업무 알림이 있습니다. OnCare에서 확인해 주세요.',tag:test?'oncare-test':'oncare-'+item.event_id});notification.onclick=()=>{window.focus();if(item.repair_id)void openNotificationRepair(s,item);notification.close();};return true;}catch{notice(s,'시스템 알림을 표시하지 못했습니다. 웹 알림과 알림센터를 확인하세요.');return false;}}
function notice(s,text){s.notice=text;controls(s);}
async function loadPrefs(s){s.prefs=await request(s,'/preferences');return s.prefs;}
async function savePrefs(s,patch){const p=s.prefs||await loadPrefs(s);const previous=s.prefs;s.prefs=await request(s,'/preferences','PATCH',{sound_enabled:p.sound_enabled,popup_enabled:p.popup_enabled,browser_notification_enabled:p.browser_notification_enabled,sound_volume:p.sound_volume,popup_max_visible:p.popup_max_visible??3,popup_auto_close_seconds:p.popup_auto_close_seconds??15,...patch,expected_version:p.version});applyPopupSettings(s,previous);s.channel?.postMessage({type:'REFRESH'});return s.prefs;}
function modal(s,title,body){const {node:n,button:b}=s.h;s.dialog.replaceChildren(n('div',{class:'dialog-head'},n('h2',{},title),b('닫기',()=>s.dialog.close())),n('div',{class:'dialog-body'},body));if(!s.dialog.open)s.dialog.showModal();}
async function preferences(s){const {node:n,button:b}=s.h;try{const p=await loadPrefs(s),form=n('form',{class:'form-stack'}),err=n('div',{'aria-live':'polite'});for(const [key,label]of [['popup_enabled','웹 팝업 사용'],['sound_enabled','알림음 사용'],['browser_notification_enabled','브라우저 시스템 알림 사용']]){const input=n('input',{type:'checkbox',name:key});input.checked=p[key];form.append(n('label',{class:'check'},input,label));}
 for(const[key,label,min,max]of[['popup_max_visible','최대 팝업 표시 개수 (1~3개)',1,3],['popup_auto_close_seconds','팝업 자동 닫힘 시간 (초)',1,120]]){const input=n('input',{type:'number',name:key,min,max,step:1,value:p[key]??(key==='popup_max_visible'?3:15),required:true,'aria-label':label});form.append(n('label',{},label,input));}
 const volume=n('input',{type:'range',name:'sound_volume',min:0,max:100,value:p.sound_volume,'aria-label':'알림음 음량'});volume.addEventListener('input',()=>s.previewVolume=Number(volume.value));form.append(n('label',{},'알림음 음량',volume),n('p',{},`브라우저 권한: ${'Notification'in window?Notification.permission:'지원하지 않음'} · 소리: ${s.audio?.state||'활성화 필요'}`),n('div',{class:'actions'},b('알림음 활성화',()=>activateSound(s,true)),b('알림음 테스트',async()=>{if(await activateSound(s,false))sound(s,true);}),b('브라우저 알림 권한 요청',async()=>{if(!('Notification'in window)){err.replaceChildren(n('p',{class:'error'},'시스템 알림을 지원하지 않습니다.'));return;}const permission=await Notification.requestPermission();form.elements.browser_notification_enabled.checked=permission==='granted';err.replaceChildren(n('p',{class:permission==='granted'?'success':'notice'},'브라우저 권한: '+permission+' · 거부되어도 웹 알림은 유지됩니다.'));}),b('시스템 알림 테스트',()=>{if(!systemNotification(s,{},true))err.replaceChildren(n('p',{class:'notice'},'권한 허용·보안 컨텍스트·운영체제 방해금지 설정을 확인하세요.'));})),n('p',{class:'notice'},'브라우저를 완전히 닫으면 알림이 동작하지 않습니다. 백그라운드 탭·운영체제 방해금지 정책으로 지연되거나 표시되지 않을 수 있습니다. 테스트 버튼은 선택 시 소리를 한 번 재생합니다.'),err,n('button',{type:'submit',class:'primary'},'알림 설정 저장'));
 form.addEventListener('submit',async e=>{e.preventDefault();const save=form.querySelector('[type=submit]');save.disabled=true;try{await savePrefs(s,{popup_enabled:form.elements.popup_enabled.checked,sound_enabled:form.elements.sound_enabled.checked,browser_notification_enabled:form.elements.browser_notification_enabled.checked,sound_volume:Number(volume.value),popup_max_visible:Number(form.elements.popup_max_visible.value),popup_auto_close_seconds:Number(form.elements.popup_auto_close_seconds.value)});err.replaceChildren(n('p',{class:'success',role:'status'},'알림 설정을 저장했습니다.'));}catch(e){err.replaceChildren(n('p',{class:'error'},e.message));}finally{save.disabled=false;}});modal(s,'사용자 알림 설정',form);}catch(e){notice(s,e.message);}}
async function center(s,filter='',type='',page=1){
 const {node:n,button:b,field:f}=s.h;
 const body=n('div',{class:'notification-center'},n('p',{class:'loading',role:'status'},'알림 조회 중…'));
 modal(s,'알림센터',body);
 try{
  const result=await request(s,'?'+new URLSearchParams({filter,type,page}));
  if(!body.isConnected||!s.dialog.open)return;
  s.count=result.unread_count;s.newCount=result.unread_new_request_count;
  s.overflowEvents.clear();s.overflowUnlisted=0;overflowSummary(s);controls(s);
  const form=n('form',{class:'toolbar notification-filters'},
   f('알림 구분','filter',filter,{select:[['','전체 알림'],['unread','미확인'],['hidden','숨긴 알림']]}),
   f('알림 유형','type',type,{select:[['','전체 유형'],...Object.entries(titles)]}),
   n('button',{type:'submit'},'조회'));
  form.addEventListener('submit',event=>{event.preventDefault();center(s,form.elements.filter.value,form.elements.type.value);});
  const error=n('div',{role:'alert',hidden:true,class:'error'});
  const actions=[];
  let busy=false;
  function action(label,work){
   const button=b(label,async()=>{
    if(busy)return;
    busy=true;actions.forEach(item=>item.disabled=true);error.hidden=true;
    try{await work();}
    catch(e){error.textContent=e.message;error.hidden=false;}
    finally{busy=false;actions.forEach(item=>item.disabled=false);}
   });
   actions.push(button);
   return button;
  }
  const reload=()=>center(s,filter,type,page);
  const update=async(path,payload)=>{
   await request(s,path,'POST',payload);
   if(body.isConnected&&s.dialog.open)reload();
   refresh(s);
  };
  const toolbar=n('div',{class:'notification-center-toolbar'},n('strong',{},'미확인 '+result.unread_count+'건'),
   n('div',{class:'actions'},action('전체 읽음 처리',()=>update('/read-all',{up_to_event_id:result.high_watermark})),b('새로고침',reload)));
  const entries=n('div',{class:'notification-list'});
  for(const row of result.rows){
   const stateLabel=row.read_at?'읽음':'미확인';
   const heading=n('div',{class:'notification-entry-heading'},
    n('strong',{},row.title+(row.is_test?' · 개발 테스트':'')),
    n('span',{class:'notification-read-state'+(row.read_at?'':' unread')},stateLabel));
   const open=action('업무 상세',async()=>{
    s.dialog.close();
    try{
     if(await s.h.openRepair(row.repair_id)){
      await request(s,'/'+row.recipient_id+'/read','POST',{});
      refresh(s);
     }
    }catch(e){notice(s,e.message);}
   });
   entries.append(n('article',{class:'notification-entry'+(row.read_at?'':' is-unread')},
    heading,n('p',{},[row.repair_no,row.department_name,row.equipment_name].filter(Boolean).join(' · ')),
    n('small',{},fmt(row.created_at)+' · '+stateLabel+' · 업무 '+row.status+(row.resolved_at?' · 대응 종료':'')),
    n('div',{class:'actions'},open,action('읽음',()=>update('/'+row.recipient_id+'/read',{})),action('숨기기',()=>update('/'+row.recipient_id+'/dismiss',{})))));
  }
  if(!result.rows.length)entries.append(n('p',{class:'empty'},'조회된 알림이 없습니다.'));
  body.replaceChildren(form,toolbar,error,entries,n('div',{class:'pagination'},
   n('span',{},'총 '+result.total+'건 · '+page+'페이지'),
   b('이전',()=>center(s,filter,type,page-1),'',page<=1),
   b('다음',()=>center(s,filter,type,page+1),'',page*30>=result.total)));
 }catch(e){
  if(body.isConnected)body.replaceChildren(n('div',{class:'error',role:'alert'},e.message),b('다시 조회',()=>center(s,filter,type,page)));
 }
}
export async function renderNotificationAdmin(content,h){const {node:n,button:b,field:f,api}=h;content.replaceChildren(n('h1',{},'알림 운영설정'));try{const s=await api('/admin/notification-settings'),form=n('form',{class:'form-stack'}),err=n('div',{'aria-live':'polite'});
 for(const [key,label]of [['new_request_enabled','신규·재알림 표시 사용'],['reminder_enabled','미접수 재알림 생성 사용']]){const input=n('input',{type:'checkbox',name:key});input.checked=s[key];form.append(n('label',{class:'check'},input,label));}
 for(const [key,label,min,max]of [['poll_seconds','자동 조회 주기 (초)',5,300],['first_reminder_minutes','최초 재알림 (분)',1,1440],['repeat_reminder_minutes','이후 재알림 간격 (분)',1,1440],['max_reminders','업무당 최대 재알림',0,10],['retention_days','알림 조회 보관기간 (일)',7,3650]]){const field=f(label,key,s[key],{type:'number',required:true});field.querySelector('input').min=min;field.querySelector('input').max=max;form.append(field);}
 for(const role of ['TECHNICIAN','ADMIN']){const input=n('input',{type:'checkbox',name:'role_'+role});input.checked=s.recipient_roles.includes(role);form.append(n('label',{class:'check'},input,role==='ADMIN'?'관리자 수신':'수리팀 수신'));}
 const users=n('fieldset',{},n('legend',{},'신규·재알림 개별 수신 대상 (미선택이면 역할 전체)'));for(const u of s.available_users){const input=n('input',{type:'checkbox',name:'recipient',value:u.id});input.checked=s.recipient_user_ids.includes(u.id);users.append(n('label',{class:'check'},input,u.display_name));}form.append(users,f('업무시간 외 정책','after_hours_policy',s.after_hours_policy,{select:[['UNCONFIRMED','담당자 확인 전 미확정'],['INFORMATION_ONLY','안내만 등록 (시간표 강제 적용 없음)']]}),f('업무시간 외 안내','after_hours_note',s.after_hours_note,{textarea:true,max:200}),n('p',{class:'notice'},'기본값은 조회 10초, 재알림 5분·10분·3회, 조회 보관기간 90일입니다. 기존 조회 설정 30초는 새 기준인 10초로 적용됩니다. 야간/휴일 담당과 대응시간은 별도 확정해야 합니다. 보관기간은 조회 범위이며 자료를 자동 삭제하지 않습니다. 접속자가 없으면 재알림 생성이 지연됩니다. 표시를 끄더라도 알림센터 기록은 유지됩니다.'),err,n('button',{type:'submit',class:'primary'},'알림 운영설정 저장'));
 form.addEventListener('submit',async e=>{e.preventDefault();const save=form.querySelector('[type=submit]');save.disabled=true;try{const data=Object.fromEntries(new FormData(form));for(const k of ['poll_seconds','first_reminder_minutes','repeat_reminder_minutes','max_reminders','retention_days'])data[k]=Number(data[k]);for(const k of ['new_request_enabled','reminder_enabled'])data[k]=form.elements[k].checked;data.recipient_roles=['TECHNICIAN','ADMIN'].filter(r=>form.elements['role_'+r].checked);delete data.role_ADMIN;delete data.role_TECHNICIAN;data.recipient_user_ids=[...form.querySelectorAll('[name=recipient]:checked')].map(x=>x.value);delete data.recipient;data.expected_version=s.version;await api('/admin/notification-settings','PATCH',data);await renderNotificationAdmin(content,h);}catch(e){err.replaceChildren(n('p',{class:'error'},e.message));}finally{save.disabled=false;}});content.append(form);}catch(e){content.append(n('div',{class:'error'},e.message));}}


export function openNotificationPreferences(){if(state&&!state.stopped)return preferences(state);}
export function activateNotificationSound(){if(state&&!state.stopped)return preferences(state);}
