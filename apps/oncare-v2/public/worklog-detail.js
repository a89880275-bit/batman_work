import {icon,statusBadge,formatListDate} from './clinical-ui.js';
const names={REQUESTED:'신청',ACCEPTED:'접수',IN_PROGRESS:'처리 중',COMPLETED:'완료',CANCELLED:'취소'};
export function createWorklogDetail({host,layout,ui,onAction,onOpen}){
 const {node:n,button:b}=ui;let abort,generation=0,focus;
 function close(){generation++;abort?.abort();host.replaceChildren();host.hidden=true;layout.classList.remove('detail-open');layout.querySelectorAll('tr.selected').forEach(r=>{r.classList.remove('selected');r.setAttribute('aria-selected','false');});focus?.focus();}
 const escape=e=>{if(e.key==='Escape'&&!ui.dialog.open&&!host.hidden){e.preventDefault();close();}};document.addEventListener('keydown',escape);
 async function select(id,row){if(ui.dialog.open){ui.message('입력 중인 창을 먼저 정리해 주세요.');return;}abort?.abort();abort=new AbortController();const run=++generation;focus=row;layout.querySelectorAll('tr.selected').forEach(r=>{r.classList.remove('selected');r.setAttribute('aria-selected','false');});row.classList.add('selected');row.setAttribute('aria-selected','true');host.hidden=false;layout.classList.add('detail-open');host.replaceChildren(n('p',{class:'loading',role:'status'},'업무 상세 조회 중…'));
  try{const [r,history]=await Promise.all([ui.api('/repairs/'+id,'GET',undefined,true,{signal:abort.signal}),ui.api(`/repairs/${id}/history`,'GET',undefined,true,{signal:abort.signal})]);if(run!==generation||!host.isConnected)return;
   const exit=b('',close,'icon-button');exit.append(icon('close'));exit.setAttribute('aria-label','상세 패널 닫기');const header=n('div',{class:'detail-head'},n('div',{},n('small',{},'업무 상세'),n('h2',{},r.repair_no)),exit),body=n('div',{class:'detail-body'});body.append(statusBadge(n,r.status,names[r.status]),n('h3',{class:'detail-symptom'},r.symptom));
   const dl=n('dl',{class:'detail-facts'});for(const[title,value]of[['요청부서',r.department_name],['신청자',r.requester_name],['내선',r.requester_extension],['장소',r.equipment_location],['접수일시',formatListDate(r.requested_at)],['접수경로',{PHONE:'전화',DIRECT:'직접',WEB:'웹'}[r.request_source]],['장비',r.equipment_name],['제조사·모델',[r.manufacturer,r.model_name].filter(Boolean).join(' ')],['담당자',r.assigned_name||'미지정'],['완료일시',formatListDate(r.completed_at)]])dl.append(n('dt',{},title),n('dd',{title:title==='접수일시'?new Date(r.requested_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):title==='완료일시'&&r.completed_at?new Date(r.completed_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):value||''},value||'—'));body.append(dl,n('h3',{},'처리내용'),n('p',{class:'multiline'},r.resolution||'등록된 처리내용이 없습니다.'));
   const actions=n('div',{class:'detail-actions'}),act=(label,action,cls='')=>b(label,()=>onAction(r,action),cls);
   if(r.status==='REQUESTED'&&r.request_source==='WEB')actions.append(act('웹 신청 접수','accept','primary'));
   if(['ACCEPTED','IN_PROGRESS'].includes(r.status)){actions.append(act('담당자 변경','assign'));if(r.status==='ACCEPTED')actions.append(act('처리 시작','start'));actions.append(act('처리내용 저장','edit'),act('완료 처리','complete','primary'),act('취소','cancel','danger'));}
   if(r.status==='COMPLETED')actions.append(act('재처리','reopen'));body.append(actions,n('h3',{},'처리이력'));
   if(!history.length)body.append(n('p',{class:'muted'},'등록된 이력이 없습니다.'));
   for(const h of history)body.append(n('article',{class:'detail-history'},n('strong',{},names[h.new_status]||h.new_status),n('small',{title:new Date(h.changed_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})},formatListDate(h.changed_at)+' · '+(h.changed_name||'시스템')),h.work_note?n('p',{},h.work_note):null));
   host.replaceChildren(header,body,n('div',{class:'detail-footer'},b('기존 상세화면 열기',()=>onOpen(r.id))));
  }catch(e){if(run!==generation||e.name==='AbortError')return;host.replaceChildren(n('p',{class:'error',role:'alert'},e.message),b('다시 조회',()=>select(id,row)),b('패널 닫기',close));}
 }
 return{select,close,destroy(){generation++;abort?.abort();document.removeEventListener('keydown',escape);}};
}
