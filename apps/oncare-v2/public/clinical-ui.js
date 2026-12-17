// Presentation only. Store only non-sensitive layout preferences.
const storageKey='oncare-ui-clinical-v1';
export function uiPrefs(){try{const p=JSON.parse(localStorage.getItem(storageKey)||'{}');return p&&typeof p==='object'&&!Array.isArray(p)?p:{};}catch{return{};}}
export function saveUiPrefs(patch){const allowed=['collapsed','groups','density','columns'];const next={...uiPrefs()};for(const key of allowed)if(Object.hasOwn(patch,key))next[key]=patch[key];try{localStorage.setItem(storageKey,JSON.stringify(next));}catch{}}
const shapes={printer:['M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h.1'],barcode:['M4 5v14M7 5v14M11 5v14M13 5v14M17 5v14M20 5v14'],network:['M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4'],menu:['M4 6h16M4 12h16M4 18h16'],chevron:['m9 5 7 7-7 7'],close:['m6 6 12 12M6 18 18 6'],work:['M8 4h8v3H8z','M5 6H4v15h16V6h-1M8 11h8M8 15h6'],equipment:['M3 4h18v13H3z','M8 21h8M12 17v4'],purchase:['M6 3h12v18l-3-2-3 2-3-2-3 2z','M9 7h6M9 11h6M9 15h3'],stock:['m3 7 9-4 9 4-9 4z','M3 7v10l9 4 9-4V7M12 11v10'],settings:['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8','M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z'],user:['M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8','M4 21v-3c0-3 3-5 8-5s8 2 8 5v3'],bell:['M6 9a6 6 0 0 1 12 0c0 7 3 7 3 8H3c0-1 3-1 3-8','M10 21h4'],check:['m5 12 4 4L19 6'],clock:['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18','M12 7v5l3 2'],alert:['m12 3 10 18H2z','M12 9v5M12 17v.1'],refresh:['M20 7v5h-5','M4 17v-5h5','M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3'],columns:['M3 4h18v16H3z','M9 4v16M15 4v16'],expand:['M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5']};
export function icon(name){const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg');for(const[k,v]of Object.entries({viewBox:'0 0 24 24',width:'18',height:'18',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))s.setAttribute(k,v);for(const d of shapes[name]||shapes.work){const p=document.createElementNS(ns,'path');p.setAttribute('d',d);s.append(p);}return s;}
let workspaceMediaBinding;
export function createWorkspace({n,b,brand,groups,selected,title,area,user,role,env,onSelect,userActions,onLogout}){
 const prefs=uiPrefs(),shell=n('div',{class:'clinical-shell clinical-pro'+(prefs.collapsed?' sidebar-collapsed':'')}),sidebar=n('aside',{class:'sidebar','aria-label':'주 메뉴'}),nav=n('nav',{class:'sidebar-nav','aria-label':'업무 메뉴'}),backdrop=n('button',{class:'sidebar-backdrop',type:'button','aria-label':'메뉴 닫기'});
 const narrow=matchMedia('(max-width:1024px)');
 const toggle=b('',()=>{
  if(narrow.matches)setMobileMenu(!shell.classList.contains('mobile-nav-open'));
  else{
   const collapsed=shell.classList.toggle('sidebar-collapsed');
   saveUiPrefs({collapsed});
   toggle.setAttribute('aria-expanded',String(!collapsed));
  }
 },'icon-button');
 toggle.append(icon('menu'));
 toggle.setAttribute('aria-label','사이드바 접기 및 펼치기');
 toggle.setAttribute('aria-controls','manager-sidebar');
 toggle.title='메뉴 접기 / 펼치기';
 sidebar.id='manager-sidebar';
 backdrop.tabIndex=-1;
 const close=b('',()=>setMobileMenu(false),'icon-button mobile-menu-close');
 close.append(icon('close'));
 close.setAttribute('aria-label','주 메뉴 닫기');
 backdrop.onclick=()=>setMobileMenu(false);
 const brandArea=n('div',{class:'sidebar-brand'},brand(),close);
 sidebar.append(brandArea,nav,n('div',{class:'sidebar-foot'},n('span',{},'CLINICAL PRO WORKSPACE'),n('small',{},'OnCare 2.0')));
 function setMobileMenu(open,restoreFocus=true){
  const showing=narrow.matches&&open;
  shell.classList.toggle('mobile-nav-open',showing);
  sidebar.inert=narrow.matches&&!showing;
  workspace.inert=showing;
  toggle.setAttribute('aria-expanded',String(narrow.matches?showing:!shell.classList.contains('sidebar-collapsed')));
  if(showing)close.focus();
  else if(restoreFocus)toggle.focus();
 }
 shell.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&shell.classList.contains('mobile-nav-open')){
   event.preventDefault();
   setMobileMenu(false);
  }
 });
 for(const group of groups){const detail=n('details',{class:'nav-group','data-group':group.id}),summary=n('summary',{title:group.label},icon(group.icon),n('span',{class:'nav-group-label'},group.label),icon('chevron'));detail.open=prefs.groups?.[group.id]??true;detail.append(summary);detail.addEventListener('toggle',()=>{saveUiPrefs({groups:{...uiPrefs().groups,[group.id]:detail.open}});});
  for(const item of group.items){const link=b('',()=>{if(narrow.matches)setMobileMenu(false);onSelect(item.key);},selected===item.key?'active':'');link.title=item.label;link.setAttribute('aria-label',item.label);if(selected===item.key)link.setAttribute('aria-current','page');link.append(icon(item.icon||group.icon),n('span',{class:'nav-label'},item.label));if(item.key==='repairs-web')link.append(n('span',{class:'nav-count','data-clinical-web-count':'','data-notification-pending':'number','aria-label':'신규 웹 신청 건수'},'—'));detail.append(link);}
  if(group.items.some(i=>i.key===selected))detail.open=true;nav.append(detail);
 }
 const userMenu=n('details',{class:'user-menu'}),userSummary=n('summary',{'aria-label':'사용자 메뉴'},n('span',{class:'user-avatar'},icon('user')),n('span',{class:'user-identity'},n('strong',{},user.display_name),n('small',{},role)),icon('chevron'));userMenu.addEventListener('click',e=>{if(e.target.closest('.user-menu-body button'))userMenu.open=false;});userMenu.append(userSummary,n('div',{class:'user-menu-body'},n('p',{},user.display_name+' · '+role),...userActions));
 const header=n('header',{class:'topbar'},n('div',{class:'topbar-left'},toggle,n('span',{class:'pro-wordmark'},'OnCare 2.0'),n('div',{class:'breadcrumb'},n('small',{},area+' /'),n('strong',{},title))),n('div',{class:'topbar-right'},n('span',{class:'environment-badge','data-env':env,title:env+' · Asia/Seoul · 서버 DB 기준'},env==='PRODUCTION'?env:'DEVELOPMENT'),n('div',{class:'notification-slot'}),groups.some(group=>group.id==='settings')?b('환경설정',()=>onSelect('settings'),'pro-header-action'):null,userMenu,b('로그아웃',onLogout,'pro-header-action')));
 const content=n('main',{class:'content',id:'workspace-content','data-workspace-area':groups.find(group=>group.items.some(item=>item.key===selected))?.id}),workspace=n('div',{class:'workspace'},header,content);shell.append(sidebar,backdrop,workspace);
 setMobileMenu(false,false);
 workspaceMediaBinding?.abort();
 workspaceMediaBinding=new AbortController();
 narrow.addEventListener('change',()=>{
  const restore=sidebar.contains(document.activeElement)||workspace.inert;
  setMobileMenu(false,restore);
 },{signal:workspaceMediaBinding.signal});
 return{shell,content,alertSlot:header.querySelector('.notification-slot')};
}
export function formatListDate(value){if(!value)return'—';const d=new Date(value);if(!Number.isFinite(d.getTime()))return'—';const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).map(p=>[p.type,p.value]));return`${parts.year}.${parts.month}.${parts.day} ${parts.hour}:${parts.minute}`;}
export function statusBadge(n,status,label,pro=false){const kind=status==='COMPLETED'?'check':status==='CANCELLED'?'close':status==='REQUESTED'?'bell':pro&&status==='IN_PROGRESS'?'refresh':'clock';return n('span',{class:'status '+status},icon(kind),label);}
export function setupGrid({table,container,tools,n,b,id,headers,widths,pro=false}){
 const saved=uiPrefs(),config=saved.columns?.[id]||{},density=saved.density==='compact'?'compact':'normal';container.dataset.density=density;
 const densityButton=b(density==='compact'?'일반 행':'압축 행',()=>{const compact=container.dataset.density!=='compact';container.dataset.density=compact?'compact':'normal';saveUiPrefs({density:compact?'compact':'normal'});densityButton.textContent=compact?'일반 행':'압축 행';});densityButton.title='글자 크기를 유지하며 행 높이만 변경';
 const picker=n('details',{class:'column-picker'}),summary=n('summary',{},icon('columns'),'열 설정'),options=n('div',{class:'column-options'});picker.append(summary,options);
 const syncWidths=()=>{
  if(!pro)return;
  let width=48;
  for(const [key] of headers){
   if(config[key]?.hidden===true&&key!=='repair_no')continue;
   if(key==='status')table.style.setProperty('--pro-status-offset',width+'px');
   width+=config[key]?.width||widths[key]||130;
  }
  table.style.setProperty('--pro-grid-width',width+'px');
 };
 const apply=()=>{for(const row of table.rows)for(let i=0;i<row.cells.length;i++){const key=i===0?'index':headers[i-1][0],cell=row.cells[i];if(pro)cell.dataset.column=key;cell.hidden=key!=='repair_no'&&config[key]?.hidden===true;if(config[key]?.width){cell.style.width=config[key].width+'px';cell.style.minWidth=config[key].width+'px';cell.style.maxWidth=config[key].width+'px';}}syncWidths();};
 headers.forEach(([key,title],i)=>{const input=n('input',{type:'checkbox',checked:config[key]?.hidden!==true,disabled:key==='repair_no'});input.addEventListener('change',()=>{config[key]={...config[key],hidden:!input.checked};saveUiPrefs({columns:{...uiPrefs().columns,[id]:config}});apply();});options.append(n('label',{},input,title));
  const th=table.tHead.rows[0].cells[i+1],resize=n('span',{class:'column-resize',role:'separator',tabindex:0,'aria-label':title+' 열 너비','aria-orientation':'vertical'});let start,x;const set=w=>{w=Math.max(72,Math.min(600,w));config[key]={...config[key],width:w};for(const row of table.rows){row.cells[i+1].style.width=w+'px';row.cells[i+1].style.minWidth=w+'px';row.cells[i+1].style.maxWidth=w+'px';}syncWidths();};resize.addEventListener('pointerdown',e=>{e.preventDefault();start=th.getBoundingClientRect().width;x=e.clientX;resize.setPointerCapture(e.pointerId);});resize.addEventListener('pointermove',e=>{if(resize.hasPointerCapture(e.pointerId))set(start+e.clientX-x);});resize.addEventListener('pointerup',e=>{if(resize.hasPointerCapture(e.pointerId)){resize.releasePointerCapture(e.pointerId);saveUiPrefs({columns:{...uiPrefs().columns,[id]:config}});}});resize.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();set(th.getBoundingClientRect().width+(e.key==='ArrowRight'?16:-16));saveUiPrefs({columns:{...uiPrefs().columns,[id]:config}});}});th.append(resize);
 });options.append(b('열 설정 초기화',()=>{for(const key of Object.keys(config))delete config[key];saveUiPrefs({columns:{...uiPrefs().columns,[id]:config}});for(const row of table.rows)for(const c of row.cells){c.style.width=pro&&c.tagName==='TH'?(widths[c.dataset.column]||130)+'px':'';c.style.minWidth='';c.style.maxWidth='';}options.querySelectorAll('input').forEach(i=>i.checked=true);apply();}));tools.append(densityButton,picker);apply();
}

export function repairSource(row){
 const channels={EMR_CONTEXT:'EMR 연계',DIRECT_WEB:'웹 직접 접속',MOBILE_WEB:'모바일 접속'};
 const sources={PHONE:'전화접수',DIRECT:'전산팀 직접등록',WEB:'웹'};
 return channels[row.help_entry_channel]||sources[row.request_source]||'—';
}
