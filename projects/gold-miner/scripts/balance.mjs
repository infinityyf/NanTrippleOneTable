import driver from '../rules.js'
import { minerals, PIVOT, fieldWidth, HEIGHT, moving, STAGE_MS, sweep, speed } from '../mine.js'

// A deterministic local test player. Estimates the nearest return on each ray
// over the next swing, with no advance knowledge of bag rolls or player actions.
function choose(s,p,pace) {
  let best=null, rate=0
  const limit=1+Math.ceil(2*Math.PI/speed(s.stage)*1000/pace)
  for(let k=0;k<limit;k++){
    const angle=sweep(p.phase+speed(s.stage)*pace*.001*k)
    const dx=Math.sin(angle),dy=Math.cos(angle)
    let reach=Math.min((HEIGHT-PIVOT-10)/dy,(dx>0?fieldWidth(s.crew.length)-10-p.x:p.x-10)/Math.abs(dx))
    let first=null
    for(const o of s.objects) {
      const y=o.y-PIVOT
      const x=moving(o,STAGE_MS-s.left+k*pace+Math.hypot(o.x-p.x,y)/.78)-p.x
      const d=dx*x+dy*y,offset=Math.abs(x*dy-y*dx)
      const r=minerals[o.t][0]+7
      if(d<0 || offset>r) continue
      const edge=d-Math.sqrt(r*r-offset*offset)
      if(edge>reach) continue
      reach=edge
      first=o.t
    }
    if(!first || first==='x') continue
    const [,v,speedIn]=minerals[first]
    const estimate=first==='b'?230:first==='s'?280:v
    const score=estimate/(.38+k*pace*.001+reach/780+reach/speedIn)
    if(score>rate) {rate=score;best=k}
  }
  return best
}
export function simulate(stage,count,pace=50,cutoff=STAGE_MS) {
  const seats=Array.from({length:count},(_,i)=>i+1)
  const s=driver.setup({seats})
  s.rng=52847
  const act=type=>driver.reduce(s,{seat:1,hostSeat:1,action:{type,stage}})
  act('select');act('start')
  const tick=(now,inputs=[])=>driver.frame(s,{now,inputs,hostSeat:1})
  tick(0); tick(3000)
  let time=0
  const next=new Map()
  while(s.status==='dig' && time<cutoff && s.crew.reduce((n,p)=>n+p.cash,0)<s.target) {
    const inputs=[]
    for(const p of s.crew) if(p.hook==='aim' && time>=(next.get(p.seat)||0)){
      const wait=choose(s,p,pace)
      if(wait===0) inputs.push({seat:p.seat,received:3000+time,action:{type:'drop',shot:p.shot,stage}})
      next.set(p.seat,time+(wait||2)*pace)
    }
    time+=pace;tick(time+3000,inputs)
  }
  return {stage,count,time,amount:s.crew.reduce((n,p)=>n+p.cash,0),target:s.target}
}
if(import.meta.main) for(let count=1;count<=driver.max;count++) {
  let worst=0,fail=0,avg=0,second=0
  const full=process.argv.includes('--full')
  const stages=full?Array.from({length:9999},(_,i)=>i+1):[...Array.from({length:100},(_,i)=>i+1),250,500,1000,9999,10000]
  for(const stage of stages){
    let r=simulate(stage,count)
    if(r.amount<r.target)second++
    for(const pace of [25,40,20,10])if(r.amount<r.target)r=simulate(stage,count,pace)
    if(r.amount<r.target){if(fail<6) console.log('MISS',r);fail++}
    avg+=r.time
    worst=Math.max(worst,r.time)
  }
  console.log(JSON.stringify({count,stages:stages.length,second,fail,worst,meanSeconds:avg/1000/stages.length}))
  if(fail)process.exitCode=1
}
