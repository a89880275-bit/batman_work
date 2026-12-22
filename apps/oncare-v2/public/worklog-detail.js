import {icon,statusBadge,formatListDate,repairSource} from './clinical-ui.js';

const names={REQUESTED:'신청',ACCEPTED:'접수',IN_PROGRESS:'처리 중',COMPLETED:'완료',CANCELLED:'취소'};

export function createWorklogDetail({host,layout,ui,onAction,onOpen,onAsset}){
 const {node:n,button:b}=ui;
 let abort,generation=0,selectedRow;
 function close(){
  generation++;
  abort?.abort();
  const grid=layout.querySelector('.repair-table');
  const left=grid?.scrollLeft,top=grid?.scrollTop;
  host.hidden=true;
  host.replaceChildren();
  layout.classList.remove('detail-open');
  if(grid){grid.scrollLeft=left;grid.scrollTop=top;}
  selectedRow?.focus({preventScroll:true});
 }
 function escape(event){
  if(event.key==='Escape'&&!ui.dialog.open&&!host.hidden){event.preventDefault();close();}
 }
 function fitPanel(){
  if(host.hidden)return;
  const available=window.innerHeight-Math.max(80,layout.getBoundingClientRect().top)-16;
  host.style.setProperty('--worklog-detail-height',Math.max(260,available)+'px');
 }
 function containMobileFocus(event){
  if(event.key!=='Tab'||!matchMedia('(max-width:700px)').matches)return;
  const stops=[...host.querySelectorAll('button:not(:disabled),[tabindex="0"]')];
  const first=stops[0],last=stops.at(-1);
  const next=event.shiftKey&&event.target===first?last:!event.shiftKey&&event.target===last?first:null;
  if(next){event.preventDefault();next.focus();}
 }
 host.addEventListener('keydown',containMobileFocus);
 document.addEventListener('keydown',escape);
 window.addEventListener('resize',fitPanel);

 function header(number,status){
  const exit=b('',close,'icon-button');
  exit.append(icon('close'));
  exit.setAttribute('aria-label','상세 패널 닫기');
  return n('header',{class:'detail-head'},n('div',{},n('small',{},'업무 상세'),
   n('h2',{},number),status),exit);
 }
 function facts(fields){
  return n('dl',{class:'detail-facts'},fields.map(([label,value])=>
   [n('dt',{},label),n('dd',{},value||'—')]));
 }
 function section(title,...children){
  return n('section',{class:'detail-section'},n('h3',{},title),children);
 }

 async function select(id,row){
  if(ui.dialog.open){ui.message('입력 중인 창을 먼저 정리해 주세요.');return;}
  abort?.abort();
  abort=new AbortController();
  const run=++generation,request={signal:abort.signal};
  if(selectedRow&&selectedRow!==row){
   selectedRow.classList.remove('selected');
   selectedRow.setAttribute('aria-selected','false');
  }
  selectedRow=row;
  row.classList.add('selected');
  row.setAttribute('aria-selected','true');
  host.hidden=false;
  layout.classList.add('detail-open');
  fitPanel();
  const number=row.querySelector('td button')?.textContent||'업무 상세';
  // Keep the close control mounted through loading, success and retry.
  const heading=header(number);
  const body=n('div',{class:'detail-body',tabindex:0,'aria-label':'업무 상세 정보'},
   n('p',{role:'status'},'업무 상세 조회 중…'));
  host.replaceChildren(heading,body);
  if(matchMedia('(max-width:1599px)').matches)heading.querySelector('button').focus({preventScroll:true});

  try{
   const [repair,history]=await Promise.all([
    ui.api('/repairs/'+id,'GET',undefined,true,request),
    ui.api('/repairs/'+id+'/history','GET',undefined,true,request)
   ]);
   if(run!==generation||!host.isConnected)return;
   heading.querySelector('h2').textContent=repair.repair_no;
   heading.firstElementChild.append(statusBadge(n,repair.status,names[repair.status],true));

   const snapshot=repair.request_pc_snapshot;
   const fromEmr=snapshot?.source==='UNVERIFIED_FILE';
   const fromHelp=repair.portal_auth_method==='ANONYMOUS_HELP'&&snapshot;
   const application=section('신청정보',facts([
    ['요청부서',repair.department_name],['신청자',repair.requester_name],['내선번호',repair.requester_extension],
    ['설치장소',repair.equipment_location],['신청일시',formatListDate(repair.requested_at)],['접수경로',repairSource(repair)]
   ]));
   const equipment=section('장비정보',facts([
    ['장비구분',repair.equipment_name],['제조사·모델',[repair.manufacturer,repair.model_name].filter(Boolean).join(' ')],
    ['자산번호',repair.asset_no],
    ...(fromHelp?[[fromEmr?'신청 PC명 (참고)':'입력한 PC명',snapshot.computer_name],
     [fromEmr?'PC IP (참고)':'입력한 장비 IP',snapshot.ip_address]]:[])
   ]),repair.equipment_asset_id?b('연결 장비 이력',()=>onAsset(repair.equipment_asset_id)):null);
   const work=section('업무내용',n('div',{class:'detail-note'},
    n('h4',{},'접수·의뢰내용'),n('p',{class:'multiline'},repair.symptom||'—')),
    n('div',{class:'detail-note'},n('h4',{},'처리내용'),
     n('p',{class:'multiline'},repair.resolution||'등록된 처리내용이 없습니다.')),
    facts([['담당자',repair.assigned_name||'미지정'],['접수 처리일시',formatListDate(repair.accepted_at)],
     ['처리 시작일시',formatListDate(repair.started_at)],['완료일시',formatListDate(repair.completed_at)]]));

   const timeline=history.length?n('ol',{class:'detail-timeline'},history.map(entry=>
    n('li',{class:'detail-history'},n('strong',{},names[entry.new_status]||entry.new_status),
     n('small',{},formatListDate(entry.changed_at)+' · '+(entry.changed_name||'시스템')),
     entry.work_note?n('p',{class:'multiline'},entry.work_note):null)
   )):n('p',{class:'muted'},'등록된 이력이 없습니다.');
   body.replaceChildren(application,equipment,work,section('처리이력',timeline));

   const actions=n('div',{class:'detail-actions'});
   const act=(label,action,cls='')=>b(label,()=>onAction(repair,action),cls);
   if(ui.user.user_type!=='MANAGER_VIEWER'&&repair.status==='REQUESTED'&&repair.request_source==='WEB')actions.append(act('웹 신청 접수','accept','primary'));
   if(ui.user.user_type!=='MANAGER_VIEWER'&&['ACCEPTED','IN_PROGRESS'].includes(repair.status)){
    actions.append(act('담당자 변경','assign'));
    if(repair.status==='ACCEPTED')actions.append(act('처리 시작','start'));
    actions.append(act('처리내용 저장','edit'),act('완료 처리','complete','primary'),act('취소','cancel','danger'));
   }
   if(ui.user.user_type!=='MANAGER_VIEWER'&&repair.status==='COMPLETED')actions.append(act('재처리','reopen'));
   host.append(n('footer',{class:'detail-footer'},actions.childElementCount?actions:null,
    b('상세보기',()=>onOpen(repair.id))));
  }catch(error){
   if(run!==generation||error.name==='AbortError')return;
   body.replaceChildren(n('p',{class:'error',role:'alert'},error.message),b('다시 조회',()=>select(id,row)));
  }
 }
 return {select,close,destroy(){generation++;abort?.abort();host.removeEventListener('keydown',containMobileFocus);document.removeEventListener('keydown',escape);window.removeEventListener('resize',fitPanel);}};
}
