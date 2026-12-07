"""Screen contiguous seed ranges in parallel; checkpoint each 64-seed block."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from evaluate import CACHE, compile_tools, STAGES, atomic, evaluate
import subprocess

def block(job):
    suits, first, count = job
    dest = CACHE/'blocks'/f'{suits}-{first}-{count}.json'
    if dest.exists(): return json.loads(dest.read_text())
    n, offset = STAGES['screen']
    output = subprocess.check_output([CACHE/'play',*map(str,[suits,first,count,n,offset])])
    rows=[]
    for line in output.splitlines():
        row=json.loads(line)
        wins=sum(t[3] for t in row['trials'])
        hidden=min(t[6] for t in row['trials'])
        # Stratified screen. Include near-completions in the scarce 4-suit
        # winning tail, double losses for Hell, double wins for easier boards.
        seed=row['seed']
        if suits==1 or wins or (suits==2 and seed%16==0) or (suits==4 and (hidden<=11 or seed%64==0)):
            rows.append([seed,min((t[-1] for t in row['trials'] if t[-1]),key=len,default='')])
    atomic(dest,json.dumps(rows,separators=(',',':')))
    return rows

def sweep(suits,first,count,jobs):
    with ThreadPoolExecutor(jobs) as pool:
        blocks=[(suits,i,min(64,first+count-i)) for i in range(first,first+count,64)]
        results=list(pool.map(block,blocks))
        keys=[(suits,seed,'panel') for rows in results for seed,_ in rows]
        for _ in pool.map(evaluate,keys): pass
    print(f'{suits} suits: screened {count}, evaluated {len(keys)}',flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('suits',type=int,choices=[1,2,4])
    p.add_argument('first',type=int);p.add_argument('count',type=int)
    p.add_argument('--jobs',type=int,default=8)
    a=p.parse_args()
    if min(a.first,a.count,a.jobs)<1 or a.first+a.count-1>2147483647:p.error('invalid range or worker count')
    compile_tools();sweep(a.suits,a.first,a.count,a.jobs)
