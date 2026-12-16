import {mapOf,stock,roads,roadEvent,duration,buildingBlock,living,player,titles,money} from './table.js'

// Both the public view and the reducer recompute this list from the table.
// null = no choice. [] = no valid target, so the card can be discarded.
export function targets(s,c=mapOf(s).cards[s.card]){
  const {roadLots}=mapOf(s)
  const rival=p=>p.seat!==s.turn
  switch(c.effect){
    case 'worker':return titles(s,s.turn).filter(i=>!buildingBlock(s,i))
    case 'monster':
    case 'remove':return s.lands.flatMap((l,i)=>l.owner!==s.turn&&l.level>0&&
      (c.effect!=='remove'||l.level!==5||stock(s).houses>=4)?[i]:[])
    case 'angel':return roads.flatMap((_,r)=>roadLots[r].some(i=>!buildingBlock(s,i))?[r]:[])
    case 'boom':return roads.map((_,i)=>i)
    case 'tax':
    case 'take':
    case 'slow':return living(s).filter(rival).filter(p=>c.effect==='take'?p.passes.length:
      c.effect==='tax'?p.cash>=5:c.effect==='slow'?p.jail===null:true).map(p=>p.seat)
    default:return null
  }
}
export function targetName(s,c,i,name){
  const {board,roadLots}=mapOf(s)
  switch(c.effect){
    case 'angel':
    case 'boom':{
      const label=roads[i]+'区 · '
      if(c.effect==='angel')return label+roadLots[i].filter(j=>!buildingBlock(s,j)).length+' 块可建'
      return label+(roadEvent(s,roadLots[i][0])?.kind==='seal'?'解除查封':'租金翻倍')
    }
    case 'worker':
    case 'remove':
    case 'monster':{
      const l=s.lands[i]
      return board[i].name+' · '+name(l.owner)+' · '+(l.level===5?'酒店':l.level?l.level+' 栋':'空地')
    }
    case 'take':return name(i)+' · '+player(s,i).passes.length+' 张出狱卡'
    case 'slow':return name(i)+' · '+board[player(s,i).at].name
    default:return name(i)+' · '+money(player(s,i).cash)
  }
}
// Only invoked after validating the choice. No client-provided amounts, expiry or levels.
export function applyEvent(s,c,i,note){
  const {board,roadLots}=mapOf(s)
  const p=player(s,s.turn)
  switch(c.effect){
    case 'seal':
    case 'boom':{
      const r=c.road??i,old=s.streets[r]
      if(old&&old.kind!==c.effect){
        s.streets[r]=null
        note(s,roads[r]+'区查封与涨价抵消，恢复正常租金')
      }else{
        s.streets[r]={kind:c.effect,until:s.turns+duration}
        note(s,roads[r]+'区全路段'+(c.effect==='seal'?'停租':'双租')+'至第 '+(s.turns+duration)+' 回合结束')
      }
      return
    }
    case 'worker':
    case 'angel':{
      const lots=c.effect==='angel'?roadLots[i]:[i]
      const built=[]
      // Return houses from hotel upgrades first, then allocate houses in board order.
      for(const hotel of [true,false])for(const at of lots){
        const l=s.lands[at]
        if((l.level===4)!==hotel||buildingBlock(s,at))continue
        l.level++
        built.push(board[at].name)
      }
      note(s,built.join('、')+' 免费加盖一层')
      return
    }
    case 'remove':
    case 'monster':{
      const l=s.lands[i]
      l.level=c.effect==='remove'?l.level-1:0
      note(s,'@'+l.owner+' 的'+board[i].name+(l.level?' 拆除一层':' 变为空地'))
      return
    }
    case 'take':{
      p.passes.push(player(s,i).passes.shift())
      note(s,'@'+s.turn+' 从 @'+i+' 取得一张出狱卡')
      return
    }
    case 'slow':{
      player(s,i).slow=3
      note(s,'@'+i+' 接下来三次正常移动各走一格')
      return
    }
    case 'tax':{
      const other=player(s,i)
      const delta=Math.floor(other.cash/5)
      p.cash+=delta
      other.cash-=delta
      note(s,'@'+i+' 向 @'+s.turn+' 支付 '+money(delta))
      return
    }
    default:throw Error('Unknown card effect')
  }
}
