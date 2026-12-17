import test from 'node:test'
import assert from 'node:assert/strict'
import {walkVector,pointers} from './touch.js'
import {slope} from './feedback.js'
import {interaction} from './hud.js'
import {region} from './world.js'

function rig(){
  const shots=[],angles=[],points=[],moves=[]
  const input=pointers({
    turn:a=>angles.push(a),point:(x,y)=>points.push([x,y]),
    trigger:pressed=>shots.push(pressed),move:()=>moves.push(input.movement),
  })
  return {input,shots,angles,points,moves}
}

test('摇杆中心静止，八方向仅发送整数，跑步阈值附近不会反复切换',()=>{
  assert.deepEqual(walkVector(.1,-.1),{x:0,z:0,run:false})
  for(const x of [-1,0,1])for(const z of [-1,0,1]){
    if(x||z)assert.deepEqual(walkVector(x*.4,z*.4),{x,z,run:false})
  }
  const fast=walkVector(1.8,.1)
  assert.deepEqual(fast,{x:1,z:0,run:true})
  assert.equal(walkVector(.7,0,fast).run,true)
  assert.equal(walkVector(.7,0).run,false)
  assert.equal(walkVector(.5,0,fast).run,false)
})

test('移动、斜向瞄准和第三指各自独立，放开移动继续射击',()=>{
  const {input,shots,angles,moves}=rig()
  assert.ok(input.start(2,'walk',-.6,0))
  assert.ok(input.start(3,'shoot',0,0))
  input.update(3,1,-slope)
  assert.equal(angles.at(-1),Math.PI*.75)
  assert.equal(input.start(4,'scene',100,100),false)
  assert.equal(input.start(4,'walk',0,1),false)
  input.update(4,10,10);input.end(4)
  input.update(2,.9,.9);input.end(2)
  assert.deepEqual(moves,[{x:-1,z:0,run:false},{x:1,z:1,run:true},null])
  assert.equal(angles.at(-1),Math.PI*.75)
  assert.deepEqual(shots,[true])
  input.end(3);input.end(3,true)
  assert.deepEqual(shots,[true,false])
})

test('按住场景射击时左手不抢准星，取消射击不清除移动',()=>{
  const {input,points,shots,angles}=rig()
  input.start(10,'scene',110,160)
  input.start(11,'walk',0,-1)
  input.update(10,200,219)
  input.end(10,true)
  assert.deepEqual(points,[[110,160],[200,219]])
  assert.deepEqual(angles,[])
  assert.deepEqual(shots,[true,false])
  assert.deepEqual(input.movement,{x:0,z:-1,run:true})
  input.end(11,true)
  assert.equal(input.movement,null)
})

test('轻点只打一发，按住连发，取消、失控或切到后台后不补发',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {input,shots}=rig()
  input.start(1,'shoot',0,0);input.end(1)
  input.start(2,'shoot',0,0);input.end(2,true)
  input.start(3,'walk',.5,0);input.start(4,'shoot',0,0)
  input.reset();t.mock.timers.tick(500)
  assert.deepEqual(shots,[true,false])
  assert.equal(input.movement,null)
  assert.equal(input.aiming,false)
  input.start(5,'shoot',0,0);t.mock.timers.tick(120)
  input.update(5,.7,.5);input.end(5)
  assert.deepEqual(shots,[true,false,true,false])
})

test('当前场景决定交互按钮，救援优先，倒地和旁观无操作',()=>{
  const map=region(0)
  const me={mode:'live',x:map.exits[0][0],z:map.exits[0][1]}
  const d={map:0,people:[me],crates:[],online:[]}
  assert.equal(interaction(d,me).op,'exit')
  d.people.push({...me,seat:3,mode:'down'})
  assert.equal(interaction(d,me).target,3)
  me.x=map.radio[0];me.z=map.radio[1]
  assert.equal(interaction(d,me).op,'tune')
  d.online.push(0)
  assert.equal(interaction(d,me).op,'radio')
  me.x=map.start[0];me.z=map.start[1]
  d.crates.push({x:me.x,z:me.z,idx:7})
  assert.equal(interaction(d,me).op,'open')
  assert.equal(interaction(d,undefined),null)
  assert.equal(interaction(d,{...me,mode:'down'}),null)
})
