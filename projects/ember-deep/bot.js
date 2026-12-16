import { card, goals, hidden, isRoad, dead, openings, neighbors, placements, reach, toolOptions, goalContacts } from './cards.js'

const dist=(p,q)=>Math.abs(p%9-q%9)+Math.abs(Math.floor(p/9)-Math.floor(q/9))
// Only the current seat's projection is available, including its own map observations.
export function bot(v,seat) {
  if(v.turn!==seat || v.phase==='done') return null
  if(v.phase==='pick') return {type:'take',index:v.choices.indexOf(Math.max(...v.choices))}
  const self=v.players.find(p=>p.seat===seat)
  const good=self.role==='good'
  const live=reach(v.board)
  const knownGold=v.known.find(k=>k.id===2)
  const targets=knownGold?[knownGold.pos]:goals.filter(p=>v.board[p]===hidden&&!v.known.some(k=>k.pos===p))
  const distance=p=>Math.min(...targets.map(t=>dist(p,t)))
  const suspicion=p=>v.logs.filter(l=>l.seat===p.seat).reduce((a,l)=>a+(
    l.kind==='place'?(dead(v.board[l.pos])?4:-1):l.kind==='break'?1:0),0)
  let best=-Infinity,choice=null
  function weigh(score,move) {
    score+=Math.random()*1.4
    if(score>best){best=score;choice=move}
  }
  for(const [index,id] of v.hand.entries()){
    const meta=card(id).meta
    weigh(isRoad(id) && dead(id)===good?0:-5,{type:'discard',index})
    if(isRoad(id) && !self.broken.length) {
      for(const tile of openings(id)===openings(-id)?[id]:[id,-id]){
        for(const pos of placements(v.board,tile,live)){
          const b=[...v.board]
          b[pos]=tile
          const activated=reach(b)
          const hits=targets.filter(t=>goalContacts(b,activated,t,pos).length)
          if(!good && hits.length) continue
          const exits=neighbors[pos].filter(([n,edge])=>!b[n] && (activated[pos]&edge))
          const progress=exits.some(([n])=>distance(n)<distance(pos))
          const proximity=10-distance(pos)
          const value=good?(dead(id)?-20:hits.length?150:
            3+proximity*2+(progress?17:exits.length?0:-12)+exits.length):
            dead(id)?10+proximity*1.9:!progress?3: -18
          weigh(value,{type:'place',index,pos,rotation:tile<0?180:0})
        }
      }
    }
    if(meta.action==='peek_goal' && !knownGold && targets.length>1)
      for(const pos of targets) weigh(good?13:6,{type:'map',index,pos})
    if(meta.action==='destroy_path'){
      v.board.forEach((x,pos)=>{
        if(!isRoad(x) || dead(x)!==good || !live[pos]) return
        const b=[...v.board]
        b[pos]=0
        const cut=live.filter(Boolean).length-reach(b).filter(Boolean).length
        weigh(good?19+(10-distance(pos)):14+cut*2,{type:'fall',index,pos})
      })
    }
    if(meta.tools) for(const p of v.players){
      for(const tool of toolOptions(id,p.broken)){
        const risk=suspicion(p), mine=seat===p.seat
        const score=meta.action==='fix_tool'?
          mine?good?65:10:good&&risk<=0?14:risk>2&&!good?12:-12:
          mine||!p.count?-20:good?risk>=3?20:-12:risk>2?-10:17-risk-p.broken.length*4
        weigh(score,{type:'tool',index,target:p.seat,tool})
      }
    }
  }
  return choice
}
