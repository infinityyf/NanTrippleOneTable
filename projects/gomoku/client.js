import { mount, el, nameOf } from './ui.js'

mount((root,v,act)=>{
  const {board,seats,turn,last}=v.data
  root.append(el('h3','黑棋 '+nameOf(v,seats[0])+'　·　白棋 '+nameOf(v,seats[1])))
  if(v.status==='active')root.append(el('p',turn===v.me.seat?'轮到你落子':nameOf(v,turn)+' 思考中'))
  const grid=el('div',null,'board')
  board.forEach((s,i)=>{
    const x=i%15,y=Math.floor(i/15)
    const b=el('button',null,s?'stone '+(s===seats[0]?'black':'white'):'',()=>act({type:'place',x,y}))
    b.setAttribute('aria-label',(x+1)+'列'+(y+1)+'行')
    if(last?.[0]===x&&last[1]===y)b.classList.add('last')
    b.disabled=!!s||!v.canAct||v.me.seat!==turn
    grid.append(b)
  })
  root.append(grid)
})
