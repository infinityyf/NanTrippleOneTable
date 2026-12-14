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

test('对手 5、6 已使用，4 足以保证得分',()=>{
  const view={seats:[1,4],points:[0,2],history:[{1:1,4:6},{1:2,4:5}],pick:null}
  assert.equal(decide(view,1).card,4)
})
for(const seats of [[1,4],[1,2,3,4,5,6]])test(seats.length+' 人密选、恢复和六轮结算',()=>{
  let r=run(game,{op:'setup',seats,bots:seats})
  for(let round=0;round<6;round++)for(const [i,seat] of seats.entries()){
    const before=r.views
    const a=decide(before[i+1],seat)
    r=act(r,seat,a)
    assert.equal(r.views[0].pick,null)
    if(i<seats.length-1){
      assert.equal(r.out.private,true)
      assert.equal(decide(r.views[i+1],seat),null)
      before.forEach((v,j)=>{if(j!==i+1)assert.deepEqual(v,r.views[j])})
      assert.equal(run(game,{op:'act',seats,state:r.state,seat,action:a}).error.code,'INVALID_CARD')
    }
    assert.deepEqual(run(game,{op:'project',seats,state:r.state}).views,r.views)
  }
  for(const s of seats)assert.equal(new Set(r.views[0].history.map(row=>row[s])).size,6)
  assert.deepEqual(r.out.scores,seats.map(s=>r.views[0].history.filter(row=>row[s]===Math.max(...Object.values(row))).length))
})
