// Stress the real reducer without forcing dice outcomes or modifying game state.
// Seats cooperate on completing districts to exercise building and debt paths.
import assert from 'node:assert/strict'
import driver from '../rules.js'
import {activeSeat,living,player,stock,mapOf,maps} from '../table.js'
import {plan} from './agent.mjs'
const times=Number(process.argv[2]||10)
const limit=Number(process.argv[3]??0)
const bots=process.argv[4]==='bots'
const map=process.argv[5]??'city'
if(map!=='city'&&!bots)throw Error('新地图请选择 bots 策略')
const actionsSeen=new Map()
const fullDeck=maps[map].cards.map((_,i)=>i)
function checkState(s){
  const {board,JAIL,cards}=mapOf(s)
  assert.equal(board.length,s.lands.length)
  assert.ok(s.players.every(p=>board[p.at]))
  const ids=Object.values(s.deck).flat().concat(s.players.flatMap(p=>p.passes))
  if(s.card!==null)ids.push(s.card)
  assert.deepEqual(ids.sort((a,b)=>a-b),fullDeck)
  for(const [deck,stack]of Object.entries(s.deck))assert.ok(stack.every(i=>cards[i].deck===deck))
  assert.ok(s.players.every(p=>p.passes.every(i=>cards[i].pass)&&(!p.out||!p.passes.length)))
  assert.ok(s.players.every(p=>p.jail===null||p.at===JAIL))
  assert.ok(!player(s,activeSeat(s)).out)
  assert.equal(s.phase==='card',s.card!==null)
  assert.equal(s.phase==='rent',!!s.claim)
  assert.ok(s.doubles>=0&&s.doubles<=2)
  for(const [i,l] of s.lands.entries()){
    assert.ok(l.level>=0&&l.level<=5)
    if(l.level)assert.ok(board[i].kind==='lot'&&l.owner&&!l.mortgaged)
  }
  if(s.buildAt!==null){
    assert.equal(s.buildAt,player(s,s.turn).at)
    assert.equal(s.lands[s.buildAt].owner,s.turn)
  }
  assert.ok(s.streets.every(e=>!e||e.until>=s.turns))
}
let total=0
for(let n=2;n<=6;n++){
  let longest=0,finished=0,actions=0,extended=0
  const seats=[1,3,5,7,9,11].slice(0,n)
  for(let k=0;k<times;k++){
    const s=driver.setup({seats})
    while(!s.winner&&s.serial<16000){
      if(s.serial===3200)extended++
      const a=driver.action.parse(s.phase==='mode'?{type:'start',limit,map}:
        bots?driver.bot(driver.project(s,activeSeat(s)),activeSeat(s)):plan(s))
      actionsSeen.set(a.type,(actionsSeen.get(a.type)??0)+1)
      const out=driver.reduce(s,{seat:activeSeat(s),action:a})
      checkState(s)
      assert.ok(s.players.every(p=>Number.isSafeInteger(p.cash)&&p.cash>=0))
      assert.ok(s.lands.every(l=>!l.owner||!player(s,l.owner).out))
      const inventory=stock(s)
      assert.ok(inventory.houses>=0&&inventory.hotels>=0)
      if(s.serial%40===0||s.winner)driver.view.parse(driver.project(s,null))
      if(s.winner){
        if(living(s).length!==1){
          assert.ok(s.ending||s.limit&&s.round===s.limit)
          assert.ok(!s.debt&&!s.auction&&!s.trade&&!s.inherit&&!s.collection)
        }
        assert.deepEqual(out.scores,seats.map(id=>Number(s.winners.includes(id))))
        finished++
      }
    }
    actions+=s.serial
    longest=Math.max(longest,s.turns)
  }
  total+=finished
  console.log({seats:n,finished,times,longest,actions,extended})
}
console.log(Object.fromEntries(actionsSeen))
console.log('finished',total,'of',times*5)
assert.equal(total,times*5,'Some simulations did not settle within the test budget')
