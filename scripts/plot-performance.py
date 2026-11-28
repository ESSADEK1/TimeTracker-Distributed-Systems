#!/usr/bin/env python3
"""Plot measured k6 summaries. Refuses missing data; charts are never filled with example values."""
import csv, json, statistics
from pathlib import Path
from PIL import Image, ImageDraw
ROOT=Path(__file__).resolve().parents[1]
source=ROOT/'artifacts/experiments/performance'; out=ROOT/'artifacts/experiments/performance/graphs'; out.mkdir(parents=True,exist_ok=True)
files=sorted(source.glob('*.json'))
if not files: raise SystemExit('No k6 summary JSON found; run scripts/run-performance.ps1 first.')
rows=[]
for f in files:
 d=json.loads(f.read_text(encoding='utf-8-sig')); vus=int(f.stem.split('-v')[1].split('-')[0]); m=d.get('metrics',{})
 latency=m.get('http_req_duration',{}).get('values',{}); req=m.get('http_reqs',{}).get('values',{})
 rows.append((vus,float(latency.get('p(95)',0)),float(req.get('rate',0))))
levels=sorted(set(r[0] for r in rows)); summary=[]
for v in levels:
 same=[r for r in rows if r[0]==v]
 summary.append((v,statistics.median(x[1] for x in same),statistics.median(x[2] for x in same)))

def chart(name,title,index,unit):
 w,h=1100,620; im=Image.new('RGB',(w,h),'white'); dr=ImageDraw.Draw(im); dr.text((55,30),title,fill='#202738'); left,top,right,bottom=100,95,1030,525
 vals=[r[index] for r in summary]; ymax=max(vals) or 1
 for j in range(5):
  y=bottom-(bottom-top)*j/4; dr.line((left,y,right,y),fill='#e3e1e9',width=1);dr.text((25,y-7),f'{ymax*j/4:.1f}',fill='#596273')
 points=[]
 for i,row in enumerate(summary):
  x=left+(right-left)*i/max(1,len(summary)-1); y=bottom-(bottom-top)*row[index]/ymax;points.append((x,y));dr.text((x-14,bottom+18),str(row[0]),fill='#202738');dr.text((x-30,y-25),f'{row[index]:.1f}',fill='#6336a6')
 if len(points)>1: dr.line(points,fill='#6336a6',width=4)
 for x,y in points: dr.ellipse((x-6,y-6,x+6,y+6),fill='#e58b38')
 dr.text((left,570),f'Virtual users (x) · {unit} (y) · median across available repetitions',fill='#596273')
 im.save(out/name)
chart('latency-vs-load.png','TimeTracker — p95 HTTP latency by load',1,'ms')
chart('throughput-vs-load.png','TimeTracker — throughput by load',2,'requests/second')
latfile=source/'event-latency.csv'
if latfile.exists():
 with latfile.open(newline='',encoding='utf-8-sig') as f: vals=[float(r['latency_ms']) for r in csv.DictReader(f)]
 if vals:
  im=Image.new('RGB',(1100,620),'white');dr=ImageDraw.Draw(im);dr.text((55,30),'TimeTracker — event projection latency distribution',fill='#202738');vals.sort();n=len(vals);bins=min(20,max(5,int(n**.5)));counts=[0]*bins
  for x in vals: counts[min(bins-1,int(x/max(vals,1e-9)*bins))]+=1
  high=max(counts) or 1
  for i,c in enumerate(counts):
   x0=100+i*900/bins;x1=100+(i+1)*900/bins-3;y1=525;y0=y1-400*c/high;dr.rectangle((x0,y0,x1,y1),fill='#6336a6')
  dr.text((100,570),f'n={n}; median={statistics.median(vals):.1f} ms; p95={sorted(vals)[min(n-1,int(.95*n))]:.1f} ms',fill='#596273');im.save(out/'event-latency-distribution.png')
else:
 print('Event latency graph omitted: no event-latency.csv present.')
print(f'Generated HTTP charts from {len(rows)} recorded run summaries at {out}')
