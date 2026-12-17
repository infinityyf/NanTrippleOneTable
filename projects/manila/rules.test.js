import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Tables} from './rooms.js'
const setup=()=>{
 const t=new Tables()
 const first=t.handle({op:'create',name:'甲',avatar:0})
 const {code,token,control}=first
 const call=(op,fields={})=>t.handle({op,code,...fields})
 const admin=(op,fields)=>call(op,{token,control,...fields})
 return {first,call,admin}
}
test('席位与头像零值保持不变，刷新不增加席位',()=>{
 const {first,admin}=setup()
 assert.equal(first.me.avatar,0)
 assert.deepEqual(admin('view').me,first.me)
 assert.equal(admin('view').players.length,1)
})
test('旁观者看不到控制凭证也不能添加机器人',()=>{
 const {call}=setup()
 const spectator=call('view')
 assert.equal(spectator.me.seat,null)
 assert.equal(spectator.controls,false)
 assert(!JSON.stringify(spectator).includes('token'))
 assert.throws(()=>call('bot'),{code:'AUTH'})
})
test('多端接管撤销旧控制，旧命令不会重复执行',()=>{
 const {call,admin,first}=setup()
 const {control,rev}=admin('take')
 assert.throws(()=>admin('bot',{rev,seat:5}),{code:'CONTROL_LOST'})
 const add=()=>call('bot',{token:first.token,control,rev,seat:5})
 assert.deepEqual(add().bots,[5])
 assert.throws(add,{code:'STALE_WINDOW'})
 assert.ok(admin('view').players.every(p=>p.ready))
 assert.throws(()=>call('bot',{token:first.token,control,rev:admin('view').rev,seat:1}),{code:'SEAT'})
})
test('3 至 5 人入座，空位可重用且其他人 ID 稳定',()=>{
 const {call,admin}=setup()
 const users=[1,2,3,4].map(i=>call('join',{name:'客人'+i,avatar:i}))
 assert.throws(()=>call('join',{name:'客人5',avatar:1}),{code:'FULL'})
 const rev=users.at(-1).rev
 const u=users[0]
 assert.throws(()=>call('remove',{token:u.token,control:u.control,seat:1,rev}),{code:'HOST'})
 admin('remove',{seat:3,rev})
 const joined=call('join',{name:'补位',avatar:3})
 assert.equal(joined.me.seat,3)
 assert.equal(joined.players.find(p=>p.seat===5).id,users.at(-1).me.id)
})
test('房主转交与关闭',()=>{
 const {call,admin}=setup()
 const {token,control,rev}=call('join',{name:'乙',avatar:1})
 admin('leave',{rev})
 const next=call('view',{token,control})
 assert.equal(next.owner,2)
 call('leave',{token,control,rev:next.rev})
 assert.throws(()=>call('view'),{code:'MISSING'})
})
test('房间互相隔离，不足三人不能开局',()=>{
 const {admin,call,first}=setup()
 const other=call('create',{name:'另一个房间',avatar:1})
 assert.throws(()=>call('view',{token:other.token}),{code:'AUTH'})
 assert.throws(()=>admin('start',{rev:first.rev}),{code:'COUNT'})
})

test('首拍只抽取有效座位，房主不能指定，旁观无操作权限',()=>{
 const {admin,call}=setup()
 const u=call('join',{name:'乙',avatar:2})
 const v=call('join',{name:'丙',avatar:3})
 const w=call('join',{name:'丁',avatar:4})
 admin('remove',{rev:w.rev,seat:u.me.seat})
 assert.throws(()=>admin('oldest',{rev:admin('view').rev,seat:v.me.seat}),{code:'INVALID'})
 const started=admin('start',{rev:admin('view').rev})
 assert.deepEqual(started.view.data.seats,[1,3,4])
 assert.equal(started.view.data.phase,'auction')
 assert([1,3,4].includes(started.view.data.turn))
 assert.equal(started.view.data.turn,started.view.data.first)
 assert.equal(call('view').view.data.stock,null)
 assert.equal(call('view').view.canAct,false)
 assert(!('hands' in started.view.data))
})
test('同一命令仅生效一次，跨座位查不到回执，旧对局和旧窗口失效',()=>{
 const {first,call,admin}=setup()
 const b=call('join',{name:'乙',avatar:2})
 const c=call('join',{name:'丙',avatar:1})
 const {view}=admin('start',{rev:admin('view').rev})
 const user=[first,b,c][view.data.turn-1],other=user===first?b:first
 const submit=(op,fields)=>call(op,{token:user.token,control:user.control,...fields})
 const input={match:view.matchId,window:view.window,commandId:'a'.repeat(32),action:{type:'bid',amount:2}}
 const seen=submit('act',input)
 assert.equal(seen.view.data.bid,2);assert.equal(seen.view.window,2)
 assert.deepEqual(submit('act',input).receipt,seen.receipt)
 assert.deepEqual(submit('receipt',input).receipt,seen.receipt)
 assert.throws(()=>submit('act',{...input,action:{type:'bid',amount:3}}),{code:'DUPLICATE'})
 assert.throws(()=>submit('act',{...input,commandId:'b'.repeat(32)}),{code:'STALE_WINDOW'})
 assert.throws(()=>submit('act',{...input,match:'old'}),{code:'STALE_WINDOW'})
 assert.throws(()=>call('receipt',{token:other.token,control:other.control,...input}),{code:'NO_RECEIPT'})
 assert.throws(()=>call('act',input),{code:'AUTH'})
 assert.throws(()=>call('act',{token:first.token,...input}),{code:'CONTROL_LOST'})
 assert.equal(admin('view').view.window,2)
})
