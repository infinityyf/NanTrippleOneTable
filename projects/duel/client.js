import { mount, el, nameOf } from './ui.js'

mount((root,v,act)=>{
  const {seats,history,pick,points}=v.data
  const score=el('div',null,'row')
  seats.forEach((s,i)=>score.append(el('b',nameOf(v,s)+' · '+points[i])))
  root.append(score,el('h2','第 '+Math.min(history.length+1,6)+' / 6 轮'),
    el('p','每张牌只能出一次，点数最高者得一分。并列都得分。'))
  if(v.me.seat!==null){
    const row=el('div',null,'row')
    for(let card=1;card<=6;card++){
      const used=history.some(r=>r[v.me.seat]===card)
      const b=el('button',card,'card'+(used?' used':pick===card?' chosen':''),()=>act({type:'pick',card}))
      b.disabled=used||!!pick||!v.canAct
      row.append(b)
    }
    root.append(row)
    if(pick)root.append(el('p','已选 '+pick+'，等待其他人出牌'))
  }
  history.forEach((r,i)=>root.append(el('p','第 '+(i+1)+' 轮　'+seats.map(s=>nameOf(v,s)+' '+r[s]).join('　'))))
})
