import { run } from './guard.mjs';
import { migrate } from '../src/migrations.mjs';
await run(async({db,config})=>{const applied=await migrate(db,config.appEnv);console.log(`마이그레이션 ${applied.length}개 적용 완료. 비밀값은 출력하지 않았습니다.`);});
