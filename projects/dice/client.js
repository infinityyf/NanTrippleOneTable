import { mount, el, nameOf } from './ui.js'

mount((root,v,act)=>{
  const {rolls,seats,totals,bots}=v.data
  const scoreboard=el('div',null,'row')
  seats.forEach((s,i)=>scoreboard.append(el('b',nameOf(v,s)+' · '+totals[i])))
  root.append(scoreboard,el('div',rolls[0]?.value??'?','die'),
    el('h2',rolls.length?nameOf(v,rolls[0].seat)+' 投出了 '+rolls[0].value:'选择骰子，开始投掷'))
  const row=el('div',null,'row')
  for(const sides of [4,6,8,10,12,20,100]){
    const b=el('button','D'+sides,'',()=>act({type:'roll',sides}))
    b.disabled=!v.canAct
    row.append(b)
  }
  root.append(row,el('p','点数由服务器生成。任一玩家可结束并汇总点数。'))
  if(bots?.length&&bots.length<seats.length)root.append(el('p','AI 跟随真人投掷次数，落后时选用本桌出现过的最大骰型。'))
  if(v.canAct)root.append(el('button','结束并计分','',()=>act({type:'finish'})))
  for(const r of rolls)root.append(el('p',nameOf(v,r.seat)+'　D'+r.sides+'　'+r.value))
})
