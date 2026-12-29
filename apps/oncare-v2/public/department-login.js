import {sortDepartments} from './clinical-ui.js';
// Field login uses department selection; it never downloads account/login IDs.
export function renderDepartmentLogin(form,{node,field,api,onLogin,initialError=''}){
 const err=node('div',{'aria-live':'polite'}),results=node('div',{'aria-live':'polite'}),mode=node('p',{class:'notice'},'부서목록 공개 승인이 확인되지 않아 정확한 부서코드로 조회합니다. 코드 또는 비밀번호는 전산팀에 문의해 주세요.');
 const search=field('부서코드','department_query','',{required:false,max:80}),select=field('부서 선택','department_id','',{required:true,select:[['','부서를 먼저 검색해 주세요']]}),password=field('조회용 비밀번호','password','',{required:true,type:'password',min:1,autocomplete:'current-password'});
 const searchButton=node('button',{type:'button'},'부서 검색'),loginButton=node('button',{type:'submit',class:'primary'},'조회 전용 로그인');let generation=0;
 const load=async()=>{const current=++generation;searchButton.disabled=true;err.replaceChildren();try{const data=await api('/auth/department/options?q='+encodeURIComponent(search.querySelector('input').value));if(current!==generation)return;
 mode.textContent=data.directory_enabled?'부서명 또는 부서코드로 검색한 후 조회할 부서를 선택하세요.':'정확한 부서코드로 검색해 주세요. 부서목록 전체 공개는 제한되어 있습니다.';
 if(data.directory_enabled){search.firstChild.textContent='부서명 또는 부서코드';search.querySelector('input').setAttribute('aria-label','부서명 또는 부서코드');}
 const list=select.querySelector('select');list.replaceChildren(node('option',{value:''},'부서를 선택하세요'),...sortDepartments(data.departments).map(d=>node('option',{value:d.id},`${d.name} (${d.code})`)));if(data.departments.length===1)list.value=data.departments[0].id;
 results.textContent=data.departments.length?`${data.departments.length}개 부서를 찾았습니다.`:'조회 가능한 부서가 없습니다. 정확한 코드와 외부 조회 허용 여부를 전산팀에 확인해 주세요.';
 }catch(e){err.replaceChildren(node('div',{class:'error',role:'alert'},e.message));}finally{searchButton.disabled=false;}};
 searchButton.addEventListener('click',load);search.querySelector('input').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();load();}});
 search.querySelector('input').addEventListener('input',()=>{generation++;select.querySelector('select').replaceChildren(node('option',{value:''},'부서를 다시 검색해 주세요'));});
 form.replaceChildren(node('h2',{},'부서 조회 전용 로그인'),mode,search,searchButton,results,select,password,err,loginButton,node('p',{class:'notice'},'현재 조회 전용으로 접속하셨습니다. 신규 수리 신청은 병원 내부 EMR 프로그램의 전산수리 신청 메뉴를 이용해 주세요.'),node('p',{},'부서코드·비밀번호 발급 및 잠금 해제 문의: 전산팀 8750'));
 if(initialError)err.append(node('div',{class:'error',role:'alert'},initialError));
 form.addEventListener('submit',async e=>{e.preventDefault();loginButton.disabled=true;err.replaceChildren();try{const result=await api('/auth/department/login','POST',{department_id:select.querySelector('select').value,password:password.querySelector('input').value});password.querySelector('input').value='';await onLogin(result);}catch(error){err.append(node('div',{class:'error',role:'alert'},error.message));}finally{loginButton.disabled=false;}});
 api('/auth/department/options').then(d=>{if(d.directory_enabled){mode.textContent='부서명 또는 부서코드로 검색해 주세요.';search.firstChild.textContent='부서명 또는 부서코드';search.querySelector('input').setAttribute('aria-label','부서명 또는 부서코드');}}).catch(()=>{});
}
export async function editExternalDepartment(record,{node,field,button,api,openDialog,dialog,message,refresh}){
 try{
 const data=await api('/admin/departments/'+record.id+'/external-login'),d=data.department,form=node('form',{class:'form-stack'}),err=node('div',{'aria-live':'polite'});
 const account=field('기존 조회용 계정','user_id',d.external_login_user_id||(data.accounts.length===1?data.accounts[0].id:''),{select:[['','선택 안 함'],...data.accounts.map(u=>[u.id,`${u.login_id} · ${u.active?'사용':'중지'} · 최종 로그인 ${u.last_login_at?new Date(u.last_login_at).toLocaleString('ko-KR'):'없음'}`])]}),allowed=node('input',{type:'checkbox',name:'allowed'});allowed.checked=d.external_view_allowed;
 const run=async fn=>{err.replaceChildren();try{await fn();}catch(e){err.append(node('div',{class:'error',role:'alert'},e.message));}};
 form.append(node('p',{},`${d.name} (${d.code})`),node('label',{class:'check'},allowed,'외부 조회 허용'),account,node('p',{class:'notice'},'기존 부서 계정을 재사용합니다. 외부 조회 해제 또는 계정 연결 변경 시 기존 조회 세션이 종료됩니다. EMR 인증 세션은 유지합니다. 공개 선택 목록에는 EMR로 검증된 사용 부서만 표시합니다.'));
 if(!data.accounts.length){const login=field('발급할 조회용 아이디','new_login_id','',{max:64}),pw=field('최초 임시 비밀번호','new_password','',{type:'password'});form.append(login,pw,button('조회용 계정 발급',()=>run(async()=>{await api('/admin/departments/'+d.id+'/external-login/account','POST',{login_id:login.querySelector('input').value,password:pw.querySelector('input').value});await editExternalDepartment(record,{node,field,button,api,openDialog,dialog,message,refresh});})));}
 else{const pw=field('재설정할 임시 비밀번호','reset_password','',{type:'password'});form.append(pw,button('조회용 비밀번호 재설정',()=>run(async()=>{const u=data.accounts.find(u=>u.id===account.querySelector('select').value);if(!u)throw new Error('계정을 선택하세요.');await api('/admin/users/'+u.id+'/reset-password','POST',{expected_version:u.version,password:pw.querySelector('input').value});message('비밀번호를 초기화하고 기존 세션을 종료했습니다.',false);await editExternalDepartment(record,{node,field,button,api,openDialog,dialog,message,refresh});})),button('로그인 잠금 해제',()=>run(async()=>{const id=account.querySelector('select').value;if(!id)throw new Error('계정을 선택하세요.');await api('/admin/emr/accounts/'+id+'/unlock','POST',{});err.replaceChildren(node('p',{role:'status'},'로그인 잠금을 해제했습니다.'));})));}
 const save=node('button',{type:'submit',class:'primary'},'외부 조회 설정 저장');form.append(err,save);
 form.addEventListener('submit',e=>{e.preventDefault();save.disabled=true;run(async()=>{await api('/admin/departments/'+d.id+'/external-login','PATCH',{expected_version:d.version,allowed:allowed.checked,user_id:account.querySelector('select').value||null});dialog.close();await refresh();message('외부 조회 설정을 저장했습니다.',false);}).finally(()=>save.disabled=false);});openDialog('부서 외부 조회 설정',form);
 }catch(e){message(e.message);}
}
