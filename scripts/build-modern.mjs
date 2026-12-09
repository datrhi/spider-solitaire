import {mkdir,cp,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,resolve,join,relative} from 'node:path';

import {buildWebClip} from './build-webclip.mjs';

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
for(const name of ['spider-ui.js','spider-blocked.js','spider-core.js','spider-tap.js','spider-deals.js','spider-deals-data.js','spider.css','card-table.js','card-motion.js','card-motion-ios.js','card-motion-native.js','card-table.css','cards.js']){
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
await buildWebClip(dist);
const indexPath=join(dist,'index.html');
const indexHtml=await readFile(indexPath,'utf8');
await writeFile(indexPath,indexHtml.replaceAll('<!-- app-version -->',`v${appVersion}`));
await cp(join(root,'LICENSE'),join(dist,'LICENSE.txt'));
// Keep attribution with every deploy, including direct uploads without source.
await writeFile(join(dist,'credits.txt'),'Spider Solitaire modern interface. Rules, interaction and base game UI from btahir/stillplay (MIT).\nhttps://github.com/btahir/stillplay\nSee LICENSE.txt.\n');
async function walk(dir){const files=[];for(const item of await readdir(dir,{withFileTypes:true})){const p=join(dir,item.name);files.push(...(item.isDirectory()?await walk(p):[p]));}return files;}
const paths=(await walk(dist)).map(p=>'/'+relative(dist,p).replaceAll('\\','/')).filter(p=>!['/sw.js','/_headers'].includes(p)).sort();
const hash=createHash('sha256');for(const p of paths)hash.update(p).update(await readFile(join(dist,p)));
const version=hash.digest('hex').slice(0,12);
// Relative JS imports, CSS URLs and WASM URLs stay in the immutable namespace.
const workerSource=await readFile(join(root,'modern/service-worker.js'),'utf8');
const buildHash=createHash('sha256').update(version).update(workerSource).digest('hex').slice(0,12);
const prefix=`/builds/${buildHash}`;
const versionDir=join(dist,prefix);
await mkdir(versionDir,{recursive:true});
const runtime=paths.filter(p=>!p.startsWith('/splash/') && !['/service-worker.js','/index.html','/LICENSE.txt','/credits.txt','/spider-club.mobileconfig'].includes(p));
for(const p of runtime){
  await mkdir(dirname(join(versionDir,p)),{recursive:true});
  await cp(join(dist,p),join(versionDir,p));
  if(p==='/manifest.webmanifest'){
    const manifest=JSON.parse(await readFile(join(versionDir,p),'utf8'));
    for(const icon of manifest.icons) icon.src=prefix+icon.src;
    await writeFile(join(versionDir,p),JSON.stringify(manifest));
  }
}
let html=await readFile(indexPath,'utf8');
html=html.replace('</head>',`<meta name="spider-build" content="${buildHash}"><meta name="spider-version" content="${appVersion}"></head>`)
  .replace(/(href|src)="(\/(?!splash\/|manifest\.webmanifest)[^"#]+)"/g,(_,attr,url)=>`${attr}="${runtime.includes(url) ? prefix+url : url}"`);
await writeFile(indexPath,html);
await writeFile(join(versionDir,'index.html'),html);
const precache=[];
for(const p of [...runtime,'/index.html']){
  precache.push([p==='/index.html' ? prefix+'/' : prefix+p,createHash('sha256').update(await readFile(join(versionDir,p))).digest('hex')]);
}
const worker=workerSource.replace("'__BUILD__'",JSON.stringify(buildHash))
  .replace("'__VERSION__'",JSON.stringify(appVersion)).replace('__FILES__',JSON.stringify(precache));
await writeFile(join(dist,'sw.js'),worker);
await rm(join(dist,'service-worker.js'));
await writeFile(join(dist,'version.json'),JSON.stringify({build:buildHash,version:appVersion}));
console.log(`Built Spider Solitaire v${appVersion}: ${precache.length} verified offline resources, build ${buildHash}.`);
