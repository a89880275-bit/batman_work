export async function emrEntry({api,node:n,root}){
 const token=new URLSearchParams(location.hash.slice(1)).get('token');history.replaceState(null,'','/ichacare911/help/emr-auth');
 try{
  if(!token)throw new Error('EMR 접속정보가 없습니다. EMR 메뉴에서 다시 실행하거나 조회 전용으로 로그인해 주세요.');
  root.replaceChildren(n('main',{class:'change-page'},n('h1',{},'EMR 연계 인증 확인 중')));
  await api('/auth/emr/exchange','POST',{token});history.replaceState(null,'','/ichacare911/help');
 }catch(error){
  // Failed new EMR entry must not keep a previous HELP login usable behind the fallback form.
  try{await api('/auth/logout','POST',{});}catch{}
  history.replaceState(null,'','/ichacare911/help');throw error;
 }
}
export async function departmentSelector({api,node:n,root,user}){
 if(!user.capabilities?.CAN_REQUEST)return;
 const rows=await api('/auth/emr/departments');if(rows.length<2)return; // Keep existing single-department automatic entry.
 const date=value=>value?new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'미제공';
 await new Promise(resolve=>{
  const form=n('form',{class:'panel form-stack'}),select=n('select',{'aria-label':'사용 부서'}),error=n('p',{role:'alert'}),submit=n('button',{type:'submit',class:'primary'},'선택 부서로 접속');let busy=false;
  for(const d of rows){const recent=d.last_login_at?'EMR 최근 로그인 '+date(d.last_login_at):'최근 OnCare 사용 '+date(d.last_used_at),o=n('option',{value:d.code,disabled:d.active===false},d.code+' · '+d.name+' · '+recent+(d.active===false?' · 사용 중지':''));o.selected=d.code===user.emr_current?.code;select.append(o);}
  form.append(n('h1',{},'EMR 인증 완료 · 사용 부서 선택'),n('p',{},'현재 로그인 부서: '+(user.emr_current?.name||'')),n('p',{class:'notice'},'EMR에서 사용 권한이 확인된 부서만 선택할 수 있습니다.'),n('p',{},'신청 PC: '+(user.emr_pc?.computer_name||'미제공')+' · '+(user.emr_pc?.ip_address||'IP 미제공')),select,error,submit);
  form.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;submit.disabled=true;error.textContent='';try{const chosen=rows.find(d=>d.code===select.value&&d.active!==false);if(!chosen)throw new Error('사용 가능한 부서를 선택해 주세요.');if(chosen.code!==user.emr_current?.code)await api('/auth/emr/select-department','POST',{department_code:chosen.code});resolve();}catch(e){error.textContent=e.message;}finally{busy=false;submit.disabled=false;}};
  root.replaceChildren(n('main',{class:'change-page'},form));
 });
}
export async function renderEmrAdmin(host,kind,{node:n,button:b,field:f,api,message},query=''){
 host.replaceChildren(n('h1',{},({departments:'EMR 부서 현황',devices:'PC 현황관리',locations:'장소관리','auth-logs':'EMR 인증이력'})[kind]||'EMR 관리'));
 const search=n('input',{'aria-label':'검색',placeholder:'부서·PC·IP·장소 검색',value:query}),list=n('div',{class:'pro-record-list'});const searchAll=()=>renderEmrAdmin(host,kind,{node:n,button:b,field:f,api,message},search.value);search.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();searchAll();}});host.append(n('div',{class:'toolbar pro-search-card'},search,b('전체 자료에서 검색',searchAll,'primary')),n('p',{class:'notice'},'검색 결과 최근 최대 200건 표시. 전체 자료에서 검색할 수 있습니다. 기존 부서·외부 조회 계정 등록/중지/암호 초기화는 부서 관리·사용자 관리 메뉴를 사용하세요.'),list);
 try{const rows=await api('/admin/emr/'+kind+'?q='+encodeURIComponent(query));const draw=()=>{list.replaceChildren();for(const r of rows.filter(r=>JSON.stringify(r).toLowerCase().includes(search.value.toLowerCase()))){const card=n('article',{class:'panel'},n('strong',{},r.name||r.computer_name||r.action),n('p',{},[r.code,r.department_name,r.ip_address,r.result,r.active===false?'사용 중지':'',r.last_seen_at,r.last_used_at,r.occurred_at].filter(Boolean).join(' · ')));
 if(kind==='auth-logs'&&r.after_value)card.append(n('p',{},r.after_value.reason||r.after_value.code||''));
 if(kind==='locations')card.append(n('p',{},'장소 ID: '+r.id+' · 사용 횟수 '+r.use_count));
 if(kind==='departments')card.append(n('p',{},`${r.registration_source} · PC ${r.pc_count} · 장소 ${r.location_count} · 신청 ${r.repair_count} · 조회 계정 ${r.external_account_count}`));
 if(kind==='devices')card.append(n('p',{},'사용 부서: '+r.departments.map(x=>x.name).join(', ')),b('설치장소 수정',async()=>{const location=prompt('PC 참고 설치장소',r.location||'');if(location===null)return;try{await api('/admin/emr/devices/'+r.id,'PATCH',{location});await renderEmrAdmin(host,kind,{node:n,button:b,field:f,api,message});}catch(e){message(e.message);}}),b('PC 신청이력',async()=>{try{const history=await api('/admin/emr/devices/'+r.id+'/history');card.append(n('pre',{},JSON.stringify(history,null,2)));}catch(e){message(e.message);}}));
 if(['devices','locations'].includes(kind)){
 card.append(b(r.active?'사용 중지':'재활성화',async()=>{try{await api('/admin/emr/'+kind+'/'+r.id,'PATCH',{active:!r.active});await renderEmrAdmin(host,kind,{node:n,button:b,field:f,api,message});}catch(e){message(e.message);}}));
 if(kind==='locations')card.append(b('장소명 수정',async()=>{const name=prompt('장소명',r.name);if(!name)return;try{await api('/admin/emr/locations/'+r.id,'PATCH',{name});await renderEmrAdmin(host,kind,{node:n,button:b,field:f,api,message});}catch(e){message(e.message);}}),b('다른 장소로 통합',async()=>{const choices=rows.filter(x=>x.id!==r.id&&x.department_id===r.department_id&&x.active&&!x.merged_into);if(!choices.length){message('같은 부서의 활성 대상 장소가 없습니다.');return;}const form=n('form',{class:'form-stack'}),select=n('select',{'aria-label':'통합 대상 장소'},choices.map(x=>n('option',{value:x.id},x.name))),error=n('p',{role:'alert'});form.append(n('p',{},'원본 장소: '+r.name+' · 과거 신청의 원래 장소명은 유지합니다.'),select,error,n('button',{type:'submit'},'장소 통합'));form.onsubmit=async e=>{e.preventDefault();try{await api('/admin/emr/locations/merge','POST',{source_id:r.id,target_id:select.value});await renderEmrAdmin(host,kind,{node:n,button:b,field:f,api,message});}catch(e){error.textContent=e.message;}};card.append(form);}));
 }list.append(card);}if(!list.children.length)list.append(n('p',{},'표시할 자료가 없습니다.'));};search.oninput=draw;draw();}catch(e){host.append(n('p',{class:'error'},e.message));}
}
