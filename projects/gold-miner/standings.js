import {digDuration,teams,teamName} from './arena.js'
// Never reorder crew in place. The host and renderer both use its original seat order.
export function standings(crew) {
  const rows=crew.map(({seat,stageEarned,earned,cash},index)=>({seat,index,stageEarned,earned,cash}))
    .sort((a,b)=>b.earned-a.earned||a.seat-b.seat)
  for(const [i,row] of rows.entries()) {
    row.rank=i>0 && rows[i-1].earned===row.earned?rows[i-1].rank:i+1
  }
  return rows
}

function element(tag,text='') {
  const node=document.createElement(tag)
  node.textContent=text
  return node
}
function minerName(row,names,self) {
  const name=element('bdi',(row.seat===self?'我 · ':'')+names[row.index])
  name.title=names[row.index]
  return name
}
function table(rows,names,self) {
  const board=element('table')
  board.className='standings'
  board.setAttribute('aria-label','按累计采得排名')
  const header=board.createTHead().insertRow()
  for(const text of ['名次','矿工','本关采得','累计采得','余额']) header.append(element('th',text))
  const body=board.createTBody()
  for(const row of rows) {
    const tr=body.insertRow()
    tr.dataset.seat=row.seat
    tr.classList.toggle('self',row.seat===self)
    tr.classList.toggle('first',row.rank===1 && row.earned>0)
    tr.insertCell().textContent=row.rank
    tr.insertCell().append(minerName(row,names,self))
    for(const amount of [row.stageEarned,row.earned,row.cash])tr.insertCell().textContent='$'+amount
  }
  return board
}

export function createStandingsUI($) {
  let previous=''
  return function update(s,names,self,done) {
    const multi=s.crew.length>1
    $('rank').hidden=!multi||done
    $('crew').hidden=!multi||done||s.status==='shop'
    if(done||!multi)$('scoreboard').close()
    if($('scoreboard').open){
      const seconds=['map','count'].includes(s.status)?digDuration(s)/1000:Math.ceil(s.left/1000)
      $('rank-summary').textContent='第 '+s.stage+' 关 · '+(s.status==='shop'?'补给剩余 ':'')+seconds+' 秒'
    }
    if(!multi) {
      if(done)$('scores').textContent=names[0]+' · 本关 $'+s.crew[0].stageEarned+' · 累计 $'+s.crew[0].earned
      previous=''
      return
    }
    const key=JSON.stringify([self,names,done,s.mode,s.round,s.crew.map(p=>[p.seat,p.look,p.earned,p.stageEarned,p.cash])])
    if(previous===key)return
    previous=key
    const rows=standings(s.crew)
    const labels=[]
    const rankedNames=teams(s)?names.map((name,i)=>teamName(i)+' · '+name):names
    for(const row of rows){
      const anchor=element('div')
      const badge=element('div')
      anchor.style.order=String(Math.round(s.crew[row.index].x))
      if(teams(s))badge.dataset.team=teamName(row.index)
      badge.dataset.seat=row.seat
      badge.dataset.color=row.index
      badge.dataset.look=s.crew[row.index].look
      badge.className='badge'+(row.seat===self?' self':'')
      badge.setAttribute('aria-label',rankedNames[row.index]+'，第 '+row.rank+' 名，累计采得 $'+row.earned)
      const name=minerName(row,rankedNames,self)
      if(s.crew[row.index].bot) {
        name.textContent='AI '+row.seat
        badge.dataset.bot='true'
      }
      badge.append(element('strong','#'+row.rank),name,element('b','$'+row.earned))
      anchor.append(badge)
      labels[row.index]=anchor
    }
    $('crew').replaceChildren(...labels)
    $(done?'scores':'live-scores').replaceChildren(table(rows,rankedNames,self))
  }
}
