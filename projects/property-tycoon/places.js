import {featureText} from './atlas.js'
import {premium} from './maps.js'
import {maps,mapOf,nameOf,money,rent,roadEvent,roads,roadLabel,railRents,canOperate,utilityRate} from './table.js'

export const housing=n=>n===5?'酒店':n?'房屋 × '+n:'空地'
export function rentText(s,i){
  const {owner,mortgaged}=s.lands[i],event=roadEvent(s,i)
  if(mortgaged)return '已抵押 · 免租'
  if(event?.kind==='seal')return '路段查封 · 免租'
  if(owner&&!canOperate(s,owner))return '业主在押 · 免租'
  if(owner&&mapOf(s).board[i].kind==='utility')return '骰点 × '+utilityRate(s,i)*(event?.kind==='boom'?2:1)
  return money(rent(s,i))
}
export function stopText(s,i){
  const map=mapOf(s),b=map.board[i]
  switch(b.kind){
    case 'feature':return featureText(map,s,i)
    case 'start':return '向前经过或抵达时领取 '+money(map.salary)+'。'
    case 'tax':return '到达时向银行付款 '+money(b.amount)+'。'
    case 'parking':return '免费停留，不收款也不发放奖金。'
    case 'jail':return '正常落在这里只算探监。在押不能收租、交易或建设，仍可抵押。可付费、用卡或掷双骰出狱。'
    case 'arrest':return '警车送往监狱，不领薪资，结束本回合。'
    default:return '抵达后翻开一张'+b.name+'，按卡面结算。'
  }
}
const mapNames=new Map(Object.values(maps).map(m=>[m.name,m]))
const dictionaries=new WeakMap()
export function placeMatches(map,text){
  if(!dictionaries.has(map)){
    const names=[...new Set([...map.board.map(b=>b.name),...mapNames.keys()])]
    // Prefer 前往监狱 over 监狱 and 田埂里 over 田埂.
    const pattern=names.sort((a,b)=>b.length-a.length).map(n=>n.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')).join('|')
    dictionaries.set(map,new RegExp(pattern,'g'))
  }
  return text.matchAll(dictionaries.get(map))
}
export function placeInfo(v,name,at){
  const theme=mapNames.get(name)
  if(theme)return {color:theme.color,symbol:'lot',subtitle:theme.tag+' · '+theme.board.length+' 格',text:theme.intro,
    rows:[['起步资金',money(theme.initial)],['每圈薪资',money(theme.salary)]]}
  const s=v.data,map=mapOf(s),{board,roadOf,districts}=map
  const ids=board[at]?.name===name?[at]:board.flatMap((b,i)=>b.name===name?[i]:[])
  if(!ids.length)return
  const i=ids[0],b=board[i]
  if(!b.price){
    const notes=[...new Set(ids.map(j=>stopText(s,j)))]
    return {color:map.color,b,subtitle:'第 '+ids.map(j=>j+1).join('、')+' 格',rows:[],
      text:notes.length===1?notes[0]:ids.map(j=>'第 '+(j+1)+' 格 · '+stopText(s,j)).join('\n')}
  }
  const l=s.lands[i],event=roadEvent(s,i),[district,color]=districts[b.g]
  const rows=[['地价',money(b.price)],['业主',l.owner?nameOf(v,l.owner):'银行待售']]
  if(b.build)rows.push(['建筑',housing(l.level)+' · 每层 '+money(b.build)])
  const base=b.build?money(b.rents[0]):b.kind==='rail'?railRents.map(money).join(' / '):'骰点 × 4 或 10'
  rows.push(['基础租金',base])
  const boost=b.build?premium(s,roadOf[i]):1
  if(boost!==1)rows.push(['地图倍率','× '+boost])
  if(event)rows.push(['路段',roadLabel(s,event)])
  if(l.owner)rows.push(['当前租金',rentText(s,i)])
  return {color,b,subtitle:roads[roadOf[i]]+'区 · '+district+'组 · 第 '+(i+1)+' 格',rows}
}
