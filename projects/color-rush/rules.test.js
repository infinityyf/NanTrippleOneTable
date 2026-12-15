import {bindPlayers,portraitIndex} from './identity.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import driver from './rules.js'
import {run} from './runtime.js'
import {defaultSet,count} from './cards.js'
import {decide} from './bot.js'

const extra={...defaultSet,extended:true,notes:['reverse','two','skip'].map(effect=>({label:'手写 '+effect,effect}))}
function session(seats=[1,3,6],set=defaultSet){
  let current=run(driver,{op:'setup',seats})
  function apply(seat,action,err){
    const result=run(driver,{op:'act',seats,state:current.state,seat,action})
    if(err){assert.equal(result.error?.code,err,JSON.stringify(action));return}
    assert(!result.error,JSON.stringify(result.error))
    current=result
    return result
  }
  if(set)apply(seats[0],{type:'deal',set})
  return {apply,get s(){return current.state},get views(){return current.views}}
}
const all=s=>[...s.deck,...s.pile,...Object.values(s.hands).flat()]
const draw={type:'draw'},pass={type:'pass'},catchIt={type:'catch'},signal={type:'signal'}
const play=(id,props)=>({type:'play',id,...props})
function fixture(hand,others=['b1','g5'],seats=[1,3,6],set=defaultSet){
  const t=session(seats,set)
  let i=0
  const face=text=>({color:text[0],kind:text.slice(1),id:i++})
  t.s.hands[1]=hand.map(face)
  for(const p of seats.slice(1))t.s.hands[p]=others.map(face)
  t.s.pile=[face('r5')]
  t.s.color='r'
  t.s.deck=Array.from({length:16},()=>face('b7'))
  return t
}
test('首席、空席、非法指令、重发与桌规边界',()=>{
  const t=session([2,7],null)
  t.apply(7,{type:'deal',set:defaultSet},'DEALER')
  t.apply(2,{type:'deal',set:{...defaultSet,numbers:0,actions:0,zero:0}},'SHORT')
  t.apply(2,{type:'deal',set:{...defaultSet,numbers:0,actions:5,zero:0}},'OPEN')
  t.apply(2,{type:'deal',set:{...extra,extended:false}},'MODE')
  t.apply(2,{type:'deal',set:{...extra,notes:[{label:'a',effect:'other'}]}},'INVALID')
  t.apply(2,{type:'deal',set:defaultSet})
  t.apply(3,draw,'INACTIVE')
  t.apply(null,draw,'INACTIVE')
  t.apply(7,draw,'NOT_TURN')
  t.apply(2,{type:'deal',set:defaultSet},'PHASE')
  t.apply(2,{type:'draw',amount:2},'INVALID')
  for(const type of ['record','turn','reverse','show','flip','color','exchange'])t.apply(2,{type},'INVALID')
  t.apply(2,pass,'PHASE')
  assert.equal(t.s.step,1)
})
test('两种牌组、空席投影、重连及旁观保密',()=>{
  for(const set of [defaultSet,extra]){
    const t=session([2,4,10],set)
    assert.equal(all(t.s).length,set===extra?100:96)
    assert.equal(t.views[0].stock,count(set)-22)
    assert.equal(t.views[0].top.kind.length,1)
    assert.equal(t.views[0].hand.length,0)
    assert.equal(t.views[0].legal.length,0)
    assert.deepEqual(t.views[2].hand,t.s.hands[4])
    assert.equal(all(t.s).filter(c=>c.slot).length,set.notes.length)
    for(const v of t.views)for(const key of ['deck','pile','hands','drawn','hadColor'])assert(!(key in v))
    assert.deepEqual(run(driver,{op:'project',seats:t.s.seats,state:JSON.parse(JSON.stringify(t.s))}).views,t.views)
  }
})
test('只接同色、同数、同符号或黑牌，数字牌一次换人并拦截连点',()=>{
  const t=fixture(['b8','y5','r2','xfour'])
  t.apply(1,play(0),'BAD_CARD')
  t.apply(1,play(20),'BAD_CARD')
  t.apply(1,play(2,{color:'b'}),'COLOR')
  t.apply(1,play(3),'COLOR')
  t.apply(1,play(1,{target:3}),'TARGET')
  t.apply(1,play(1,{signal:true}),'SIGNAL')
  t.apply(1,play(1))
  assert.equal(t.s.turn,3)
  assert.equal(t.s.color,'y')
  t.apply(1,play(2),'NOT_TURN')
  t.apply(1,draw,'NOT_TURN')
  const s=fixture(['gtwo','y6'])
  s.s.pile[0].kind='two'
  s.apply(1,play(0))
  assert.equal(s.s.color,'g')
})
test('自愿摸牌后仅可出新牌，或保留结束，不能多摸',()=>{
  for(const keep of [false,true]){
    const t=fixture(['r8','b7'])
    t.s.deck.at(-1).color='r'
    const id=t.s.deck.at(-1).id
    t.apply(1,draw)
    assert.equal(t.s.phase,'drawn')
    assert.deepEqual(t.views[1].legal,[id])
    assert.deepEqual(t.views[0].legal,[])
    assert.equal(t.views[0].events.at(-1).card,undefined)
    t.apply(1,play(0),'BAD_CARD')
    t.apply(1,draw,'PHASE')
    t.apply(1,keep?pass:play(id))
    assert.equal(t.s.turn,3)
    assert.equal(t.s.hands[1].length,keep?3:2)
  }
})
test('摸到不能接的牌自动换人，复洗只留当前明牌',()=>{
  const t=fixture(['b1','g4'])
  t.s.deck=[]
  t.s.pile.unshift({id:200,color:'b',kind:'9'})
  t.apply(1,draw)
  assert.equal(t.s.turn,3)
  assert.equal(t.s.pile.length,1)
  assert.equal(t.s.hands[1].at(-1).id,200)
  assert.equal(t.s.color,'r')
  t.apply(3,draw,'EMPTY')
})
test('跳过、反转、罚摸与双人轮转',()=>{
  for(const [kind,amount] of [['skip',0],['reverse',0],['two',2]])for(const seats of [[1,3],[1,3,6]]){
    const t=fixture(['r'+kind,'b3','r9'],undefined,seats)
    t.apply(1,play(0))
    assert.equal(t.s.direction,kind==='reverse'?-1:1)
    assert.equal(t.s.turn,seats.length===2?1:6)
    assert.equal(t.s.hands[3].length,2+amount)
    t.apply(3,draw,'NOT_TURN')
  }
})
test('变色强制指定颜色，下一家按新颜色判断',()=>{
  const t=fixture(['xwild','b7'])
  t.apply(1,play(0,{color:'g'}))
  assert.equal(t.s.color,'g')
  assert.deepEqual(t.views[2].legal,[t.s.hands[3][1].id])
})
test('报单、补报与抓漏报只生效一次，过期或无效动作不得篡改窗口',()=>{
  for(const choice of ['before','after','caught','expired']){
    const t=fixture(['r1','g4'])
    t.apply(1,play(0,{signal:choice==='before'}))
    if(choice==='before')t.apply(3,catchIt,'SIGNAL')
    else{
      t.apply(1,catchIt,'SIGNAL')
      t.apply(6,signal,'SIGNAL')
      t.apply(3,pass,'PHASE')
      assert.equal(t.s.loose,1)
      if(choice==='caught')t.apply(6,catchIt)
      if(choice==='after')t.apply(1,signal)
      if(choice==='expired')t.apply(3,draw)
    }
    assert.equal(t.s.hands[1].length,choice==='caught'?3:1)
    t.apply(6,catchIt,'SIGNAL')
    t.apply(1,signal,'SIGNAL')
  }
})
test('质疑仅限实际下家，核验出牌前颜色，任何视角都不泄漏底牌',()=>{
  for(const has of [true,false])for(const type of ['challenge','accept']){
    const t=fixture(['xfour',has?'r7':'b5','g9'])
    t.apply(1,play(0,{color:'g'}))
    assert.equal(t.s.phase,'challenge')
    for(const v of t.views){
      assert.deepEqual(v.pending,{from:1,prior:'r'})
      assert.deepEqual(v.legal,[])
    }
    t.apply(6,{type},'NOT_TURN')
    t.apply(3,draw,'PENDING')
    t.apply(3,play(t.s.hands[3][0].id),'PENDING')
    t.apply(3,{type})
    const success=has&&type==='challenge'
    assert.equal(t.s.hands[1].length,success?6:2)
    assert.equal(t.s.hands[3].length,success?2:type==='challenge'?8:6)
    assert.equal(t.s.turn,success?3:6)
    assert.equal(t.s.color,'g')
    assert.equal(t.s.pending,null)
  }
})
test('抓漏报导致的补牌不会改变之前的质疑结论',()=>{
  const t=fixture(['xfour','g6'])
  t.s.deck.at(-1).color='r'
  t.apply(1,play(0,{color:'b'}))
  t.apply(6,catchIt)
  t.apply(3,{type:'challenge'})
  assert.equal(t.s.hands[3].length,8)
})
test('换手由指定玩家确认，拒绝或只选色不改变手牌归属',()=>{
  for(const type of ['agree','decline','color']){
    const t=fixture(['xswap','r3','y5','b1'],undefined,undefined,extra)
    t.apply(1,play(0,{color:'b',target:1}),'TARGET')
    t.apply(1,play(0,{color:'b',target:2}),'TARGET')
    t.apply(1,play(0,{color:'b',...type==='color'?{}:{target:6}}))
    if(type!=='color'){
      assert.equal(t.s.turn,6)
      t.apply(3,{type},'NOT_TURN')
      t.apply(6,draw,'PENDING')
      t.apply(6,{type})
    }
    assert.equal(t.s.turn,3)
    assert.equal(t.s.hands[1].length,type==='agree'?2:3)
    assert.equal(t.s.hands[6].length,type==='agree'?3:2)
  }
})
test('扩展手写牌按绑定的效果执行且可以变色',()=>{
  for(const [i,note] of extra.notes.entries()){
    const t=fixture(['xnote','b6','y3'],undefined,undefined,extra)
    t.s.hands[1][0].slot=i+1
    t.apply(1,play(0,{color:'g'}))
    assert.equal(t.s.hands[3].length,note.effect==='two'?4:2)
    assert.equal(t.s.direction,note.effect==='reverse'?-1:1)
    assert.equal(t.s.turn,6)
    assert.equal(t.s.color,'g')
  }
})
test('最后一张罚牌先完整执行，随后自动计分并封局',()=>{
  for(const [last,amount] of [['rtwo',2],['xfour',6],['xswap',0],['r7',0]]){
    const t=fixture([last],undefined,undefined,extra)
    let result=t.apply(1,play(0,last[0]==='x'?{color:'y'}:{}))
    if(last==='xfour'){
      assert.deepEqual(result.out,{})
      assert.equal(t.s.result,null)
      result=t.apply(3,{type:'challenge'})
    }
    assert.deepEqual(result.out.scores,[4+amount,0,0])
    assert.equal(t.s.phase,'finished')
    t.apply(1,draw,'INACTIVE')
    assert.equal(run(driver,{op:'project',state:t.s,seats:t.s.seats}).views[0].result.winner,1)
  }
})
test('累计赛跨局保留总分、轮换先手、到达目标即结束',()=>{
  const t=fixture(['r2'],undefined,undefined,{...defaultSet,target:8})
  assert.deepEqual(t.apply(1,play(0)).out,{})
  assert.equal(t.s.phase,'round')
  t.apply(3,{type:'next'},'DEALER')
  t.apply(1,{type:'next'})
  assert.equal(t.s.round,2)
  assert.equal(t.s.turn,3)
  assert.deepEqual(t.s.scores,[4,0,0])
  assert.equal(t.s.hands[1].length,7)
  assert.equal(t.s.result,null)
  t.s.turn=1
  t.s.hands[1]=[{color:t.s.color,kind:'1',id:111}]
  assert.deepEqual(t.apply(1,play(111)).out.scores,[18,0,0])
})
test('无可抽牌且所有人无解时和局，不重复空转',()=>{
  const t=fixture(['b3','g2'],['y8','b9'])
  t.s.deck=[t.s.deck[0]]
  const r=t.apply(1,draw)
  assert.deepEqual(r.out.scores,[0,0,0])
  assert.equal(t.s.result.winner,null)
})
test('两种模式的 2–10 人完整对局只依赖各席可见信息，全程牌数守恒',()=>{
  for(const set of [defaultSet,extra])for(let n=2;n<=10;n++){
    const seats=Array.from({length:n},(_,i)=>i+1),t=session(seats,set)
    for(let i=0;i<2000&&!t.s.result;i++){
      const seat=t.views[0].turn
      const a=decide(t.views[seat],seat)
      t.apply(seat,a)
      const cards=all(t.s)
      assert.equal(cards.length,count(set))
      assert.equal(new Set(cards.map(c=>c.id)).size,cards.length)
      assert(t.views.every(v=>v.events.length<=30))
    }
    assert.equal(t.s.phase,'finished')
  }
})
test('SDK 身份绑定支持空席、长字符串代号、同名同头像、玩家资料变更和旁观',()=>{
  const game={id:'color-rush',version:'2.0.0'}
  const a={name:'同名',avatar:0,id:'000075',seat:2}
  const b={...a,id:'98765432198003522144',seat:9}
  const data={players:[{seat:2},{seat:9}]}
  const input={gameId:game.id,version:game.version,game,data,me:{...a,avatar:7},players:[b,a],canAct:true,status:'active'}
  const v=bindPlayers(input,game)
  assert.equal(v.players[0].id,'000075')
  assert.equal(v.players[0].avatar,7)
  assert.equal(v.players[1].id,b.id)
  assert.equal(v.players[1].avatar,0)
  assert.equal(v.canAct,true)
  assert.equal(bindPlayers({...input,me:{id:'watch',seat:null}},game).canAct,false)
  for(const status of ['finished','aborted'])assert.equal(bindPlayers({...input,status},game).canAct,false)
  for(const patch of [{me:{...a,seat:9}},{gameId:'other'},{version:'1.0.1'},{players:[a,a]},{players:[b]}]){
    assert.equal(bindPlayers({...input,...patch},game),null)
  }
  for(let i=0;i<8;i++)assert.equal(portraitIndex(i),i)
  for(const invalid of [null,undefined,8,11,12,23,-1,'1',1.5])assert.equal(portraitIndex(invalid),null)
})

test('机器人首席发牌、非行动席等待、阻止下家收尾并报单',()=>{
  const seats=[2,7],r=run(driver,{op:'setup',seats,bots:[2]})
  const decideFor=(seat,view)=>run(driver,{op:'bot',seats,seat,view}).action
  assert.equal(decideFor(7,r.views[2]),null)
  assert.equal(decideFor(2,r.views[1]).type,'deal')
  const t=fixture(['r2','rskip'],['b2'],[1,3])
  const view=driver.project(t.s,1)
  const a=run(driver,{op:'bot',seats:t.s.seats,view,seat:1}).action
  assert.deepEqual(a,{type:'play',id:1,signal:true})
  t.apply(1,a)
  assert.equal(t.s.turn,1)
  assert.equal(t.s.loose,null)
})
