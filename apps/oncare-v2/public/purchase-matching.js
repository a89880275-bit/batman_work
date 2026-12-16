import{splitItemText}from'./purchase-parser.js';
// 공백/대소문자만 정규화하고 모델·규격의 문자와 숫자는 제거하지 않습니다.
export const normalizeIdentity=value=>String(value??'').normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
export const normalizeSpecification=value=>String(value??'').normalize('NFKC').replace(/\s+/g,' ').trim();
export function itemIdentity(row){const split=splitItemText(row.original_name??row.name??'');return{name:normalizeIdentity(split.item_name),specification:normalizeSpecification(row.original_specification||row.specification||split.specification)};}
export const sameSourceItem=(a,b)=>{const x=itemIdentity(a),y=itemIdentity(b);return x.name===y.name&&x.specification===y.specification;};
const stableMaster=(snapshot,item)=>['name','model_name','specification','code','unit','management_mode','equipment_type_id'].every(k=>(k==='specification'?normalizeSpecification:normalizeIdentity)(snapshot?.[k])===(k==='specification'?normalizeSpecification:normalizeIdentity)(item[k]));
export function mappingCandidates(row,items,history=[]){const identity=itemIdentity(row);if(!identity.name)return{candidates:[],automatic:null,reason:'EMPTY_NAME'};const active=items.filter(x=>x.active!==false),byId=new Map(active.map(x=>[x.id,x]));
 const remembered=history.filter(x=>sameSourceItem(row,x)&&byId.has(x.item_id)&&stableMaster(x.item_snapshot,byId.get(x.item_id)));const rememberedIds=new Set(remembered.map(x=>x.item_id));
 const candidates=active.flatMap(item=>{const name=normalizeIdentity(item.name),model=normalizeIdentity(item.model_name),spec=normalizeSpecification(item.specification),combined=normalizeIdentity([item.name,item.model_name].filter(Boolean).join(' '));const nameExact=identity.name===name||!!model&&identity.name===combined;const modelMatches=!model||[identity.name,normalizeIdentity(identity.specification)].some(x=>x===model||x.startsWith(model+' ')||x.endsWith(' '+model)||x.includes(' '+model+' '));const exact=nameExact&&identity.specification===spec&&modelMatches;const remembered=rememberedIds.has(item.id);const similar=nameExact||identity.name.includes(name)||name.includes(identity.name);return remembered||exact||similar?[{item,kind:remembered?'REMEMBERED':exact?'EXACT':'REVIEW',label:remembered?'거래처 확정 이력':exact?'이름·모델·규격 일치':'유사 품목 · 모델/규격 확인 필요'}]:[];}).sort((a,b)=>({REMEMBERED:0,EXACT:1,REVIEW:2}[a.kind]-{REMEMBERED:0,EXACT:1,REVIEW:2}[b.kind])||a.item.code.localeCompare(b.item.code));
 // 같은 원문에 서로 다른 확정 이력이 있으면 최신 건으로 임의 덮어쓰지 않습니다.
 const exact=candidates.filter(x=>x.kind==='EXACT');const automatic=rememberedIds.size===1?byId.get([...rememberedIds][0]):rememberedIds.size===0&&exact.length===1?exact[0].item:null;
 return{candidates,automatic,reason:rememberedIds.size>1?'CONFLICTING_HISTORY':automatic?(rememberedIds.size?'REMEMBERED':'EXACT'):'REVIEW'};
}

