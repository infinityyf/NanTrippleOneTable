import { bestMove } from './master.js'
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

const play = i => ({type: 'place', x: i % 15, y: Math.floor(i / 15)})
const open = () => run(game, {op:'setup',seats})
const offer = kind => ({type:'offer',kind})
const accept = {type:'answer',accept:true}
const reject = (r,seat,action,code) => {
  assert.equal(run(game,{op:'act',seats,state:r.state,seat,action}).error.code,code)
}

test('横、竖、两条斜线和长连都保留完整胜线，结束后禁止续下', () => {
  for (const line of [[0,1,2,3,4],[0,15,30,45,60],[0,16,32,48,64],[70,56,42,28,14],[90,91,92,93,94,95]]) {
    let r = open()
    const moves = line.length === 6 ? [90,91,93,94,95,92] : line
    for (const [n,i] of moves.entries()) {
      r = act(r,1,play(i))
      if (n + 1 < moves.length) r = act(r,2,play(210 + n * 2))
    }
    assert.deepEqual(r.state.line, line)
    assert.deepEqual(r.out.scores, [1,0])
    assert.equal(r.state.reason, 'five')
    reject(r,2,play(85),'FINISHED')
    assert.equal(decide(r.views[2],2),null)
  }
})

test('边界不绕行，最后一格无五连时双方得零分', () => {
  let r = open()
  for(const i of [12,99,13,101,14,103,15,105,16]) r = act(r,r.state.turn,play(i))
  assert.equal(r.state.winner,null)
  r = open()
  const black = [], white = []
  for (let i=0; i<225; i++) {
    const pair = (i%15 + 2*Math.floor(i/15))%4
    ;(pair<2 ? black : white).push(i)
  }
  assert.equal(black.length,113)
  while (black.length) {
    r = act(r,1,play(black.pop()))
    if (white.length) r = act(r,2,play(white.pop()))
  }
  assert.equal(r.state.reason,'full')
  assert.deepEqual(r.out.scores,[0,0])
})

test('轮次、坐标、旁观和串改权限受规则约束', () => {
  const r = open()
  reject(r,2,play(112),'OUT_OF_TURN')
  reject(r,null,play(112),'WRONG_SEAT')
  reject(r,1,{type:'place',x:15,y:0},'INVALID')
  reject(r,1,{...play(0),seat:2},'INVALID')
  reject(r,1,offer('undo'),'NO_MOVE')
  reject(r,1,accept,'NO_OFFER')
  reject(r,1,{type:'chat',text:'  '},'INVALID')
  reject(r,1,{type:'chat',text:'字'.repeat(121)},'INVALID')
})

test('等待同意时不能落子或自批，单手与双手悔棋均回到申请人', () => {
  for (const opponentMoved of [false,true]) {
    let r = act(open(),1,play(112))
    if (opponentMoved) r = act(r,2,play(97))
    r = act(r,1,offer('undo'))
    reject(r,2,play(98),'NEGOTIATING')
    reject(r,1,accept,'WRONG_SEAT')
    reject(r,2,{type:'cancel'},'WRONG_SEAT')
    assert.deepEqual(run(game,{op:'project',state:r.state,seats}).views,r.views)
    r = act(r,2,accept)
    assert.equal(r.state.turn,1)
    assert.equal(r.state.last,null)
    assert.deepEqual(r.state.moves,[])
    assert.ok(r.state.board.every(i => i===0))
    assert.deepEqual(r.state.requests,[2,3])
  }
})

test('拒绝与撤销保留局面，限制重复申请，和棋和认输记分', () => {
  let r = act(open(),1,play(112))
  for (let n=0;n<3;n++) {
    r = act(r,1,offer('draw'))
    r = n===1 ? act(r,1,{type:'cancel'}) : act(r,2,{type:'answer',accept:false})
    assert.deepEqual(r.state.moves,[112])
    assert.equal(r.state.turn,2)
  }
  reject(r,1,offer('draw'),'LIMIT')
  assert.deepEqual(act(r,1,{type:'resign'}).out.scores,[0,1])
  r = act(act(r,2,offer('draw')),1,accept)
  assert.deepEqual(r.out.scores,[0,0])
  assert.equal(r.state.reason,'agreed')
})

