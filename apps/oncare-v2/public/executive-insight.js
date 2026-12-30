let view={period:'month',from:'',to:''},generation=0,pending=null;
const number=new Intl.NumberFormat('ko-KR');
const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
const statuses={REQUESTED:'신청',ACCEPTED:'접수',IN_PROGRESS:'처리 중',COMPLETED:'완료'};
const money=value=>String(value??'0').replace(/\B(?=(\d{3})+(?!\d))/g,',');
const labels={today:'오늘',week:'이번 주','previous-week':'지난주',month:'이번 달','previous-month':'지난달',year:'올해',custom:'기간 직접 선택'};

export async function renderExecutive(content,h){
 const {node:n,button:b,api,user,navigate,openRepair}=h;
 if(!['ADMIN','MANAGER_VIEWER'].includes(user.user_type)){content.replaceChildren(n('p',{class:'error',role:'alert'},'관리자 및 팀장·임원이 조회할 수 있는 화면입니다.'));return;}
 content.classList.add('executive');
 const date=n('p',{class:'executive-updated','aria-live':'polite'},'조회 기준 확인 중'),
 refresh=b('새로고침',()=>load(),'primary'),
 title=n('div',{class:'executive-title'},n('div',{},n('span',{class:'executive-wordmark'},'EXECUTIVE INSIGHT'),n('h1',{},'운영 종합현황'),n('p',{class:'muted'},'전산지원 운영 실적과 현재 관리 필요사항')),n('div',{},date,n('div',{class:'actions'},refresh,b('인쇄 · PDF',()=>window.print())))),
 filters=n('div',{class:'executive-period','aria-label':'조회기간'}),custom=n('form',{class:'executive-custom'}),
 start=n('input',{type:'date',name:'from',value:view.from,required:true,'aria-label':'조회 시작일'}),
 end=n('input',{type:'date',name:'to',value:view.to,required:true,'aria-label':'조회 종료일'}),
 summary=n('p',{class:'executive-basis'}),body=n('div',{}),status=n('p',{class:'loading',role:'status'},'운영 현황 조회 중…');
 const buttons=[];
 for(const[key,label]of Object.entries(labels)){
  const button=b(label,()=>{view.period=key;sync();if(key!=='custom')load();});
  buttons.push([key,button]);filters.append(button);
 }
 function sync(){for(const[key,button]of buttons)button.setAttribute('aria-pressed',String(view.period===key));custom.hidden=view.period!=='custom';}
 custom.append(n('label',{},'시작일',start),n('label',{},'종료일',end),n('button',{type:'submit',class:'primary'},'조회'));
 custom.onsubmit=event=>{event.preventDefault();view.from=start.value;view.to=end.value;load();};
 content.replaceChildren(title,filters,custom,summary,status,body);sync();
 let lastKey='';
 async function load(){
  if(view.period==='custom'&&(!view.from||!view.to))return;
  const query=new URLSearchParams({period:view.period,...(view.period==='custom'?{from:view.from,to:view.to}:{})}).toString();
  if(pending&&lastKey===query)return;
  pending?.abort();const controller=new AbortController();pending=controller;lastKey=query;const run=++generation;
  refresh.disabled=true;status.hidden=false;status.className='loading';status.textContent='운영 현황 조회 중…';
  body.setAttribute('aria-busy','true');
  try{
   const data=await api('/executive/overview?'+query,'GET',undefined,false,{signal:controller.signal});
   if(run!==generation||!content.isConnected)return;
   const p=data.period;
   date.textContent='기준일 '+p.today+' · 갱신 '+time.format(new Date(p.observedAt));
   summary.textContent=p.start+' ~ '+p.end+(p.excludeSunday?' · 월요일~토요일':' · 일요일 포함')+
    (p.inProgress?' · 진행 중인 기간':'')+' · 이전 비교 '+p.previousStart+' ~ '+p.previousEnd+
    ' · 완료·미완료는 현재 상태이며 재조회 시 달라질 수 있습니다.';
   if(!view.from){start.value=p.start;end.value=p.end;}
   renderData(data);status.hidden=true;
  }catch(error){
   if(error.name==='AbortError'||run!==generation||!content.isConnected)return;
   status.hidden=false;status.className='error';status.setAttribute('role','alert');status.textContent=error.message||'현황을 조회하지 못했습니다. 다시 조회해 주세요.';
   body.replaceChildren();
  }finally{
   if(run===generation){refresh.disabled=false;body.removeAttribute('aria-busy');if(pending===controller)pending=null;}
  }
 }
 const link=(text,section,filters={})=>b(text,()=>navigate(section,section.startsWith('repairs')?{executive_scope:'true',...filters}:filters),'executive-link');
 const card=(title,description,...children)=>n('section',{class:'executive-card'},n('div',{class:'executive-card-head'},n('div',{},n('h2',{},title),description?n('p',{},description):null)),...children);
 const table=(headers,rows)=>n('div',{class:'executive-table'},n('table',{},n('thead',{},n('tr',{},...headers.map(x=>n('th',{scope:'col'},x)))),n('tbody',{},...(rows.length?rows.map(row=>n('tr',{},...row.map((x,i)=>n('td',{'data-label':headers[i]},x)))):[n('tr',{},n('td',{colspan:headers.length,class:'muted'},'조회된 자료가 없습니다.'))]))));
 const metric=(label,value,note,cls='')=>n('div',{class:'executive-kpi '+cls},n('h2',{},label),n('strong',{},value),n('p',{},note));
 function renderData(d){
  const p=d.period,k=d.kpi,a=d.attention;
  const dates={executive_scope:'true',from:p.start,to:p.end,date_basis:'requested_at',exclude_cancelled:'true',...(p.excludeSunday?{exclude_sunday:'true'}:{})};
  const workFilters=extra=>({...dates,...extra});
  const sourceEmpty=d.dataAvailability.workRecords===0;
  const kpis=n('div',{class:'executive-kpis','aria-label':'운영 핵심지표'},
   metric('업무 발생',number.format(k.occurred)+'건',sourceEmpty?'등록된 유효 업무 없음':'선택기간 발생 · 취소 제외'),
   metric('처리 완료',number.format(k.completed)+'건','기간 발생 업무의 현재 상태','success'),
   metric('미완료',number.format(k.pending)+'건','신청 · 접수 · 처리 중','warning'),
   metric('처리율',k.completionRate===null?'—':k.completionRate.toFixed(1)+'%','완료 ÷ 기간 발생','featured'),
   metric('실제 완료실적',number.format(k.actualCompleted)+'건','완료일 기준 · 이전 발생 포함'),
   metric('업무 발생 증감',k.changeRate===null?'—':(k.changeRate>0?'+':'')+k.changeRate.toFixed(1)+'%',
    '이전 '+number.format(k.previous)+'건 → 이번 '+number.format(k.occurred)+'건','comparison'));
  const attentions=n('div',{class:'executive-attentions'},
   link('신규 미접수 '+a.newRequests+'건','repairs-web',{request_source:'WEB',status:'REQUESTED'}),
   link('담당자 미지정 '+a.unassigned+'건','repairs-pending',{assigned_user_id:'unassigned'}),
   link('전체 미완료 '+a.pending+'건','repairs-pending'),
   link('장기 미완료 '+a.overdue+'건 · '+a.longDays+'일 이상','repairs-pending',{long_pending:'true'}),
   link('입고 검수 초안 '+a.inspectionWaiting+'건','purchases',{receipt_status:'DRAFT',status:'REGISTERED'}),
   link('안전재고 미달 '+d.inventory.shortage_items+'종','inventory',{shortage:'true',active_only:'true'}));
  const chartRows=executiveChartRows(d.trend,p);
  const tickStep=Math.max(1,Math.ceil(Math.max(0,...chartRows.flatMap(r=>[r.occurred,r.completed]))/4)),maximum=tickStep*4;
  const yAxis=n('div',{class:'executive-chart-y','aria-label':'건수 눈금'},...[4,3,2,1,0].map(i=>n('span',{},number.format(i*tickStep))));
  const columns=n('div',{class:'executive-chart-columns'});columns.style.setProperty('--chart-columns',chartRows.length||1);
  for(const r of chartRows){
   const caption=d.trend.unit==='day'?(p.start.slice(0,7)===p.end.slice(0,7)?String(Number(r.start.slice(8))):r.start.slice(5)):d.trend.unit==='month'?r.start.slice(0,7):r.start.slice(5);
   const description=r.start+(r.future?' · 집계 전':' · 발생 '+r.occurred+'건 · 완료 '+r.completed+'건');
   const pair=n('div',{class:'executive-chart-pair'+(r.future?' future':''),tabindex:0,role:'img','aria-label':description,title:description});
   for(const key of ['occurred','completed']){const bar=n('i',{class:'executive-column '+key,'data-count':r[key],'aria-hidden':'true'});bar.style.height=(r[key]/maximum*100)+'%';pair.append(bar);}
   columns.append(n('div',{class:'executive-chart-day'},pair,n('span',{class:'executive-chart-date'},caption)));
  }
  const trend=n('div',{class:'executive-column-chart'},n('div',{class:'executive-chart-legend'},n('span',{class:'occurred'},'발생 건수'),n('span',{class:'completed'},'완료 건수'),n('span',{},'단위: 건')),
   n('div',{class:'executive-chart-scroll',tabindex:0,role:'region','aria-label':'업무 발생 및 완료 막대그래프'},n('div',{class:'executive-chart-canvas'},yAxis,columns)),
   n('p',{class:'executive-chart-axis'},d.trend.unit==='day'?'일자 (일)':'조회기간'));
  const trendCard=card(({day:'일별',week:'주별',month:'월별'})[d.trend.unit]+' 업무 추이','발생일과 실제 완료일을 각각 집계 · '+(p.excludeSunday?'월~토':'일요일 포함')+' · 막대에 마우스를 올리거나 키보드로 선택하면 건수를 확인할 수 있습니다.',trend);
  trendCard.classList.add('executive-trend-card');
  const ranking=(rows,kind)=>n('ul',{class:'executive-ranking'},...rows.map(r=>{
   const max=Math.max(1,...rows.map(x=>x.count)),bar=n('i',{});bar.style.width=(r.count/max*100)+'%';
   return n('li',{},link(r.name||'미분류','repairs',workFilters({work_kind:'REPAIR',...(r.id?{[kind==='equipment'?'equipment_type_id':'department_id']:r.id}:kind==='equipment'?{equipment_type_id:'unclassified'}:{})})),
    n('span',{class:'executive-track'},bar),n('strong',{},r.count+'건'+(kind==='equipment'?' · '+r.share.toFixed(1)+'%':'')));
  }));
  const overdue=table(['업무·부서','장애 및 처리내용','담당자','발생일·경과','상태'],d.overdue.map(r=>[
   n('div',{},b(r.repair_no,()=>openRepair(r.id),'executive-link'),n('p',{},r.department_name+' · '+(r.equipment_name||'미분류'))),
   n('div',{},n('p',{},r.symptom),n('p',{class:'muted'},r.resolution||r.remarks||'처리내용 미등록')),
   r.assigned_name||'미지정',n('div',{},new Date(r.requested_at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}),n('strong',{class:'executive-overdue'},r.elapsed_days+'일')),statuses[r.status]||r.status]));
  const staff=table(['담당자','기간 업무','완료','미완료','현재 담당 중'],d.staff.map(r=>[
   link(r.display_name+(r.active?'':' · 사용 중지'),'repairs',workFilters({assigned_user_id:r.id})),r.total,r.completed,r.pending,r.current_pending]));
  const assetMetrics=n('div',{class:'executive-assets'},
   link('보유 '+d.assets.total+'대','equipment',{status_group:'holding'}),
   link('설치·대여 '+d.assets.used+'대','equipment',{status_group:'used'}),
   link('수리 중 '+d.assets.repair+'대','equipment',{status_group:'repair'}),
   link('보관·회수 '+d.assets.stored+'대','equipment',{status_group:'storage'}));
  const purchases=n('dl',{class:'executive-facts'},n('dt',{},'기간 등록확정 명세서'),n('dd',{},link(d.purchase.documents+'건','purchases',{from:p.start,to:p.end,status:'REGISTERED'})),n('dt',{},'부가세 포함 구매금액'),n('dd',{},money(d.purchase.amount)+'원'),n('dt',{},'기간 확정 입고'),n('dd',{},link(d.inspection.completed+'건 · 관련 명세서','purchases',{received_from:p.start,received_to:p.end,receipt_status:'CONFIRMED',status:'REGISTERED'})));
  const stock=n('dl',{class:'executive-facts'},n('dt',{},'현재 관리 품목'),n('dd',{},link(d.inventory.managed_items+'종','inventory',{active_only:'true'})),n('dt',{},'안전재고 미달'),n('dd',{},link(d.inventory.shortage_items+'종 · '+d.inventory.shortage_positions+'개 위치 조합','inventory',{shortage:'true',active_only:'true'})),n('dt',{},'안전재고 미설정'),n('dd',{},d.inventory.unconfigured_items+'종'));
  const overdueCard=card('장기 미완료 업무','현재 미완료 · '+a.longDays+'일 이상 · 먼저 발생한 8건',overdue,link('전체 장기 미완료 보기','repairs-pending',{long_pending:'true'}));
  overdueCard.classList.add('executive-overdue-card');
  body.replaceChildren(kpis,n('div',{class:'executive-section-heading'},n('h2',{},'현재 관리 필요사항'),n('p',{},'선택기간과 별개로 전체 업무를 조회하며, 항목끼리 중복될 수 있습니다.')),attentions,
   n('div',{class:'executive-grid executive-main-grid'},
    trendCard,
    overdueCard,
    card('장비구분별 장애 수리','REPAIR 업무 '+d.repairCount+'건 · 외부수리 별도',d.equipment.length?ranking(d.equipment,'equipment'):n('p',{class:'muted'},'조회기간의 장애 수리 업무가 없습니다.')),
    card('부서별 장애 현황','장애 수리 건수 상위 5개 부서',d.departments.length?ranking(d.departments,'department'):n('p',{class:'muted'},'조회기간의 장애 수리 업무가 없습니다.'))),
   card('담당자별 업무현황','업무분배·지원용 · 이름순 · 현재 담당 중은 기간과 별개',staff,n('p',{class:'muted'},'기간 업무 중 미지정 '+d.historical.unassigned+'건, 과거 담당·현재 팀장·임원 계정 '+d.historical.former_staff+'건은 개인 행에서 제외하고 이력을 보존합니다.')),
   n('div',{class:'executive-grid three'},
    card('장비 보유현황','회수·보관 포함, 폐기 '+d.assets.retired+'대 제외',assetMetrics,d.assets.total===0?n('p',{class:'muted'},'등록된 보유 장비가 없습니다.'):null,n('p',{class:'executive-deferred'},'반복 장애·교체 검토 · 기준 확정 전 보류')),
    card('구매·입고 검수','구매는 납품일, 입고는 실제 입고일 기준 · 일 단위',purchases,n('p',{class:'muted'},'명세서와 입고는 서로 다른 건수입니다.')),
    card('현재 재고현황','품목과 보관위치의 안전재고 정책 적용',stock,d.inventory.managed_items===0?n('p',{class:'muted'},'관리 대상으로 등록된 재고 품목이 없습니다.'):null)),
   card('기간 입출고','품목·단위별 원장 집계 · 최대 20품목 · 취소는 기존 역거래 반영',
    table(['품목','단위','입고','출고'],d.inventory.movements.map(r=>[r.code+' · '+r.name,r.unit,money(r.incoming),money(r.outgoing)])),
    link(d.inventory.hasMore?'전체 품목의 기간 수불부 보기':'기간 수불부 조회','inventory',{view:'period',from:p.start,to:p.end})),
   card('주간 업무보고 B안','월요일~토요일 · 기존 Excel·A4 세로 인쇄 양식',link('주간 업무보고 열기','weekly-work')),
   n('p',{class:'executive-footnote'},'자료 없음·미설정은 실제 0과 구분합니다. 상세 목록은 이동 시점에 다시 조회되어 수치가 달라질 수 있습니다.'));
 }
 await load();
}


export function executiveChartRows(trend,period){
 if(trend.unit!=='day'||!['month','previous-month'].includes(period.mode))return trend.rows;
 const existing=new Map(trend.rows.map(row=>[row.start,row])),rows=[];
 for(let ms=Date.parse(period.start+'T00:00:00Z');ms<=Date.parse(period.end+'T00:00:00Z');ms+=86400000){const day=new Date(ms).toISOString().slice(0,10);rows.push(existing.get(day)||{start:day,end:day,occurred:0,completed:0,future:day>period.today});}
 return rows;
}
