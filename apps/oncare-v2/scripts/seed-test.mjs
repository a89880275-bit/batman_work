import { mkdir,open } from 'node:fs/promises';
import { run } from './guard.mjs';
import { seedTestAccounts } from '../src/bootstrap.mjs';
const directory=new URL('../.local/',import.meta.url),file=new URL('test-accounts.json',directory);
await run(async({db,config})=>{
  if(!process.argv.includes('--allow-test-seed'))throw new Error('테스트 생성 명시 승인이 필요합니다.');
  const output=await seedTestAccounts(db,config.appEnv,async credentials=>{
    await mkdir(directory,{recursive:true});
    const handle=await open(file,'wx',0o600);
    try{await handle.writeFile(JSON.stringify(credentials,null,2),'utf8');}finally{await handle.close();}
  });
  console.log(output.length?'가상 계정 6개 생성 완료. .local/test-accounts.json에서 개별 임시 비밀번호를 확인하세요.':'기존 가상 계정을 보존했습니다. 비밀번호를 덮어쓰지 않았습니다.');
});
