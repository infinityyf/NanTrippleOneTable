import test from 'node:test'
import assert from 'node:assert/strict'
import { audit } from './inventory.js'
import { cards,deck,bullion,points,openings } from './cards.js'
import { run } from './runtime.js'
import { z } from 'zod'
test('36 original PNG files and exact counts, IDs and orientations',()=>{
  const {total,types}=audit()
  assert.equal(types,36)
  assert.equal(total,110)
  assert.deepEqual(Object.keys(cards).map(id=>cards[id].count),
    [1,1,1,1,7,4,5,5,5,4,3,5,4,1,1,1,1,1,1,1,1,1,2,3,2,3,2,3,1,1,1,6,3,16,8,4])
  assert.deepEqual(Array.from({length:16},(_,i)=>openings(i+7)),[15,13,11,5,10,12,6,15,11,7,5,10,9,3,1,8])
  assert.deepEqual([deck.length,bullion.length,points(bullion)],[67,28,44])
})
test('server adapter projects only the requested seat, spectator first, across a JSON restore',()=>{
  // Protocol probe only. This fixture is never loaded by the browser or built as a game.
  const input = {op:'project',seats:[1,4,10],state:{tokens:{1:'alpha',4:'beta',10:'gamma'}}}
  const probe = {
    view:z.strictObject({own:z.string().nullable()}),
    project:(state,seat)=>({own:seat===null ? null : state.tokens[seat]}),
  }
  const first = run(probe,input)
  assert.deepEqual(first.views,[{own:null},{own:'alpha'},{own:'beta'},{own:'gamma'}])
  const restored = run(probe,{...input,state:JSON.parse(JSON.stringify(first.state))})
  assert.deepEqual(restored.views,first.views)
})
test('adapter rejects unrecognized input before dispatch and only supplies personal view to bot',()=>{
  const driver = {
    action:z.never(), view:z.strictObject({own:z.string()}),
    bot:(view,seat)=>{assert.deepEqual(view,{own:'test'});assert.equal(seat,4);return null},
  }
  const input = {seats:[1,4,10],seat:4}
  assert.equal(run(driver,{...input,op:'act',action:{},state:{}}).error.code,'INVALID')
  assert.deepEqual(run(driver,{...input,op:'bot',view:{own:'test'}}),{action:null})
})
