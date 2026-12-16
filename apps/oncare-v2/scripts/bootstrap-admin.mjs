import { run } from './guard.mjs';
import { bootstrapAdmin } from '../src/bootstrap.mjs';
await run(async({db})=>{
  const password=process.env.BOOTSTRAP_PASSWORD;
  const user=await bootstrapAdmin(db,{login_id:process.env.BOOTSTRAP_LOGIN_ID,display_name:process.env.BOOTSTRAP_DISPLAY_NAME,password});
  delete process.env.BOOTSTRAP_PASSWORD;
  console.log(`최초 관리자 생성 완료: ${user.login_id}. 최초 로그인에서 비밀번호를 변경하세요.`);
});
