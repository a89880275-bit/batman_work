import { loadConfig } from '../src/config.mjs';
import { createDatabase } from '../src/database.mjs';
export function guardedDatabase() {
  const config=loadConfig();
  if(!['LOCAL','TEST'].includes(config.appEnv))throw new Error('1단계 CLI는 PRODUCTION에서 실행할 수 없습니다.');
  const args=process.argv.slice(2), at=args.indexOf('--confirm-environment');
  if(args[at+1]!==config.appEnv||at<0)throw new Error('--confirm-environment LOCAL 또는 TEST로 대상을 명시해야 합니다.');
  if(!config.databaseUrl||!config.secret)throw new Error('.env의 DB 및 세션 설정이 필요합니다.');
  let name;
  try { name=decodeURIComponent(new URL(config.databaseUrl).pathname.slice(1)); } catch { throw new Error('DATABASE_URL 형식을 확인해 주세요.'); }
  if(!process.env.DB_DATABASE_NAME||name!==process.env.DB_DATABASE_NAME)throw new Error('DB_DATABASE_NAME과 실제 연결 대상이 일치해야 합니다.');
  return {config,db:createDatabase(config)};
}
export async function run(task) {
  let db;
  try {const context=guardedDatabase();db=context.db;await task(context);}
  catch(error){console.error(error.name==='AppError'?error.message:'실행하지 못했습니다. 환경·대상 DB·마이그레이션·권한을 확인하세요. 비밀값은 출력하지 않습니다.');process.exitCode=1;}
  finally{await db?.close();}
}
