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

const seats=[1,2]
const start=()=>run(game,{op:'setup',seats,bots:seats})
test('先占天元、堵断四，自己的必胜手优先',()=>{
  const d=start().views[1]
  const move=(x,y)=>({type:'place',x,y})
  assert.equal(decide(d,2),null)
  assert.deepEqual(decide(d,1),move(7,7))
  for(const x of [0,1,3,4])d.board[x]=2
  assert.deepEqual(decide(d,1),move(2,0))
  for(let k=0;k<4;k++)d.board[224-16*k]=1
  assert.deepEqual(decide(d,1),move(10,10))
})
test('机器人完整对局、不可覆盖、恢复后按席计分',()=>{
  let r=start()
  for(let n=0;n<225&&!r.out.scores;n++){
    const seat=r.views[0].turn
    const a=decide(r.views[seat],seat)
    assert.equal(r.views[seat].board[15*a.y+a.x],0)
    r=act(r,seat,a)
    if(!r.out.scores)assert.equal(run(game,{op:'act',seats,seat:r.state.turn,state:r.state,action:a}).error.code,'OCCUPIED')
  }
  assert.ok(r.out.scores)
  assert.deepEqual(run(game,{op:'project',state:r.state,seats}).views,r.views)
  assert.deepEqual(r.out.scores,seats.map(s=>Number(s===r.state.winner)))
})
