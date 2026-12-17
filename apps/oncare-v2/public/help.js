// Anonymous HELP is separate from authenticated portal/Manager and grants no login.
export async function renderAnonymousHelp({root,node:n,button:b,field:f,api}){
 const fragment=new URLSearchParams(location.hash.slice(1)),key=fragment.get('context');
 if(fragment.has('context'))history.replaceState(null,'',location.pathname+location.search);
 const host=n('main',{class:'change-page'}),panel=n('section',{class:'panel form-stack'}),notice=n('p',{'aria-live':'polite'});
 root.replaceChildren(host);host.append(n('h1',{},'OnCare · 전산장비 수리신청'),n('p',{class:'notice'},'환자명·환자번호·진료정보·주민등록번호·개인 전화번호를 입력하지 마세요. 긴급 장애는 전산팀 내선 8750으로 연락해 주세요.'),n('a',{href:'/ichacare911/help?view=department'},'우리 부서 신청내역 조회 로그인'),notice,panel);
 let data,context={departments:[],pcs:[]};
 try{data=await api('/help/bootstrap');if(key){try{context=await api('/help/context/consume','POST',{context_key:key});}catch{notice.textContent='연계정보를 사용할 수 없습니다. 등록된 부서를 직접 선택해 주세요.';}if(!context.departments.length&&!notice.textContent)notice.textContent='연계된 신청 가능 부서가 없습니다. 부서를 검색해 선택해 주세요.';}}
 catch(e){if(e.code==='HELP_DISABLED')return false;panel.replaceChildren(n('p',{class:'notice',role:'alert'},e.message||'신청 화면을 불러오지 못했습니다.'));return true;}
 async function draw(){
  const form=n('form',{class:'form-stack'}),departments=[...context.departments,...data.departments.filter(d=>!context.departments.some(x=>x.id===d.id))],department=f('신청부서','department_id',context.departments[0]?.id||'',{required:true,select:[['','부서를 선택해 주세요.'],...departments.map(d=>[d.id,d.name])]}),eq=f('장비구분','equipment_type_id','',{required:true,select:[['','장비를 선택해 주세요.'],...data.equipment.map(e=>[e.id,e.name])]}),pc=n('p',{class:'notice'}),guides=n('div'),err=n('p',{role:'alert'}),submit=n('button',{type:'submit',class:'primary'},'수리 신청');
  const search=n('input',{type:'search',maxlength:100,'aria-label':'부서명 검색'});
  const pcName=f('PC명 (선택)','computer_name','',{max:150});
  const pcIp=f('장비 IP (선택)','equipment_ip','',{max:45});
  form.append(n('label',{},'부서명 검색',search),department,pc,pcName,pcIp,f('신청자 이름','requester_name','',{required:true,max:100}),f('내선번호','requester_extension','',{required:true,max:20}),eq,f('고장장비 실제 설치장소','equipment_location','',{required:true,max:200}),f('고장 및 요청내용','symptom','',{required:true,textarea:true,max:3000}),guides,err,submit);panel.replaceChildren(form);
  const select=form.elements.department_id;
  search.addEventListener('input',()=>{const selected=select.value,term=search.value.trim().toLocaleLowerCase();const matches=departments.filter(d=>d.name.toLocaleLowerCase().includes(term));select.replaceChildren(n('option',{value:''},matches.length?'부서를 선택해 주세요.':'검색 결과가 없습니다.'),...matches.map(d=>n('option',{value:d.id},d.name)));if(matches.some(d=>d.id===selected))select.value=selected;updatePc();});
  const updatePc=()=>{const d=departments.find(d=>d.id===form.elements.department_id.value),p=context.pcs.find(p=>p.code===d?.code);const nameInput=form.elements.computer_name,ipInput=form.elements.equipment_ip;
  if(p||nameInput.disabled){nameInput.value=p?.computer_name||'';ipInput.value=p?.ip_address||'';}
  nameInput.disabled=ipInput.disabled=Boolean(p);
  pc.textContent=p?'신청 PC 참고정보 (사용자 인증 정보가 아님): '+p.computer_name+' / '+p.ip_address:'고장 장비의 PC명과 IP는 알고 있는 경우 입력해 주세요.';};form.elements.department_id.onchange=updatePc;updatePc();
  let generation=0,selection=null,busy=false,command=crypto.randomUUID(),pending=null;
  form.elements.equipment_type_id.onchange=async()=>{const run=++generation;selection=null;guides.replaceChildren();submit.disabled=true;const id=form.elements.equipment_type_id.value;if(!id)return;
   try{const rows=await api('/help/guides?equipment_type_id='+encodeURIComponent(id));if(run!==generation)return;
    if(!rows.length){selection={equipment_type_id:id,result:'NO_GUIDE'};guides.append(n('p',{},'등록된 자가조치 가이드가 없습니다.'));}
    else{for(const g of rows){guides.append(n('article',{},n('h3',{},g.title),n('p',{class:'multiline'},g.steps),n('p',{class:'notice'},g.precautions||''),n('p',{},g.contact_when||'')));
      const reason=f('직접 조치가 어려운 사유','reason','',{max:1000});guides.append(reason);
      for(const [result,label]of[['RESOLVED','자가조치로 해결됨'],['UNRESOLVED','해결되지 않음'],['SKIPPED','직접 조치 어려움']])guides.append(b(label,()=>{selection={equipment_type_id:id,guide_id:g.id,guide_version:g.version,result,reason:reason.querySelector('input').value};err.textContent=label+' 선택';}));
    }}submit.disabled=false;
   }catch(e){if(run===generation)err.textContent=e.message;}
  };
  form.onsubmit=async e=>{e.preventDefault();if(busy)return;if(!selection){err.textContent='자가조치 결과를 먼저 선택해 주세요.';return;}busy=true;submit.disabled=true;err.textContent='';
   try{
    if(!pending){const log=await api('/help/selfcare-results','POST',{command_id:crypto.randomUUID(),...selection});if(log.result==='RESOLVED'){panel.replaceChildren(n('p',{class:'success',role:'status'},'자가조치 해결을 기록했습니다. 수리신청은 생성하지 않았습니다.'),b('새 신청',draw));return;}
     const values=Object.fromEntries(new FormData(form));delete values.reason;pending={...values,command_id:command,selfcare_log_id:log.id};}
    const row=await api('/help/repairs','POST',pending);panel.replaceChildren(n('h2',{},'수리신청이 완료되었습니다.'),n('p',{class:'success',role:'status'},'접수번호: '+row.repair_no),n('p',{},'진행상황은 부서 조회 로그인 후 확인해 주세요.'),b('추가 신청',draw));
   }catch(error){err.textContent=error.message;if(error.status&&error.status<500){pending=null;command=crypto.randomUUID();}}
   finally{busy=false;submit.disabled=false;}
  };
 }
 await draw();return true;
}
