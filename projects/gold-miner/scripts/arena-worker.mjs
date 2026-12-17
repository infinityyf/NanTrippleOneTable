import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {run} from '../runtime.js'
import rules from '../rules.js'
import {fieldReader,oreList} from '../mine.js'
const packet=JSON.parse(readFileSync('dist/release.json'))
globalThis.nanInput={op:'stream'}
await import('data:text/javascript;base64,'+Buffer.from(packet.worker).toString('base64'))
const report=[]
const withBots=process.argv.includes('--bots')
for(const [mode,n] of [['ffa',2],['ffa',3],['ffa',4],['ffa',5],['ffa',6],['duo',4],['trio',6]]){
  const seats=Array.from({length:n},(_,i)=>i+1)
  const bots=withBots?seats.slice(1):[]
  const hostSeat=seats[0],ctx={seats,hostSeat,bots}
  const read=fieldReader()
  let state=rules.setup(ctx)
  state.rng=17
  for(const action of [{type:'mode',mode,stage:1},{type:'start',stage:1}]){
    state=run(rules,{...ctx,op:'act',action,state,seat:hostSeat}).state
  }
  const durations=[]
  let blasts=0,water=0,peak=0,shots=0
  for(let now=0;now<=365000;now+=50){
    const inputs=[]
    for(const p of state.crew){
      if(p.bot)continue
      let type
      if(state.status==='shop')type='ready'
      if(state.status==='dig' && p.hook==='aim' && (now/50+p.seat)%5===0){type='drop';shots++}
      if(p.load && p.bombs && state.status==='dig' && !['O','d','M'].includes(p.load.t)){type='blast';blasts++}
      if(type)inputs.push({seat:p.seat,received:now-20,
        action:{type,stage:state.stage,...(type==='ready'?{}:{shot:p.shot})}})
    }
    const batch={...ctx,op:'frame',state,now,inputs}
    const start=performance.now()
    const r=globalThis.nanFrame(batch)
    durations.push(performance.now()-start)
    const view=r.views[0]
    assert.equal(oreList(read(view.stage,n,view.ore)),oreList(r.state.objects))
    peak=Math.max(peak,Buffer.byteLength(JSON.stringify(view)))
    if(now%500===0||inputs.length){
      const replay=run(rules,JSON.parse(JSON.stringify(batch)))
      assert.deepEqual(replay.out,r.out)
      assert.deepEqual(replay.state,r.state)
      assert.deepEqual(replay.views[0],view)
    }
    state=r.state
    water+=view.effects.filter(e=>e.type==='splash'&&e.age<50).length
    if(state.status==='done'){
      assert.equal(state.round,6)
      assert.equal(r.out.scores.length,n)
      for(const [i,p] of state.crew.entries()){
        const expected=mode==='ffa'?p.earned:state.crew.reduce((sum,q,j)=>sum+(j%2===i%2?q.earned:0),0)
        assert.equal(r.out.scores[i],expected)
        if(bots.includes(p.seat))assert(p.bot && p.shot>0 && p.earned>0)
      }
      break
    }
  }
  assert.equal(state.status,'done')
  assert(shots>0)
  if(!withBots)assert(shots>100 && blasts>0 && water>0)
  durations.sort((a,b)=>a-b)
  const record={mode,n,...(withBots?{bots:bots.length,aiShots:state.crew.slice(1).map(p=>p.shot)}:{}),frames:durations.length,shots,blasts,water,peak,p95ms:+durations[Math.floor(durations.length*.95)].toFixed(3),maxMs:+durations.at(-1).toFixed(3)}
  console.log(JSON.stringify(record))
  report.push(record)
}
mkdirSync('output',{recursive:true})
writeFileSync(withBots?'output/arena-worker-ai.json':'output/arena-worker.json',JSON.stringify(report,null,2)+'\n')
