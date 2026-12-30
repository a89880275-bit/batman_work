import {saveDownload} from './download.js';

const keys=['금주 발생','처리 완료','미완료','처리율'];
const fmt=new Intl.NumberFormat('ko-KR');
const timestamp=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'medium'});

function shiftWeek(start,amount) {
  const day=new Date(start+'T00:00:00Z');
  day.setUTCDate(day.getUTCDate()+7*amount);
  return day.toISOString().slice(0,10);
}

function barMetrics(n,entries,vertical) {
  const largest=Math.max(1,...entries.map(([,count])=>count));
  return n('ul',{class:vertical?'weekly-bars daily':'weekly-bars equipment'},
    entries.map(([label,count])=>{
      const bar=n('span',{class:'weekly-bar','aria-hidden':'true'});
      const track=n('span',{class:'weekly-track'},bar,n('strong',{class:'weekly-bar-value'},fmt.format(count)));
      track.style.setProperty('--weekly-value',count/largest*100+'%');
      return n('li',{class:'weekly-bar-item'},n('span',{class:'weekly-bar-label'},label),
        track);
    }));
}

function reportBody(n,report) {
  const {period,rows,totals,completionRate}=report;
  const monthly=period.mode==='month';
  const values=[totals.total,totals.completed,totals.pending,completionRate===null?'-':completionRate.toFixed(1)+'%'];
  const kpis=n('dl',{class:'weekly-kpis','aria-label':monthly?'월간 업무현황':'주간 업무현황'},
    (monthly?['월간 발생',...keys.slice(1)]:keys).map((key,i)=>n('div',{class:'weekly-kpi','data-metric':i},n('dt',{},key),n('dd',{},typeof values[i]==='number'?fmt.format(values[i]):values[i]))));
  const numberCells=row=>[...row.days,row.total,row.completed,row.pending].map(value=>n('td',{},fmt.format(value)));
  const head=['장비구분',...period.days.map(day=>day.label),'합계','완료','미완료'];
  const table=n('table',{},n('thead',{},n('tr',{},head.map(value=>n('th',{scope:'col'},value)))),
    n('tbody',{},rows.map(row=>n('tr',{},n('th',{scope:'row'},row.name),numberCells(row)))),
    n('tfoot',{},n('tr',{},n('th',{scope:'row'},'전체 합계'),numberCells(totals))));
  const ranked=[...rows].sort((a,b)=>b.total-a.total);
  return [
    n('div',{class:'weekly-period'},
      n('strong',{},period.start+' ~ '+period.end),
      period.inProgress?n('span',{class:'weekly-live'},monthly?'진행 중인 월간보고':'진행 중인 주간보고'):null,
      n('p',{class:'weekly-note weekly-status-note'},'완료·미완료는 조회 시점의 현재 상태입니다. 같은 기간을 다시 조회해도 처리실적이 달라질 수 있습니다.')),
    monthly?n('p',{class:'weekly-note'},'선택한 달의 1일~말일 전체 업무를 월~일 요일별로 합산합니다. 일요일도 포함합니다.'):null,
    kpis,
    n('section',{class:'panel weekly-table'},n('h2',{},'장비별·요일별 집계'),
      n('div',{class:'table-scroll',tabindex:0,role:'region','aria-label':'장비별·요일별 집계표'},table)),
    n('div',{class:'weekly-charts'+(rows.length>15?' weekly-large':'')},
      n('section',{class:'panel'},n('h2',{},'요일별 업무 발생현황'),
        barMetrics(n,period.days.map((day,i)=>[day.label,totals.days[i]]),true)),
      n('section',{class:'panel'},n('h2',{},'장비별 업무 발생현황'),
        ranked.length?barMetrics(n,ranked.map(row=>[row.name,row.total]),false):n('p',{},'표시할 장비분류가 없습니다.'))),
    n('section',{class:'panel weekly-departments'},n('h2',{},'부서별 업무 발생현황'),
      n('p',{class:'weekly-note'},'선택한 기간의 발생 건수 기준 · 취소 제외 · 발생 건수 내림차순'),
      report.departments?.length?n('table',{},n('thead',{},n('tr',{},['요청부서','발생 건수','비율'].map(label=>n('th',{scope:'col'},label)))),
        n('tbody',{},report.departments.map(row=>n('tr',{},n('th',{scope:'row'},row.name),n('td',{},fmt.format(row.total)),n('td',{},(totals.total?row.total*100/totals.total:0).toFixed(1)+'%')))),
        n('tfoot',{},n('tr',{},n('th',{scope:'row'},'전체 합계'),n('td',{},fmt.format(totals.total)),n('td',{},totals.total?'100.0%':'—')))):n('p',{class:'empty'},'선택한 기간에 발생한 업무가 없습니다.')),
    n('p',{class:'weekly-footnote'},report.basis+' · 조회일시 '+timestamp.format(new Date(report.observedAt)))
  ];
}

