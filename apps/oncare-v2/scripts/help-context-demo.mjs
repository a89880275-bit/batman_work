// Explicit synthetic-only development server; never reads .env or a hospital TXT.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fixture} from '../tests/helpers.mjs';
import {createApplication} from '../src/application.mjs';
import {createLocalServer} from '../src/server.mjs';
if(process.argv.length!==3||process.argv[2]!=='--synthetic-demo')throw Error('Explicit --synthetic-demo required. No hospital data.');
const f=await fixture({port:4497});
for(const code of ['NS01','NS02'])await f.db.query("INSERT INTO departments(code,name,category) VALUES($1,$2,'OTHER')",[code,'가상 검증부서 '+code]);
const config={...f.config,helpEnabled:true,helpAllowedNetworks:'127.0.0.1',helpPcMetadata:true};
const server=createLocalServer(createApplication({config,db:f.db}));
const out=new URL('../.local/help-context-demo/',import.meta.url);await mkdir(out,{recursive:true});
const cases=JSON.parse(await readFile(new URL('../tests/fixtures/emr-cp949-cases.json',import.meta.url),'utf8'));
await writeFile(new URL('DEPT_INFO.synthetic.txt',out),Buffer.from(cases.find(c=>c.name.startsWith('unsorted')).base64,'base64'));
await new Promise((ok,no)=>{server.once('error',no);server.listen(config.port,'127.0.0.1',ok);});
console.log('SYNTHETIC MEMORY DB ONLY · no .env / no external DB / no hospital file');
console.log(config.origin+'/ichacare911/help');
console.log('POST '+config.origin+'/api/v1/help/context');
console.log('CP949 fixture: .local/help-context-demo/DEPT_INFO.synthetic.txt');
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(async()=>{await f.close();process.exit(0);}));
