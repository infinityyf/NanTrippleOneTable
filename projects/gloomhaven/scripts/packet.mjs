// Invoke the packaged ESM worker in fresh processes, with no inherited game state.
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const packet=JSON.parse(readFileSync('dist/release.json','utf8'))
const seats=[1,4]
let hostSeat=4
function call(op,state,seat,action){
 const input='globalThis.nanInput='+JSON.stringify({op,seats,state,seat,hostSeat,action})+';\n'+packet.worker
 const proc=spawnSync(process.execPath,['--input-type=module','-'],{input,encoding:'utf8',maxBuffer:3*1024*1024})
 assert.equal(proc.status,0,proc.stderr.slice(-2000))
 return JSON.parse(proc.stdout)
}
let r=call('setup')
function send(i,type,fields={}){
 r=call('act',r.state,seats[i],{type,hero:'h'+i,...fields})
 assert.ok(!r.error,JSON.stringify(r.error))
}
send(0,'class',{key:'BR'});send(1,'class',{key:'SW'})
for(const i of [0,1])send(i,'ready',{n:r.state.units[i].questOptions[0]})
for(const i of [0,1])send(i,'deploy',{n:r.state.units[i].goalOptions[0],key:Object.values(r.state.cells).filter(c=>c.t==='s')[i].k})
const before=r.views
send(0,'plan',{ids:['BR2','BR5']})
assert.equal(r.out.private,true)
for(const i of [0,2])assert.deepEqual(before[i],r.views[i])
assert.ok(call('act',r.state,1,{type:'plan',hero:'h0',ids:['BR2','BR5']}).error)
assert.deepEqual(call('project',r.state).views,r.views)
send(1,'plan',{ids:['SW2','SW3']})
assert.equal(r.views[1].phase,'turn')
assert.equal(call('act',r.state,1,{type:'retreat'}).error.code,'HOST_ONLY')
send(1,'retreat')
hostSeat=null
assert.equal(call('act',r.state,4,{type:'finish'}).error.code,'HOST_ONLY')
hostSeat=1
assert.equal(call('act',r.state,4,{type:'town'}).error.code,'HOST_ONLY')
send(0,'finish')
assert.deepEqual(r.out.scores,[0,0])
console.log('Packaged worker passed: startup, 2 seats, privacy, duplicate plan, restore, reveal and final scores')
