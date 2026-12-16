import*as stock from'./inventory.mjs';import*as counts from'./inventory-counts.mjs';import{exportInventory,workbook,openingHeaders,parseOpeningXlsx}from'./inventory-excel.mjs';import{notFound}from'./store.mjs';import{assert,invalid}from'./errors.mjs';import*as v from'./validation.mjs';
export async function inventoryApi({db,actor,url,method,body,respond,headers}){
 const p=url.pathname.replace('/api/v1/inventory','').replace(/\/$/,'')||'/';
 const download=(bytes,name)=>{headers.set('content-type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');headers.set('content-disposition','attachment; filename="'+name+'.xlsx"');return new Response(bytes,{headers});};
 if(method==='GET'){
 if(p==='/references'){const refs=await stock.references(db,actor);refs.available_assets=(await db.query("SELECT a.id,a.name,a.asset_no,a.serial_no,a.equipment_type_id,a.status,p.item_id,p.location_id,p.custody FROM equipment_assets a LEFT JOIN inventory_asset_positions p ON p.asset_id=a.id WHERE a.status IN('STANDBY','COLLECTED') OR p.custody='ISSUED' ORDER BY a.name,a.id LIMIT 1000")).rows;return respond(refs);}
 if(p==='/balances')return respond(await stock.balances(db,actor,url));
 if(p==='/transactions')return respond(await stock.ledger(db,actor,url));
 if(p==='/period')return respond(await stock.period(db,actor,url));
 if(p==='/assets')return respond(await stock.assets(db,actor,url));
 if(p==='/reconciliation')return respond(await stock.reconciliation(db,actor));
 if(p==='/history')return respond(await stock.history(db,actor));
 if(p==='/returns')return respond((await db.query('SELECT r.*,m.name item_name,t.ledger_no origin_no FROM inventory_returns r JOIN item_master m ON m.id=r.item_id JOIN inventory_transactions t ON t.id=r.origin_transaction_id ORDER BY r.created_at DESC LIMIT 1000')).rows);
 if(p==='/import-batches')return respond(await counts.batches(db,actor));
 if(p==='/stocktakes')return respond(await counts.stocktakes(db,actor));
 if(p==='/opening-template')return download(workbook(openingHeaders,[]),'OnCare-opening-template');
 if(p==='/export'){const kind=v.enumValue(url.searchParams.get('kind')||'balances',['balances','ledger','period']),result=kind==='ledger'?await stock.ledger(db,actor,url):kind==='period'?await stock.period(db,actor,url):await stock.balances(db,actor,url);return download(exportInventory(result.rows,kind),'OnCare-inventory-'+kind);}
 const detail=p.match(/^\/import-batches\/([0-9a-f-]+)$/i);if(detail)return respond(await counts.batchDetail(db,actor,detail[1]));
 }
 if(method==='POST'){
 if(p==='/locations')return respond(await stock.saveLocation(db,actor,null,body),201);
 if(p==='/policies')return respond(await stock.savePolicy(db,actor,body));
 if(p==='/activate')return respond(await stock.activate(db,actor,body));
 const kind={'/manual-receipts':'MANUAL_IN','/issues':'ISSUE_OUT','/transfers':'TRANSFER','/disposals':'DISPOSAL_OUT'}[p];if(kind)return respond(await stock.move(db,actor,kind,body),201);
 if(p==='/returns')return respond(await stock.returnStock(db,actor,body),201);
 if(p==='/import-batches/preview'){if(body.file_base64){v.fields(body,['command_id','cutover_on','file_base64','notes']);body={command_id:body.command_id,cutover_on:body.cutover_on,notes:body.notes,rows:parseOpeningXlsx(body.file_base64)};}return respond(await counts.preview(db,actor,body),201);}
 if(p==='/stocktakes')return respond(await counts.createStocktake(db,actor,body),201);
 let match=p.match(/^\/transactions\/([0-9a-f-]+)\/reverse$/i);if(match)return respond(await stock.reverse(db,actor,match[1],body));
 match=p.match(/^\/import-batches\/([0-9a-f-]+)\/(approve|apply)$/i);if(match)return respond(await counts.batchAction(db,actor,match[1],match[2],body));
 match=p.match(/^\/stocktakes\/([0-9a-f-]+)\/approve$/i);if(match)return respond(await counts.approveStocktake(db,actor,match[1],body));
 match=p.match(/^\/returns\/([0-9a-f-]+)\/cancel$/i);if(match)return respond(await stock.cancelReturn(db,actor,match[1],body));
 }
 const location=p.match(/^\/locations\/([0-9a-f-]+)$/i);if(location&&method==='PATCH')return respond(await stock.saveLocation(db,actor,location[1],body));
 throw notFound();
}
