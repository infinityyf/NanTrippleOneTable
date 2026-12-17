// A fixed-seed cadence without aim assistance, for comparing player counts only.
import driver from '../rules.js'
import { random, total, STAGE_MS } from '../mine.js'
function round(stage,n) {
  const seats=Array.from({length:n},(_,i)=>i+1)
  const s=driver.setup({seats})
  s.rng=stage
  const clocks=seats.map(seat=>random(stage*2017+seat*9283))
  const due=seats.map(()=>0)
  for(const type of ['select','start'])driver.reduce(s,{seat:1,hostSeat:1,action:{type,stage}})
  const tick=(now,inputs=[])=>driver.frame(s,{now,inputs,hostSeat:1})
  tick(0)
  for(let t=0;t<STAGE_MS;t+=100){
    const inputs=[]
    for(const [i,p] of s.crew.entries()){
      if(p.hook!=='aim')continue
      if(!due[i])due[i]=t+500+Math.floor(clocks[i]()*16)*100
      if(t<due[i])continue
      due[i]=0
      inputs.push({seat:p.seat,action:{type:'drop',shot:p.shot,stage},received:3000+t})
    }
    tick(3000+t+100,inputs)
    if(total(s)>=s.target)return t+100
  }
  return Infinity
}

for(let n=1;n<=driver.max;n++){
  const times=[]
  for(let i=0;i<210;i++)times.push(round(i<70?i+1:100+i*37,n))
  times.sort((a,b)=>a-b)
  const passed=times.filter(Number.isFinite).length
  console.log({seats:n,passed,p50ms:times[104],p90ms:times[188]})
}
