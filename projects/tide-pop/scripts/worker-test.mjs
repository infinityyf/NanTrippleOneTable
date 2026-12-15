import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const release=JSON.parse(readFileSync('dist/release.json','utf8'))
const seats=[2,4,7]
let calls=0
function invoke(input){
  const text='globalThis.nanInput='+JSON.stringify({seats,hostSeat:seats[0],...input})+';\n'+release.worker
  const child=spawnSync(process.execPath,['--permission','--max-old-space-size=64','--input-type=module'],{input:text,encoding:'utf8',timeout:3500,maxBuffer:2097152})
  assert.equal(child.status,0,child.error?.message||child.stderr.slice(-1000))
  calls++
  const res=JSON.parse(child.stdout)
  if(!res.error){
    assert.equal(res.views.length,seats.length+1)
    assert.ok(Buffer.byteLength(JSON.stringify(res.state))<=524288)
    assert.ok(!JSON.stringify(res.views).includes('"hidden"'))
    for(const [i,v] of res.views.entries()){
      const {self,...visible}=v
      assert.deepEqual(visible,res.views[0])
      assert.deepEqual(self,res.state.drives?.[seats[i-1]])
    }
  }
  return res
}
assert.equal(release.manifest.id,'tide-pop')
const setup=invoke({op:'setup'})
let state=setup.state
const act=(seat,action)=>invoke({op:'act',state,seat,action})
assert.deepEqual(invoke({op:'project',state}).views,setup.views)
assert.equal(act(null,{type:'start',fill:false}).error.code,'SEAT')
assert.equal(act(4,{type:'start',fill:false}).error.code,'START')
assert.equal(act(2,{type:'input',dir:5,drop:true}).error.code,'INVALID')
assert.equal(act(4,{type:'map',mapId:2}).error.code,'MAP_LOCKED')
assert.equal(act(2,{type:'map',mapId:20}).error.code,'INVALID')
assert.equal(invoke({op:'act',state,seat:2,hostSeat:4,action:{type:'start',fill:false}}).error.code,'START')
assert.equal(invoke({op:'act',state,seat:4,hostSeat:4,action:{type:'map',mapId:11}}).state.mapId,11)
assert.equal(invoke({op:'act',state,seat:4,hostSeat:4,action:{type:'start',fill:false}}).out.running,true)
const layouts=new Set()
for(let mapId=0;mapId<20;mapId++){
  const selected=act(2,{type:'map',mapId})
  state=selected.state
  assert.equal(selected.views[0].mapId,mapId)
  layouts.add(selected.views[0].map)
}
assert.equal(layouts.size,20)
state=act(2,{type:'start',fill:false}).state
assert.equal(state.mapId,19)
assert.equal(act(2,{type:'map',mapId:0}).error.code,'MAP_LOCKED')
assert.equal(state.actors.length,3)
assert.deepEqual(state.actors.map(p=>p.seat),seats)
// Simulate elapsed server time between independent invocations.
for(let i=0;i<2;i++){
  state.clock-=1380
  state=act(4,{type:'pulse'}).state
}
assert.ok(state.tick>=0)
const before=invoke({op:'project',state})
const drive=act(4,{type:'drive',seq:1,dir:4,drop:false})
assert.ok(drive.out.private)
assert.deepEqual(drive.views[0],before.views[0])
assert.equal(drive.views[2].self.seq,1)
state=drive.state
assert.equal(act(4,{type:'drive',seq:1,dir:2,drop:true}).error.code,'SUPERSEDED')
assert.deepEqual(invoke({op:'project',state}).views,drive.views)
state.clock-=75
state=act(2,{type:'pulse'}).state
assert.equal(state.drives[4].applied,1)
state=act(4,{type:'drive',seq:2,dir:0,drop:false}).state
state=act(7,{type:'input',dir:4,drop:true,once:true}).state
assert.equal(state.actors[2].pos,13)
assert.equal(state.bombs[0].seat,7)
state.clock-=400
state=act(2,{type:'input',dir:0,drop:true}).state
assert.equal(state.bombs.length,2)
assert.equal(state.actors[2].pos,13)
const restored=invoke({op:'project',state})
assert.deepEqual(restored.state,state)
// Settle an otherwise quiet final tick for the score ordering check.
state.bombs=[]
state.tick=3599
state.clock-=200
state.actors[0].hp=1
state.actors[2].hp=2
const end=act(4,{type:'pulse'})
assert.equal(end.state.phase,'over')
assert.deepEqual(end.out.scores,[10000,30000,20000])
state=end.state
assert.equal(act(4,{type:'pulse'}).error.code,'FINISHED')
console.log(calls+' isolated worker calls OK')
