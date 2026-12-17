// Execute only this project's generated worker, using the documented host entry points.
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const bytes=readFileSync('dist/release.json')
const packet=JSON.parse(bytes)
const {manifest,contract,worker}=packet
assert.equal(manifest.id,'gold-miner')
assert.equal(contract.realtime,1)
assert.equal(contract.min,1)
assert.equal(contract.max,6)
const url='data:text/javascript;base64,'+Buffer.from(worker).toString('base64')
function run(input) {
  const script='globalThis.nanInput='+JSON.stringify(input)+';await import('+JSON.stringify(url)+')'
  const r=spawnSync(process.execPath,['--input-type=module','--permission','--max-old-space-size=64'],{input:script,encoding:'utf8',timeout:3500,windowsHide:true})
  assert.equal(r.status,0,r.stderr.slice(0,420))
  return JSON.parse(r.stdout)
}
globalThis.nanInput={op:'stream'}
await import(url)
for(const seats of [[3],[1,2,3,4,5],[1,2,3,4,5,6]]) {
  const hostSeat=seats.at(-1)
  const context={seats,hostSeat}
  const {state}=run({...context,op:'setup'})
  const frame=(state,now,inputs=[])=>globalThis.nanFrame({...context,op:'frame',state,now,inputs})
  assert.deepEqual(frame(state,0).out,{})
  const initial=run({...context,op:'act',state,seat:hostSeat,action:{type:'start',stage:1}})
  assert.deepEqual(initial.out,{running:true})
  const start=frame(initial.state,10000)
  const inputs=seats.map(seat=>({seat,received:13000,action:{type:'drop',shot:0,stage:1}}))
  const active=frame(start.state,13050,inputs)
  assert(active.state.crew.every(p=>p.shot===1))
  const copy=run({...context,op:'project',state:active.state})
  assert.deepEqual(copy.views,active.views)
  const final=frame(active.state,13000+active.state.left+50)
  assert.equal(final.out.scores.length,seats.length)
  assert.equal(final.state.status,'done')
  console.log(seats.length+' seat(s), active bytes',Buffer.byteLength(JSON.stringify(active)),'scores',final.out.scores)
}
console.log('worker OK',createHash('sha256').update(bytes).digest('hex'))
