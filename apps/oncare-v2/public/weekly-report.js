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
  const values=[totals.total,totals.completed,totals.pending,completionRate===null?'-':completionRate.toFixed(1)+'%'];
  const kpis=n('dl',{class:'weekly-kpis','aria-label':'주간 업무현황'},
    keys.map((key,i)=>n('div',{class:'weekly-kpi','data-metric':i},n('dt',{},key),n('dd',{},typeof values[i]==='number'?fmt.format(values[i]):values[i]))));
  const numberCells=row=>[...row.days,row.total,row.completed,row.pending].map(value=>n('td',{},fmt.format(value)));
  const head=['장비구분',...period.days.map(day=>day.label),'합계','완료','미완료'];
  const table=n('table',{},n('thead',{},n('tr',{},head.map(value=>n('th',{scope:'col'},value)))),
    n('tbody',{},rows.map(row=>n('tr',{},n('th',{scope:'row'},row.name),numberCells(row)))),
    n('tfoot',{},n('tr',{},n('th',{scope:'row'},'전체 합계'),numberCells(totals))));
  const ranked=[...rows].sort((a,b)=>b.total-a.total);
  return [
    n('div',{class:'weekly-period'},
      n('strong',{},period.start+' ~ '+period.end),
      period.inProgress?n('span',{class:'weekly-live'},'진행 중인 주간보고'):null),
    n('p',{class:'weekly-note'},'완료·미완료는 조회 시점의 현재 상태입니다. 같은 주를 다시 조회해도 처리실적이 달라질 수 있습니다.'),
    kpis,
    n('section',{class:'panel weekly-table'},n('h2',{},'장비별·요일별 집계'),
      n('div',{class:'table-scroll',tabindex:0,role:'region','aria-label':'장비별·요일별 집계표'},table)),
    n('div',{class:'weekly-charts'+(rows.length>15?' weekly-large':'')},
      n('section',{class:'panel'},n('h2',{},'요일별 업무 발생현황'),
        barMetrics(n,period.days.map((day,i)=>[day.label,totals.days[i]]),true)),
      n('section',{class:'panel'},n('h2',{},'장비별 업무 발생현황'),
        ranked.length?barMetrics(n,ranked.map(row=>[row.name,row.total]),false):n('p',{},'표시할 장비분류가 없습니다.'))),
    n('p',{class:'weekly-footnote'},report.basis+' · 조회일시 '+timestamp.format(new Date(report.observedAt)))
  ];
}

export async function renderWeeklyReport(content,{node:n,button:b,field,api}) {
  let report,run=0,controller;
  const shell=n('article',{class:'weekly-report'}),output=n('div',{class:'weekly-output'});
  const status=n('div',{class:'weekly-screen-only','aria-live':'polite'});
  const date=field('기준일','date','',{type:'date'});
  const dateInput=date.querySelector('input');
  const navigation=n('div',{class:'weekly-week-buttons'});
  const previous=b('전주',()=>load('date='+shiftWeek(report.period.start,-1)),'',true);
  const next=b('차주',()=>load('date='+shiftWeek(report.period.start,1)),'',true);
  navigation.append(previous,next,b('이번 주',()=>load('week=current')),b('지난 주',()=>load('week=previous')));
  const filter=n('form',{class:'panel weekly-controls weekly-screen-only'},navigation,date,
    n('button',{type:'submit',class:'primary'},'조회'));
  filter.onsubmit=event=>{event.preventDefault();load(dateInput.value?'date='+encodeURIComponent(dateInput.value):'');};
  dateInput.addEventListener('change',()=>{if(dateInput.value)filter.requestSubmit();});
  const excel=b('엑셀 다운로드',()=>{
    const bytes=Uint8Array.from(atob(report.xlsxBase64),char=>char.charCodeAt(0));
    const file='OnCare_주간업무보고_'+report.period.start.replaceAll('-','')+'_'+report.period.end.replaceAll('-','')+'.xlsx';
    saveDownload(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),file);
  },'',true);
  const print=b('인쇄',()=>window.print(),'',true);
  const pdf=b('PDF 저장',()=>{status.textContent='인쇄 창의 대상에서 PDF로 저장을 선택해 주세요.';window.print();},'',true);
  pdf.title='브라우저 인쇄 창에서 PDF로 저장';
  shell.append(n('div',{class:'heading'},n('h1',{},'주간 업무보고'),
    n('div',{class:'actions weekly-screen-only'},excel,print,pdf)),filter,status,output);
  content.append(shell);

  async function load(query=''){
    const request=++run;
    controller?.abort();
    controller=new AbortController();
    for(const action of [excel,print,pdf,previous,next])action.disabled=true;
    output.setAttribute('aria-busy','true');
    status.textContent='주간 업무보고를 불러오는 중입니다.';
    try{
      const result=await api('/reports/weekly-work'+(query?'?'+query:''),'GET',undefined,true,{signal:controller.signal});
      if(request!==run||!content.isConnected)return;
      report=result;
      dateInput.value=result.period.start;
      output.replaceChildren(...reportBody(n,result));
      status.textContent='';
    }catch(error){
      if(error.name==='AbortError'||request!==run||!content.isConnected)return;
      status.replaceChildren(n('p',{role:'alert',class:'error'},error.message||'주간 업무보고를 불러오지 못했습니다.'));
      if(report)dateInput.value=report.period.start;
    }finally{
      if(request===run&&content.isConnected){
        output.setAttribute('aria-busy','false');
        for(const action of [excel,print,pdf,previous,next])action.disabled=!report;
      }
    }
  }

  return load();
}
