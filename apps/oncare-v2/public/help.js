import {sortDepartments} from './clinical-ui.js';
import {icon} from './clinical-ui.js';

const lookupUrl='/ichacare911/help?view=department';
const equipmentIcons=[
 [/프린터|복합기|printer/i,'printer'],
 [/바코드|barcode/i,'barcode'],
 [/네트워크|network/i,'network'],
 [/모니터|monitor|컴퓨터|노트북|\bpc\b/i,'equipment']
];

// The context stays in this page and the existing anonymous form session.
export async function renderAnonymousHelp({root,node:n,button:b,field:f,api}){
 const fragment=new URLSearchParams(location.hash.slice(1));
 const key=fragment.get('context'),hasContext=fragment.has('context');
 if(hasContext)history.replaceState(null,'',location.pathname+location.search);

 const lookup=()=>n('a',{href:lookupUrl},'우리 부서 신청내역 조회');
 const emergency=()=>n('span',{class:'help-emergency'},icon('alert'),'긴급 장애 · 내선 8750');
 const host=n('div',{class:'help-workspace'});
 const panel=n('section',{class:'help-body'});
 const notice=n('p',{role:'status',class:'help-notice'});
 const main=n('main',{class:'help-container'},
  n('div',{class:'help-intro'},n('div',{},n('h1',{},'전산장비 수리신청'),
   n('p',{},'신청부서와 장비를 선택하고 고장 내용을 입력해 주세요.')),emergency()),notice,panel);
 host.append(n('header',{class:'help-header'},n('div',{class:'help-header-inner'},
  n('div',{class:'help-brand'},n('strong',{},'OnCare 2.0'),n('span',{},'IT SERVICE DESK')),lookup())),main);
 root.replaceChildren(host);
 panel.append(n('p',{role:'status'},'신청 화면을 불러오는 중입니다.'));

 let data,context={departments:[],pcs:[]};
 try{
  data=await api('/help/bootstrap');data.departments=sortDepartments(data.departments);
  if(hasContext){
   let failure='EMR 부서정보를 불러오지 못했습니다.';
   try{
    if(key)context=await api('/help/context/consume','POST',{context_key:key});
    if(context.outcome==='NO_REGISTERED_DEPARTMENT')failure='EMR 부서정보와 일치하는 등록 부서가 없습니다.';
    if(context.outcome==='NO_ELIGIBLE_DEPARTMENT')failure='수리신청이 허용된 부서가 없습니다.';
   }catch(error){
    if(error.code==='HELP_CONTEXT_EXPIRED')failure='EMR 부서정보 연계키가 만료되었습니다.';
    if(error.code==='HELP_CONTEXT_USED')failure='이미 사용된 EMR 부서정보 연계키입니다.';
   }
   if(!context.departments.length)notice.textContent=failure+' 아래에서 부서명을 검색해 선택할 수 있습니다.';
  }
 }catch(error){
  if(error.code==='HELP_DISABLED')return false;
  panel.replaceChildren(n('p',{class:'help-notice',role:'alert'},error.message||'신청 화면을 불러오지 못했습니다.'),
   b('다시 시도',()=>location.reload()));
  return true;
 }

 function showResult(row,departmentName,draw){
  const title=n('h2',{tabindex:-1},'수리신청이 완료되었습니다.');
  const feedback=n('p',{role:'status'});
  const copy=b('접수번호 복사',async()=>{
   try{await navigator.clipboard.writeText(row.repair_no);feedback.textContent='접수번호를 복사했습니다.';}
   catch{feedback.textContent='접수번호를 선택해 복사해 주세요.';number.focus();const range=document.createRange();range.selectNodeContents(number);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);}
  });
  const number=n('strong',{tabindex:-1},row.repair_no),receipt=n('div',{class:'help-receipt',role:'status'},n('span',{},'접수번호:'),number);
  const details=n('dl',{},n('dt',{},'신청부서'),n('dd',{},departmentName));
  if(row.requested_at)details.append(n('dt',{},'서버 접수 시각'),n('dd',{},new Date(row.requested_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})));
  if(row.status)details.append(n('dt',{},'처리상태'),n('dd',{},({REQUESTED:'신청',ACCEPTED:'접수',IN_PROGRESS:'처리 중',COMPLETED:'완료',CANCELLED:'취소'})[row.status]||row.status));
  panel.replaceChildren(n('section',{class:'help-card help-result'},n('span',{class:'help-result-icon'},icon('check')),title,receipt,copy,details,
   n('div',{class:'help-actions'},lookup(),b('추가 수리신청',()=>draw(true),'primary')),feedback,emergency()));
  title.focus();
 }

 function draw(focus=false,preferredDepartment=context.departments[0]?.id||''){
  let linked=context.departments.length>0;
  let departments=linked?context.departments:data.departments;
  let generation=0,selection=null,busy=false,pending=null,selfcareCommand=null;
  let command=crypto.randomUUID(),lastPc=null,draft=null;
  const form=n('form',{class:'help-form'});
  const fields=n('fieldset',{class:'help-fields'});
  const department=f('신청부서','department_id',preferredDepartment,{required:true,preserveOrder:linked,select:[['','부서를 선택해 주세요.'],...departments.map(d=>[d.id,d.name])]});
  const select=department.querySelector('select');
  const search=n('input',{type:'search',maxlength:100,'aria-label':'부서명 검색',placeholder:'부서명으로 검색'});
  const searchField=n('label',{},'부서명 검색',search);
  const linkedBadge=n('span',{class:'help-linked'},icon('check'),'EMR 연계 완료');
  const pc=n('p',{class:'help-pc-reference'});
  const pcName=f('PC명 (선택)','computer_name','',{max:150}),pcIp=f('장비 IP','equipment_ip','',{max:45,required:true});
  const nameInput=pcName.querySelector('input'),ipInput=pcIp.querySelector('input');
  const pcDetails=n('details',{class:'help-device'},n('summary',{},'장비 상세정보 (선택)'),pc,
   pcName);
  const applicant=n('div',{class:'help-pair'},
   f('신청자 이름','requester_name','',{required:true,max:100}),f('내선번호','requester_extension','',{required:true,max:20}));
  const place=f('고장장비 실제 설치장소','equipment_location','',{required:true,max:200});
  const symptom=f('고장 및 요청내용','symptom','',{required:true,textarea:true,max:3000});
  const symptomInput=symptom.querySelector('textarea');
  const guidance=n('p',{id:'help-guidance',class:'help-muted'},'장비를 선택한 뒤 증상과 발생 시점을 적어 주세요.');
  symptomInput.setAttribute('aria-describedby','help-guidance help-privacy');
  const guides=n('div',{class:'help-guides','aria-live':'polite'});
  const status=n('p',{role:'status',class:'help-selection'});
  const err=n('p',{role:'alert',class:'help-error'});
  const submit=n('button',{type:'submit',class:'primary'},'수리신청 접수');
  submit.disabled=true;

  function applyDepartments(term=''){
   const current=select.value,matches=departments.filter(d=>d.name.toLocaleLowerCase().includes(term));
   select.replaceChildren(n('option',{value:''},matches.length?'부서를 선택해 주세요.':'검색 결과가 없습니다.'),
    ...matches.map(d=>n('option',{value:d.id},d.name)));
   if(matches.some(d=>d.id===current))select.value=current;
   updatePc();
  }
  function updatePc(){
   const selected=departments.find(d=>d.id===select.value);
   const reference=linked?context.pcs.find(item=>item.code===selected?.code):null;
   if(!nameInput.value||nameInput.value===lastPc?.computer_name)nameInput.value=reference?.computer_name||'';
   if(!ipInput.value||ipInput.value===lastPc?.ip_address)ipInput.value=reference?.ip_address||'';
   lastPc=reference;
   pc.textContent=reference?'신청 PC 참고정보 · '+reference.computer_name+' / '+reference.ip_address+
    ' · 실제 고장 장비가 다르면 아래 값을 수정해 주세요.':'고장 장비의 IP는 필수입니다. PC명은 아는 경우 입력해 주세요.';
  }
  const changeDepartment=b('부서 변경',async()=>{
   changeDepartment.disabled=true;submit.disabled=true;
   try{
    data=await api('/help/bootstrap');data.departments=sortDepartments(data.departments);
    linked=false;context={departments:[],pcs:[]};departments=data.departments;
    linkedBadge.hidden=true;changeDepartment.hidden=true;searchField.hidden=false;
    select.value='';applyDepartments();search.focus();
   }catch(error){err.textContent=error.message;}
   finally{changeDepartment.disabled=false;submit.disabled=!selection;}
  },'help-link-button');
  changeDepartment.hidden=linkedBadge.hidden=!linked;
  searchField.hidden=linked;
  search.addEventListener('input',()=>applyDepartments(search.value.trim().toLocaleLowerCase()));
  select.addEventListener('change',updatePc);
  updatePc();

  const cards=n('fieldset',{class:'help-equipment'},n('legend',{},'장비 선택 *'));
  const grid=n('div',{class:'help-equipment-grid'});
  cards.append(grid);
  for(const item of data.equipment){
   const kind=equipmentIcons.find(([pattern])=>pattern.test(item.name+' '+item.code))?.[1]||'work';
   grid.append(n('label',{class:'help-equipment-option'},
    n('input',{type:'radio',name:'equipment_type_id',value:item.id,required:true}),
    n('span',{},icon(kind),item.name)));
  }
  if(!data.equipment.length)grid.append(n('p',{},'신청 가능한 장비가 없습니다. 전산팀에 문의해 주세요.'));
  cards.addEventListener('change',event=>{if(event.target.name==='equipment_type_id')loadGuides(event.target.value);});
  async function loadGuides(id){
   const run=++generation;
   selection=null;status.textContent='';err.textContent='';submit.disabled=true;
   guides.replaceChildren(n('p',{class:'help-muted'},'자가조치 가이드를 확인하는 중입니다.'));
   const name=data.equipment.find(item=>item.id===id)?.name;
   guidance.textContent=name+'의 증상, 발생 시점과 화면에 표시된 오류를 적어 주세요.';
   try{
    const rows=await api('/help/guides?equipment_type_id='+encodeURIComponent(id));
    if(run!==generation)return;
    guides.replaceChildren();
    if(!rows.length){
     selection={equipment_type_id:id,result:'NO_GUIDE'};
     guides.append(n('p',{class:'help-muted'},'등록된 자가조치 가이드가 없습니다.'));
     submit.disabled=false;
     return;
    }
    for(const g of rows){
     const reason=f('직접 조치가 어려운 사유','reason','',{max:1000});
     const actions=n('div',{class:'help-guide-actions'});
     for(const [result,label] of [['RESOLVED','자가조치로 해결됨'],['UNRESOLVED','해결되지 않음'],['SKIPPED','직접 조치 어려움']]){
      const action=b(label,()=>{
       selection={equipment_type_id:id,guide_id:g.id,guide_version:g.version,result};
       status.textContent=label+' 선택';
       for(const other of guides.querySelectorAll('button[aria-pressed]'))other.setAttribute('aria-pressed',String(other===action));
       submit.disabled=false;
      });
      action.setAttribute('aria-pressed','false');
      actions.append(action);
     }
     const detail=n('details',{open:true},n('summary',{},g.title),
      n('p',{class:'multiline'},g.steps),g.precautions?n('p',{class:'help-notice'},g.precautions):null,
      g.contact_when?n('p',{},g.contact_when):null,reason,actions);
     detail.dataset.guide=g.id;
     guides.append(detail);
    }
   }catch(error){
    if(run===generation)guides.replaceChildren(n('p',{class:'help-error',role:'alert'},error.message),b('가이드 다시 불러오기',()=>loadGuides(id)));
   }
  }

  const reset=b('입력 초기화',()=>{
   const changed=Array.from(form.querySelectorAll('input,textarea')).some(input=>
    input.type==='radio'?input.checked:input===nameInput?input.value!==(lastPc?.computer_name||''):
     input===ipInput?input.value!==(lastPc?.ip_address||''):Boolean(input.value))||(!linked&&Boolean(select.value));
   if(changed&&!window.confirm('작성한 신청 내용을 초기화하시겠습니까?'))return;
   draw(true,linked?select.value:'');
  });
  fields.append(
   n('section',{class:'help-card help-department'},n('div',{class:'help-card-heading'},
    n('h2',{},'신청부서'),linkedBadge,changeDepartment),searchField,department,
    !departments.length?n('p',{class:'help-notice'},'수리신청을 받을 수 있는 등록 부서가 없습니다. 전산팀에 문의해 주세요.'):null),
   n('section',{class:'help-card help-equipment-section'},cards,guides,status),
   n('section',{class:'help-card'},n('h2',{},'신청자 및 설치장소'),applicant,n('div',{class:'help-pair'},place,pcIp),pcDetails),
   n('section',{class:'help-card'},n('h2',{},'고장내용'),symptom,guidance,
    n('p',{id:'help-privacy',class:'help-privacy'},icon('alert'),'환자정보, 주민등록번호, 개인 연락처를 입력하지 마세요.')));
  form.append(fields,err,n('div',{class:'help-actions'},reset,submit));
  panel.replaceChildren(form);
  if(focus)select.focus();

  form.onsubmit=async event=>{
   event.preventDefault();
   if(busy||!selection)return;
   const values=Object.fromEntries(new FormData(form));
   const reason=selection.guide_id?guides.querySelector('[data-guide="'+selection.guide_id+'"] [name=reason]'):null;
   delete values.reason;
   if(lastPc&&values.computer_name===lastPc.computer_name&&values.equipment_ip===lastPc.ip_address){
    delete values.computer_name;
   }
   const selfcare={...selection,...(reason?{reason:reason.value}:{})};
   busy=true;fields.disabled=submit.disabled=reset.disabled=true;
   submit.textContent='처리 중…';err.textContent='';
   try{
    if(!pending){
     draft??=values;
     selfcareCommand??={command_id:crypto.randomUUID(),...selfcare};
     const log=await api('/help/selfcare-results','POST',selfcareCommand);
     if(log.result==='RESOLVED'){
      panel.replaceChildren(n('section',{class:'help-card help-result'},icon('check'),
       n('h2',{},'자가조치로 해결되었습니다.'),n('p',{role:'status'},'자가조치 해결을 기록했습니다. 수리신청은 생성하지 않았습니다.'),
       b('추가 수리신청',()=>draw(true),'primary')));
      panel.querySelector('button').focus();
      return;
     }
     pending={...draft,command_id:command,selfcare_log_id:log.id};
    }
    const row=await api('/help/repairs','POST',pending);
    showResult(row,departments.find(d=>d.id===pending.department_id)?.name||'',draw);
   }catch(error){
    err.textContent=error.message;
    if(error.status&&error.status<500){pending=null;draft=null;selfcareCommand=null;command=crypto.randomUUID();}
   }finally{
    busy=false;
    fields.disabled=reset.disabled=Boolean(pending||selfcareCommand);
    submit.disabled=false;
    submit.textContent=fields.disabled?'다시 확인 및 접수':'수리신청 접수';
   }
  };
 }
 draw();
 return true;
}
