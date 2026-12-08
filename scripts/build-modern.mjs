import {mkdir,cp,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,resolve,join,relative} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const {version: baseVersion}=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const {GITHUB_ACTIONS, GITHUB_RUN_NUMBER, GITHUB_RUN_ATTEMPT}=process.env;
let appVersion=baseVersion;
if(GITHUB_ACTIONS==='true'){
  const isPositiveInteger=value=>/^[1-9][0-9]*$/.test(value ?? '');
  if(!isPositiveInteger(GITHUB_RUN_NUMBER) || !isPositiveInteger(GITHUB_RUN_ATTEMPT)){
    throw new Error('GitHub Actions build requires a valid run number and attempt.');
  }
  const separator=baseVersion.includes('+') ? '.' : '+';
  appVersion=`${baseVersion}${separator}build.${GITHUB_RUN_NUMBER}.${GITHUB_RUN_ATTEMPT}`;
}
const dist=join(root,'dist');
await rm(dist,{recursive:true,force:true});
await mkdir(join(dist,'src'),{recursive:true});
await mkdir(join(dist,'cores'),{recursive:true});
for(const name of ['spider-ui.js','spider-core.js','spider-tap.js','spider-deals.js','spider-deals-data.js','spider.css','card-table.js','card-motion.js','card-motion-ios.js','card-motion-native.js','card-table.css','cards.js']){
  await cp(join(root,'src',name),join(dist,'src',name));
}
// Spider UI only needs the deterministic daily seed helper. Keep that exact
// upstream implementation without shipping unrelated games' replay adapters.
const shared=await readFile(join(root,'src/shared.js'),'utf8');
const dailyStart=shared.indexOf('/** One shared daily challenge');
if(dailyStart<0)throw new Error('The upstream daily helper changed; review this build.');
await writeFile(join(dist,'src/shared.js'),shared.slice(dailyStart));
await cp(join(root,'cores/spider.wasm'),join(dist,'cores/spider.wasm'));
await cp(join(root,'modern'),dist,{recursive:true});
const indexPath=join(dist,'index.html');
const indexHtml=await readFile(indexPath,'utf8');
await writeFile(indexPath,indexHtml.replaceAll('<!-- app-version -->',`v${appVersion}`));
await cp(join(root,'LICENSE'),join(dist,'LICENSE.txt'));
// Keep attribution with every deploy, including direct uploads without source.
await writeFile(join(dist,'credits.txt'),'Spider Club modern interface. Rules, interaction and base game UI from btahir/stillplay (MIT).\nhttps://github.com/btahir/stillplay\nSee LICENSE.txt.\n');
async function walk(dir){const files=[];for(const item of await readdir(dir,{withFileTypes:true})){const p=join(dir,item.name);files.push(...(item.isDirectory()?await walk(p):[p]));}return files;}
const paths=(await walk(dist)).map(p=>'/'+relative(dist,p).replaceAll('\\','/')).filter(p=>!['/sw.js','/_headers'].includes(p)).sort();
const hash=createHash('sha256');for(const p of paths)hash.update(p).update(await readFile(join(dist,p)));
const version=hash.digest('hex').slice(0,12);
const cache=`spider-club-${version}`;
await writeFile(join(dist,'sw.js'),`const CACHE=${JSON.stringify(cache)};\nconst FILES=${JSON.stringify(['/',...paths])};\nself.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.filter(path=>!path.startsWith('/splash/')))).then(()=>self.skipWaiting())));\nself.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('spider-club-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));\nself.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;\nif(e.request.mode==='navigate'){e.respondWith(fetch(e.request).catch(()=>caches.match('/')));return;}\nif(!FILES.includes(u.pathname))return;e.respondWith(caches.open(CACHE).then(async c=>(await c.match(e.request))||fetch(e.request)));});\n`);
console.log(`Built Spider Club v${appVersion}: ${paths.length} files, cache ${version}. No npm packages or C compiler required for this build.`);