export async function renderWeeklyReport(content,{node:n,button:b,field,api}) {
 let report,run=0,controller;
 const shell=n('article',{class:'weekly-report'}),output=n('div',{class:'weekly-output'}),status=n('div',{class:'weekly-screen-only','aria-live':'polite'});
 const unit=field('조회 단위','period_type','week',{select:[['week','주간'],['month','월간']]}),unitInput=unit.querySelector('select');
 const date=field('기준일','date','',{type:'date'}),dateInput=date.querySelector('input');
 const month=field('조회 월','month','',{type:'month'}),monthInput=month.querySelector('input');
 const title=n('h1',{},'주간 업무보고');
 const monthly=()=>unitInput.value==='month';
 const serverMonth=()=>new Date((report?Date.parse(report.observedAt):Date.now())+32400000).toISOString().slice(0,7);
 const shiftMonth=(value,delta)=>{const d=new Date(value+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);return d.toISOString().slice(0,7);};
 const previous=b('전주',()=>load(monthly()?'month='+shiftMonth(report.period.start.slice(0,7),-1):'date='+shiftWeek(report.period.start,-1)),'',true);
 const next=b('차주',()=>load(monthly()?'month='+shiftMonth(report.period.start.slice(0,7),1):'date='+shiftWeek(report.period.start,1)),'',true);
 const current=b('이번 주',()=>load(monthly()?'month='+serverMonth():'week=current'));
 const last=b('지난 주',()=>load(monthly()?'month='+shiftMonth(serverMonth(),-1):'week=previous'));
 const navigation=n('div',{class:'weekly-week-buttons'},previous,next,current,last);
 const filter=n('form',{class:'panel weekly-controls weekly-screen-only'},unit,navigation,date,month,n('button',{type:'submit',class:'primary'},'조회'));
 function sync(){const m=monthly();date.hidden=m;dateInput.disabled=m;month.hidden=!m;monthInput.disabled=!m;previous.textContent=m?'전월':'전주';next.textContent=m?'다음월':'차주';current.textContent=m?'이번 달':'이번 주';last.textContent=m?'지난달':'지난 주';}
 filter.onsubmit=event=>{event.preventDefault();load(monthly()?'month='+encodeURIComponent(monthInput.value):(dateInput.value?'date='+encodeURIComponent(dateInput.value):''));};
 dateInput.addEventListener('change',()=>{if(dateInput.value&&!monthly())filter.requestSubmit();});
 monthInput.addEventListener('change',()=>{if(monthInput.value&&monthly())filter.requestSubmit();});
 unitInput.addEventListener('change',()=>{sync();if(monthly()){monthInput.value=(report?.period.start||serverMonth()).slice(0,7);load('month='+monthInput.value);}else load('date='+(report?.period.start||serverMonth()+'-01'));});
 const excel=b('엑셀 다운로드',()=>{const bytes=Uint8Array.from(atob(report.xlsxBase64),c=>c.charCodeAt(0));const file='OnCare_'+(report.period.mode==='month'?'월간':'주간')+'업무보고_'+report.period.start.replaceAll('-','')+'_'+report.period.end.replaceAll('-','')+'.xlsx';saveDownload(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),file);},'',true);
 const print=b('인쇄',()=>window.print(),'',true),pdf=b('PDF 저장',()=>{status.textContent='인쇄 창의 대상에서 PDF로 저장을 선택해 주세요.';window.print();},'',true);
 pdf.title='브라우저 인쇄 창에서 PDF로 저장';
 shell.append(n('div',{class:'heading'},title,n('div',{class:'actions weekly-screen-only'},excel,print,pdf)),filter,status,output);content.append(shell);sync();
 function restore(){const m=report.period.mode==='month';unitInput.value=m?'month':'week';dateInput.value=report.period.start;monthInput.value=report.period.start.slice(0,7);shell.dataset.mode=m?'month':'week';title.textContent=m?'월간 업무보고':'주간 업무보고';sync();}
 async function load(query=''){
  const request=++run;controller?.abort();controller=new AbortController();
  for(const action of [excel,print,pdf,previous,next])action.disabled=true;
  output.setAttribute('aria-busy','true');status.textContent='업무보고를 불러오는 중입니다.';
  try{const result=await api('/reports/weekly-work'+(query?'?'+query:''),'GET',undefined,true,{signal:controller.signal});if(request!==run||!content.isConnected)return;report=result;restore();output.replaceChildren(...reportBody(n,result).filter(item=>item!=null));status.textContent='';}
  catch(error){if(error.name==='AbortError'||request!==run||!content.isConnected)return;status.replaceChildren(n('p',{role:'alert',class:'error'},error.message||'업무보고를 불러오지 못했습니다.'));if(report)restore();}
  finally{if(request===run&&content.isConnected){output.setAttribute('aria-busy','false');for(const action of [excel,print,pdf,previous,next])action.disabled=!report;}}
 }
 return load();
}
