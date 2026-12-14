import test from 'node:test'
import assert from 'node:assert/strict'
import game from './rules.js'
import {run} from './runtime.js'

const decide=(view,seat)=>run(game,{op:'bot',seats:view.seats,view,seat}).action
const act=(result,seat,action)=>{
  const {state,views}=result
  const next=run(game,{op:'act',seats:views[0].seats,state,seat,action})
  assert.equal(next.error,undefined,JSON.stringify(next.error))
  return next
}

test('真人自由掷骰、历史截断、计分和旧版视图',()=>{
  const seats=[8]
  let r=run(game,{op:'setup',seats})
  assert.deepEqual(r.views[0],{seats,totals:[0],rolls:[]})
  for(let i=0;i<30;i++)r=act(r,8,{type:'roll',sides:6})
  assert.equal(r.views[1].rolls.length,24)
  assert.deepEqual(act(r,8,{type:'finish'}).out.scores,r.views[1].totals)
})
test('八席只跟真人，不连锁投掷，落后时用较大骰型',()=>{
  const seats=[1,2,3,4,5,6,7,8],bots=seats.slice(1)
  let r=run(game,{op:'setup',seats,bots})
  assert.equal(decide(r.views[8],8),null)
  for(const sides of [20,6,4,8]){
    r=act(r,1,{type:'roll',sides})
    for(const seat of bots){
      r=act(r,seat,decide(r.views[seat],seat))
      assert.equal(decide(r.views[seat],seat),null)
    }
  }
  assert.deepEqual(r.views[0].counts,Array(8).fill(4))
  assert.deepEqual(run(game,{op:'project',seats,state:r.state}).views,r.views)
  const v={...r.views[2],counts:[5,4,4,4,4,4,4,4],totals:[30,10,0,0,0,0,0,0]}
  assert.equal(decide(v,2).sides,20)
  v.totals[1]=40
  assert.equal(decide(v,2).sides,8)
})
test('纯机器人桌有限步结束',()=>{
  const seats=[1,5]
  let r=run(game,{op:'setup',seats,bots:seats})
  for(const s of seats)r=act(r,s,decide(r.views[0],s))
  assert.deepEqual(act(r,1,decide(r.views[1],1)).out.scores,r.views[0].totals)
})
