// Compare the current source and production assets to a previously built checkout.
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, readdir } from 'node:fs/promises';

async function measure(root) {
  const directory = resolve(root);
  const { pickRankedDeal, rankedDealLevel } = await import(pathToFileURL(join(directory,'src/spider-deals.js')));
  const avoid = Array.from({length:12}, (_,i) => i+1);
  let repeats = 0;
  const options = {avoid, random: () => (repeats++ % 1024)/1024};
  const batches = [];
  for (let batch=0; batch<11; batch++) {
    const start = performance.now();
    for (let i=0; i<10000; i++) {
      const seed = pickRankedDeal(1,'hell',options);
      if (rankedDealLevel(seed,1)!=='hell') throw new Error('Incorrect selected deal');
    }
    if (batch) batches.push((performance.now()-start)*1000/10000);
  }
  async function bytes(dir) {
    let total=0;
    for (const entry of await readdir(dir,{withFileTypes:true})) {
      const path=join(dir,entry.name);
      total+=entry.isDirectory()?await bytes(path):(await readFile(path)).length;
    }
    return total;
  }
  const source=await readFile(join(directory,'dist/src/spider-deals-data.js'));
  return {productionBytes:await bytes(join(directory,'dist')),catalogBytes:source.length,
    catalogGzip:gzipSync(source).length,medianSelectionAndLookupUs:batches.sort((a,b)=>a-b)[5]};
}
for (const root of process.argv.slice(2)) console.log(root,JSON.stringify(await measure(root)));
