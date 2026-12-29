import {zip} from './repair-export.mjs';

const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const packageRelations='http://schemas.openxmlformats.org/package/2006/relationships';
const relations='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]))
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
const countCells=row=>[...row.days,row.total,row.completed,row.pending];
const kst=value=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'medium'}).format(new Date(value));

export function exportWeeklyReport(report) {
  const {period,rows,totals,completionRate,observedAt,basis}=report;
  const monthly=period.mode==='month',lastColumn=String.fromCharCode(65+period.days.length+3);
  const data=[
    [monthly?'OnCare 월간 업무보고':'OnCare 주간 업무보고'],
    ['조회기간',period.start+' ~ '+period.end],
    ['조회일시 (KST)',kst(observedAt)],
    ['출력일시 (KST)',kst(Date.now())],
    [monthly?'월간 발생':'금주 발생',totals.total,'처리 완료',totals.completed,'미완료',totals.pending,'처리율 (%)',completionRate??'-'],
    ['장비구분',...period.days.map(day=>day.label),'합계','완료','미완료'],
    ...rows.map(row=>[row.name,...countCells(row)]),
    ['전체 합계',...countCells(totals)],
    ['집계 기준',basis],
    ['완료 상태는 조회 후 변경될 수 있습니다.'],
    [],['부서별 업무 발생현황'],['요청부서','발생 건수','비율 (%)'],
    ...(report.departments||[]).map(row=>[row.name,row.total,totals.total?Math.round(row.total*1000/totals.total)/10:0]),
    ['부서별 전체 합계',totals.total,totals.total?100:'-']
  ];
  const sheetData=data.map((row,i)=>
    '<row r="'+(i+1)+'">'+row.map((value,j)=>{
      const ref=String.fromCharCode(65+j)+(i+1);
      const style=i===0||i===5||i===6+rows.length?1:i===4&&j===7&&typeof value==='number'?2:0;
      return '<c r="'+ref+'" s="'+style+'"'+(typeof value==='number'?
        '><v>'+value+'</v></c>':' t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>');
    }).join('')+'</row>'
  ).join('');
  const criteriaRow=rows.length+8;
  const sheet=head+'<worksheet xmlns="'+main+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'+
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'+
    '<cols><col min="1" max="1" width="23" customWidth="1"/><col min="2" max="'+(period.days.length+4)+'" width="13" customWidth="1"/></cols>'+
    '<sheetData>'+sheetData+'</sheetData><mergeCells count="5"><mergeCell ref="A1:'+lastColumn+'1"/><mergeCell ref="B2:'+lastColumn+'2"/>'+
    '<mergeCell ref="B3:'+lastColumn+'3"/><mergeCell ref="B4:'+lastColumn+'4"/><mergeCell ref="B'+criteriaRow+':'+lastColumn+criteriaRow+'"/></mergeCells>'+
    '<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>'+
    '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
  const styles=head+'<styleSheet xmlns="'+main+'">'+
    '<numFmts count="1"><numFmt numFmtId="165" formatCode="0.0"/></numFmts>'+
    '<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/><color rgb="FFFFFFFF"/></font></fonts>'+
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
    '<fill><patternFill patternType="solid"><fgColor rgb="FF29485F"/><bgColor indexed="64"/></patternFill></fill></fills>'+
    '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'+
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>';
  return zip({
    '[Content_Types].xml':head+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'+
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':head+'<Relationships xmlns="'+packageRelations+'"><Relationship Id="rId1" Type="'+relations+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':head+'<workbook xmlns="'+main+'" xmlns:r="'+relations+'"><sheets><sheet name="'+(monthly?'월간 업무보고':'주간 업무보고')+'" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':head+'<Relationships xmlns="'+packageRelations+'"><Relationship Id="rId1" Type="'+relations+'/worksheet" Target="worksheets/sheet1.xml"/>'+
      '<Relationship Id="rId2" Type="'+relations+'/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':styles,
    'xl/worksheets/sheet1.xml':sheet
  });
}