test('文字只保留最近 30 条，使用跳号席位，机器人不发言', () => {
  let r = run(game,{op:'setup',seats:[2,8]})
  for(let i=0;i<32;i++) r = act(r,8,{type:'chat',text:' 第 '+i+' 条 '})
  assert.equal(r.state.chat.length,30)
  assert.deepEqual(r.views[0].chat[0],{seat:8,text:'第 2 条',id:3})
  assert.equal(r.state.turn,2)
  assert.deepEqual(r.views[0],r.views[1])
  assert.equal(r.views[1].voice,undefined)
  assert.equal(r.views[1].bots,undefined)
  r = run(game,{op:'setup',seats,bots:[2]})
  reject(r,2,{type:'chat',text:'hi'},'MUTED')
  assert.equal(decide(r.views[2],2),null)
  r = act(r,1,{type:'color',color:'black'})
  r = act(r,1,play(110))
  assert.deepEqual(decide(act(r,1,offer('undo')).views[2],2),accept)
  assert.deepEqual(decide(act(r,1,offer('draw')).views[2],2),{type:'answer',accept:false})
})

test('真人换色须同意，开局锁色，计分仍按原席位', () => {
  let r=act(open(),1,offer('switch'))
  reject(r,1,accept,'WRONG_SEAT')
  r=act(r,2,accept)
  assert.deepEqual(r.state.seats,[2,1])
  reject(r,1,play(112),'OUT_OF_TURN')
  r=act(r,2,play(112))
  reject(r,1,offer('switch'),'LOCKED')
  r=act(act(r,2,offer('undo')),1,accept)
  reject(r,1,offer('shuffle'),'LOCKED')
  assert.deepEqual(act(r,1,{type:'resign'}).out.scores,[0,1])
  for(const i of [112,97,113,98,114,99,115,100,116]) r=act(r,r.state.turn,play(i))
  assert.deepEqual(r.out.scores,[0,1])
  assert.equal(r.state.winner,2)
})

test('人机选边后才开局，真人可选白方，随机结果由服务端保存', () => {
  for(const color of ['white','black','random']) {
    let r = run(game,{op:'setup',seats,bots:[1]})
    assert.equal(decide(r.views[1],1),null)
    reject(r,1,{type:'color',color},'LOCKED')
    reject(r,1,play(112),'PICK_COLOR')
    r=act(r,2,{type:'color',color})
    if(color!=='random') assert.equal(r.state.turn,color==='white'?1:2)
    assert.equal(r.state.turn,r.state.seats[0])
    assert.deepEqual(r.views,run(game,{op:'project',state:r.state,seats}).views)
    if (r.state.turn===1) assert.deepEqual(decide(r.views[1],1),play(112))
    reject(r,2,{type:'color',color},'LOCKED')
  }
})

test('连续冲四能找到跨方向的强制胜法，主搜索受节点上限约束', () => {
  const moves = [112,113,128,96,126,127,141,140,156,171,142,170,158,110,155,157,143,173,174,190,144,145,160,176,172,130]
  let r = open()
  for(const i of moves) r = act(r,r.state.turn,play(i))
  const old = [...r.state.board]
  const stats = {}
  assert.equal(bestMove(r.state.board,1,stats),114)
  assert.equal(stats.proof,1)
  assert.deepEqual(r.state.board,old)
  // The forced sequence ends in two distinct winning intersections.
  for(const [i,reply] of [[114,100],[159,129],[204,189],[188,220]]) {
    assert.deepEqual(decide(r.views[1],1),play(i))
    r = act(r,1,play(i))
    assert.deepEqual(decide(r.views[2],2),play(reply))
    r = act(r,2,play(reply))
  }
  r = act(r,1,decide(r.views[1],1))
  const threats = r.state.board.flatMap((s,i) => {
    if (s) return []
    const copy = structuredClone(r.state)
    copy.turn = 1
    game.reduce(copy,{seat:1,action:play(i)})
    return copy.winner === 1 ? [i] : []
  })
  assert.ok(threats.length >= 2)
  const quiet = Array(225).fill(0)
  moves.slice(0,4).forEach((i,n)=>quiet[i]=1+n%2)
  const next = bestMove(quiet,1,stats)
  assert.equal(quiet[next],0)
  assert.ok(stats.nodes>0 && stats.nodes<=48000)
})

test('换色后请求配额跟随玩家，拒绝重复选边与伪造身份', () => {
  let r = act(act(open(),2,offer('draw')),1,{type:'answer',accept:false})
  r = act(act(r,2,offer('switch')),1,accept)
  assert.deepEqual(r.state.requests,[2,3])
  assert.equal(r.state.turn,2)
  reject(r,2,offer('switch'),'LOCKED')
  reject(r,1,{type:'color',color:'black'},'LOCKED')
  r = act(act(open(),1,offer('shuffle')),2,{type:'answer',accept:false})
  reject(r,1,offer('switch'),'LOCKED')
  r = act(act(r,2,offer('shuffle')),1,accept)
  assert.equal(r.state.locked,true)
  assert.equal(r.state.turn,r.state.seats[0])
})
