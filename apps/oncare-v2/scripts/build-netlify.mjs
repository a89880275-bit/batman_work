// Portable deploy artifact: no Windows pnpm junctions, dotenv files or test tools.
import {cp,mkdir,readFile,writeFile,readdir,lstat} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const app=fileURLToPath(new URL('../',import.meta.url));
export async function buildNetlifyArtifact(target=join(app,'.netlify/deploy-artifact')){
 await mkdir(target,{recursive:true});
 for(const folder of ['public','src','netlify/functions'])await cp(join(app,folder),join(target,folder),{recursive:true,dereference:true});
 const manifest=JSON.parse(await readFile(join(app,'package.json'),'utf8'));
 await writeFile(join(target,'package.json'),JSON.stringify({name:'oncare-v2-deploy-artifact',private:true,type:'module',engines:manifest.engines,dependencies:manifest.dependencies},null,2));
 await cp(join(app,'netlify.toml'),join(target,'netlify.toml'));
 const versions=new Map();
 async function materialize(name,request){
  let entry;try{entry=request.resolve(name+'/package.json');}catch{entry=request.resolve(name);}
  let folder=dirname(entry),pkg;
  for(;;){try{const p=JSON.parse(await readFile(join(folder,'package.json'),'utf8'));if(p.name===name){pkg=p;break;}}catch{}const parent=dirname(folder);if(parent===folder)throw Error('Cannot resolve production dependency '+name);folder=parent;}
  if(versions.has(name)){if(versions.get(name)!==pkg.version)throw Error('Conflicting production dependency '+name);return;}
  versions.set(name,pkg.version);
  await cp(folder,join(target,'node_modules',name),{recursive:true,dereference:true,filter:source=>source===folder||!source.slice(folder.length+1).split(/[\\/]/).includes('node_modules')});
  const local=createRequire(join(folder,'package.json'));
  for(const dependency of Object.keys(pkg.dependencies||{}))await materialize(dependency,local);
  for(const dependency of Object.keys(pkg.optionalDependencies||{})){try{local.resolve(dependency);}catch{continue;}await materialize(dependency,local);}
 }
 for(const name of Object.keys(manifest.dependencies||{}))await materialize(name,createRequire(join(app,'package.json')));
 let files=0;async function verify(folder){for(const entry of await readdir(folder,{withFileTypes:true})){const path=join(folder,entry.name);if((await lstat(path)).isSymbolicLink())throw Error('Symlink in deployment artifact');if(entry.isDirectory())await verify(path);else{if(entry.name.startsWith('.env')||entry.name.endsWith('.private.json'))throw Error('Private file in deployment artifact');files++;}}}await verify(target);
 return{target,production_packages:versions.size,files,symlinks:0};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await buildNetlifyArtifact(process.argv[2]?resolve(process.argv[2]):undefined)));
