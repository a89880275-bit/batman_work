import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export async function verifyV1Sources(){
 const baseline=JSON.parse(await readFile(new URL('./fixtures/v1-source-baseline.json',import.meta.url),'utf8'));
 for(const row of baseline){const bytes=await readFile(new URL('../../../'+row.path,import.meta.url));
  if(row.path==='.gitignore'){
   // Deployment may append exclusions; every original rule must remain, in order.
   const original=await readFile(new URL('./fixtures/v1-ignore-rules.txt',import.meta.url),'utf8');
   const current=bytes.toString('utf8').replaceAll('\r\n','\n');assert(current.startsWith(original.replaceAll('\r\n','\n').trimEnd()),'original ignore rules preserved');
   for(const pattern of ['.env','node_modules/','.netlify/','**/*.private.json'])assert(current.includes(pattern),'sensitive artifact exclusion: '+pattern);
  }else {const candidate=row.canonical_sha256?bytes.toString('utf8').replaceAll('\r\n','\n'):bytes;assert.equal(createHash('sha256').update(candidate).digest('hex').toUpperCase(),(row.canonical_sha256||row.sha256).toUpperCase(),row.path);}
 }
}
