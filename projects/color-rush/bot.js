import {colors,effect,defaultSet} from './cards.js'

// Only the same personal projection a human seat receives may be used here.
export function decide(d,seat){
  if(d.phase==='finished')return null
  if(d.phase==='setup'||d.phase==='round'){
    if(d.players[0].seat!==seat)return null
    return d.phase==='setup'?{type:'deal',set:defaultSet}:{type:'next'}
  }
  if(d.turn!==seat&&d.loose===null)return null
  if(d.loose!==null)return {type:d.loose===seat?'signal':'catch'}
  if(d.phase==='challenge')return {type:d.players.find(p=>p.seat===d.pending.from).count>=4?'challenge':'accept'}
  if(d.phase==='exchange'){
    const other=d.players.find(p=>p.seat===d.pending.from)
    return {type:other.count<=d.hand.length?'agree':'decline'}
  }
  const available=d.hand.filter(c=>d.legal.includes(c.id))
  if(!available.length)return {type:d.phase==='drawn'?'pass':'draw'}
  const size=color=>d.hand.filter(c=>c.color===color).length
  const color=[...colors].sort((a,b)=>size(b)-size(a))[0]
  const n=d.players.length
  const next=d.players[(d.players.findIndex(p=>p.seat===seat)+d.direction+n)%n]
  const rank=c=>{
    const kind=effect(c,d.set)
    const block=['two','skip'].includes(kind)||(kind==='reverse'&&n===2)
    if(block&&next.count<=2)return 35
    // A +4 can be challenged when holding the active color.
    if(kind==='four')return size(d.color)?-5:next.count<=2?30:1
    if(c.color==='x')return 2
    return (block?10:4)+size(c.color)
  }
  const c=available.sort((a,b)=>rank(b)-rank(a))[0]
  const a={type:'play',id:c.id}
  if(c.color==='x')a.color=color
  if(effect(c,d.set)==='swap'&&d.hand.length>1){
    const other=d.players.filter(p=>p.seat!==seat).sort((a,b)=>a.count-b.count)[0]
    if(other.count<=d.hand.length-1)a.target=other.seat
  }
  if(d.hand.length===2)a.signal=true
  return a
}
