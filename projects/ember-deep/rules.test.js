// Standard single-entry test command runs all suites against a fresh build.
import './build.js'
import './inventory.test.js'
import './session.test.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import { run } from './runtime.js'
import d,{reveal,settle,pay} from './rules.js'
import { reach,legal,isRoad,goals,hidden,start,initialBoard,points,setupFor,deck,bullion } from './cards.js'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const seats=[1,4,8,10]
function startGame(hand=[11]){
  const s=d.setup({seats})
  s.turn=1
  s.people[1].hand=hand
  return s
}
function act(s,a,seat=s.turn){
  return run(d,{state:s,op:'act',seats:s.seats,seat,action:{index:0,...a}})
}
function line(s){
  for(let n=19;n<25;n++)s.board[n]=11
  s.goals=[3,2,4]
}
const discard={type:'discard'}
const place={type:'place',pos:19,rotation:0}
const byId=(a,b)=>a-b
test('setup for all eight player counts including holes and one spare role',()=>{
  for(let n=3;n<=10;n++){
    const seats=Array.from({length:n},(_,i)=>i+2)
    const s=d.setup({seats})
    const cfg=setupFor(n)
    const roles=[s.spare,...seats.map(p=>s.people[p].role)]
    assert.equal(roles.filter(r=>r==='bad').length,cfg.bad_pool)
    assert.ok(seats.every(p=>s.people[p].hand.length===cfg.starting_hand))
    assert.deepEqual(s.board,initialBoard())
    assert.equal(s.board[18],1)
    assert.deepEqual([8,26,44].map(i=>s.board[i]),[hidden,hidden,hidden])
    assert.deepEqual([...s.goals].sort(),[2,3,4])
    assert.deepEqual([...s.gold].sort(byId),[...bullion].sort(byId))
    assert.deepEqual([...s.deck,...seats.flatMap(p=>s.people[p].hand)].sort(byId),[...deck].sort(byId))
    assert.ok(seats.includes(s.turn))
  }
  assert.throws(()=>d.setup({seats:[1,2]}))
  assert.throws(()=>d.setup({seats:[1,1,3]}))
})
test('strict action shapes, bounds, rotation, anchor, matching walls and turn',()=>{
  const s=startGame([12])
  for(const a of [{...place,pos:-1},{...place,pos:45},{...place,pos:18},{...place,pos:26},
    {...place,pos:20},{...place,rotation:90},{...place,rotation:180},{...place,index:1},
    {...place,extra:true},{type:'map',pos:8},{type:'fall',pos:19},{type:'take'}])
    assert.ok(act(s,a).error)
  assert.equal(act(s,place,4).error.code,'OUT_OF_TURN')
  assert.equal(act(s,place).state.board[19],12)
  s.board[10]=10
  assert.ok(act(s,place).error)
  s.board[10]=11
  assert.equal(act(s,place).state.board[19],12)
  s.people[1].hand=[12]
  assert.equal(act(s,{...place,rotation:180,pos:27}).state.board[27],-12)
})
test('each dead end only conducts at the connected mouth, no jumping or row wrap',()=>{
  for(let id=14;id<=22;id++){
    const b=initialBoard()
    const dir=[id,-id].find(t=>legal(b,19,t))
    if(dir){
      b[19]=dir
      assert.equal(reach(b)[19],8)
      assert.equal(legal(b,20,11),false)
    }else{
      b[27]=id
      assert.equal(reach(b)[27],1)
      assert.equal(legal(b,36,10),false)
    }
  }
  const b=initialBoard()
  assert.equal(legal(b,17,11),false)
  assert.equal(legal(b,27,11),false)
})
test('rockfall isolates an arm and reconnecting the gap activates the old path',()=>{
  const s=startGame([33])
  line(s)
  s.board[25]=11
  for(const pos of [start,...goals,0])assert.ok(act(s,{type:'fall',pos}).error)
  const r=act(s,{type:'fall',pos:22})
  assert.deepEqual(r.state.discards,[33,11])
  assert.equal(reach(r.state.board)[25],0)
  assert.deepEqual(reveal(r.state,22),[])
  r.state.board[22]=11
  assert.deepEqual(reveal(r.state,22),[26])
  assert.equal(r.state.board[26],2)
  r.state.turn=1
  r.state.people[1].hand=[33]
  assert.ok(act(r.state,{type:'fall',pos:26}).error)
})
test('two simultaneous contacts, automatic stone turn and disconnected dead-end goal',()=>{
  const s=startGame()
  s.goals=[3,2,4]
  s.board[18]=1
  // Route up from A3, then east via A2 to I2.
  s.board[9]=13
  for(let p=10;p<17;p++)s.board[p]=11
  s.board[17]=8
  assert.deepEqual(reveal(s,17),[8,26])
  assert.equal(s.board[8],-3)
  assert.equal(s.board[26],2)
  s.board[8]=s.board[26]=hidden
  s.board[17]=14
  assert.deepEqual(reveal(s,17),[])
  s.goals=[4,3,2]
  s.board[17]=8
  assert.equal(reveal(s,17).length,2)
  assert.equal(s.board[8],4)
  assert.equal(s.board[26],3)
})
test('two damaged tools require two independent repairs, targeting self is legal',()=>{
  let s=startGame([24])
  const tool=(target,tool)=>({type:'tool',target,tool})
  assert.ok(act(s,tool(2,'lantern')).error)
  assert.ok(act(s,tool(4,'cart')).error)
  s=act(s,tool(4,'lantern')).state
  s.people[4].hand=[24,11,29]
  assert.ok(act(s,tool(4,'lantern')).error)
  assert.ok(act(s,{...place,index:1}).error)
  s.people[4].broken.push('cart')
  s=act(s,{...tool(4,'cart'),index:2}).state
  assert.deepEqual(s.people[4].broken,['lantern'])
  assert.deepEqual(s.discards,[29,28])
  s.people[8].hand=[23]
  assert.ok(act(s,tool(10,'lantern')).error)
  s=act(s,tool(4,'lantern')).state
  assert.deepEqual(s.people[4].broken,[])
  assert.deepEqual(s.discards,[29,28,23,24])
})
test('map result, face-down discard, role, gold and hands stay off other projections',()=>{
  const s=startGame([32,7])
  s.people[1].gold=[35]
  s.people[1].broken=['lantern']
  const other=structuredClone(s)
  other.goals.reverse()
  const a=act(s,{type:'map',pos:8}), b=act(other,{type:'map',pos:8})
  assert.notEqual(a.views[1].known[0].id,b.views[1].known[0].id)
  assert.equal(a.views[1].lastMap.id,s.goals[0])
  for(const i of [0,2,3,4]){
    assert.deepEqual(a.views[i],b.views[i])
    assert.deepEqual(a.views[i].known,[])
    for(const key of ['role','gold','score','credit']) assert.equal(a.views[i].players[0][key],null)
    assert.equal(a.views[i].lastMap,null)
  }
  assert.deepEqual(a.views[0].hand,[])
  assert.deepEqual(a.views[0].choices,[])
  s.board[8]=3
  assert.ok(act(s,{type:'map',pos:8}).error)
  other.people[1].hand=[28,7]
  other.board[8]=3
  assert.deepEqual(act(s,discard).views[0],act(other,discard).views[0])
})
test('gold discovered by saboteur, no refill, private counterclockwise draft and next starter',()=>{
  const s=startGame()
  line(s)
  s.people[1].role='bad'
  for(const id of seats.slice(1))s.people[id].role='good'
  const drawn=s.deck.length
  let r=act(s,{...place,pos:25})
  assert.equal(r.state.deck.length,drawn)
  assert.equal(r.state.people[1].hand.length,0)
  assert.ok(act(r.state,discard).error)
  for(const seat of [10,8,4,10]){
    assert.equal(r.state.turn,seat)
    for(let k=0;k<5;k++)assert.equal(r.views[k].choices.length,k===seats.indexOf(seat)+1?r.state.pool.length:0)
    r=act(r.state,{type:'take'})
  }
  assert.equal(r.state.round,2)
  assert.equal(r.state.turn,4)
  assert.equal(r.state.people[10].gold.length,2)
  assert.equal(r.state.gold.length,24)
  assert.equal(r.views[0].history[0].spare,s.spare)
  assert.equal(r.views[0].players[3].score,null)
  assert.equal(r.state.deck.length,43)
})
test('last card skips empty seats, nobody sabotaging gains nothing, tie and final scores',()=>{
  const s=startGame([11])
  s.round=3
  s.deck=[]
  for(const p of Object.values(s.people)){p.role='good';p.hand=[]}
  s.people[1].hand=[11]
  s.people[8].hand=[7]
  const r=act(s,discard)
  assert.equal(r.state.turn,8)
  const t=act(r.state,discard)
  assert.deepEqual(t.out.scores,[0,0,0,0])
  assert.equal(t.state.history.at(-1).won,null)
  assert.equal(t.state.turn,null)
  assert.equal(d.bot(t.views[1],1),null)
  assert.ok(act(t.state,discard,1).error)
})
test('saboteur awards for real seats only, exact sums and virtual fallback',()=>{
  for(let n=1;n<=4;n++){
    const s=d.setup({seats:[1,2,3,4,5,6,7,8,9,10]})
    s.round=3
    for(const id of s.seats)s.people[id].role=id<=n?'bad':'good'
    const r=settle(s,3,false)
    assert.deepEqual(r.scores,s.seats.map(id=>id<=n?[0,4,3,3,2][n]:0))
    assert.equal(points(s.gold)+r.scores.reduce((a,b)=>a+b,0),44)
  }
  const s=startGame()
  s.gold=[36,35,35]
  pay(s,1,4)
  assert.deepEqual(s.people[1].gold,[35,35])
  pay(s,4,2)
  assert.equal(s.people[4].credit,2)
  assert.deepEqual(s.gold,[36])
})
test('3–10 players each complete three rounds with real bot projections and conservation checks',()=>{
  for(let n=3;n<=10;n++){
    const seats=Array.from({length:n},(_,i)=>i+2)
    let step=run(d,{op:'setup',seats})
    let moves=0
    while(!step.out.scores) {
      assert.ok(++moves<=228)
      const s=step.state,seat=s.turn
      const handCards=Object.values(s.people).flatMap(p=>p.hand)
      const broken=Object.values(s.people).flatMap(p=>p.broken.map(t=>({lantern:24,pickaxe:26,cart:28})[t]))
      const circulating=[...s.deck,...handCards,...s.board.filter(isRoad).map(Math.abs),...s.discards,...broken]
      assert.deepEqual(circulating.sort(byId),[...deck].sort(byId))
      const mine=Object.values(s.people).flatMap(p=>p.gold)
      assert.deepEqual([...s.pool,...s.gold,...mine].sort(byId),[...bullion].sort(byId))
      assert.equal(step.views[0].hand.length,0)
      const self=step.views[seats.indexOf(seat)+1]
      const {action}=run(d,{op:'bot',seat,seats,view:self})
      assert.equal(d.bot(self,seats.find(x=>x!==seat)),null)
      if(moves%15===0) {
        const snapshot=JSON.parse(JSON.stringify(s))
        assert.deepEqual(run(d,{op:'project',state:snapshot,seats}).views,step.views)
      }
      step=run(d,{op:'act',seats,state:s,seat,action})
      assert.equal(step.error,undefined)
      assert.ok(Buffer.byteLength(JSON.stringify(step))<2*1024*1024)
    }
    assert.equal(step.state.history.length,3)
    assert.deepEqual(step.views[0].players.map(p=>p.score),step.out.scores)
  }
})
test('bundled worker setup, bot, move, restore and validation in a fresh node process',()=>{
  const packet=JSON.parse(readFileSync('dist/release.json','utf8'))
  function invoke(input){
    const src='globalThis.nanInput='+JSON.stringify(input)+';\n'+packet.worker
    const p=spawnSync(process.execPath,['--max-old-space-size=64','--input-type=module','-'],{input:src,encoding:'utf8',timeout:3500,maxBuffer:2*1024*1024})
    assert.equal(p.status,0,p.stderr.slice(-400))
    return JSON.parse(p.stdout)
  }
  for(const n of [3,10]){
    const seats=Array.from({length:n},(_,i)=>i+1)
    const r=invoke({op:'setup',seats})
    const seat=r.state.turn
    assert.equal(r.views.length,n+1)
    const {action}=invoke({op:'bot',seat,seats,view:r.views[seat]})
    const input={op:'act',seat,action,seats,state:r.state}
    const moved=invoke(input)
    assert.deepEqual(moved.views,invoke({op:'project',seats,state:moved.state}).views)
    assert.equal(invoke({...input,action:{type:'arbitrary'}}).error.code,'INVALID')
  }
})
