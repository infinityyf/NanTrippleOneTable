import { formats, teams, teamTotals, teamName, permits, ROUNDS, roundNames, digTime, tidal, warning, waterY } from './arena.js'
import { HEIGHT } from './mine.js'

export function modePicker($,send){
  $('format-back').onclick=()=>$('formats').close()
  $('ai-room').onclick=()=>{
    $('formats').close()
    $('back').click()
  }
  return (s,enabled)=>{
    const n=s.crew.length
    const bots=s.crew.filter(p=>p.bot).length
    $('mode').disabled=!enabled
    $('mode').textContent=s.mode==='coop'?'玩法 · AI':formats[s.mode][0]
    if(!enabled)$('formats').close()
    $('mode').onclick=()=>{
      if(!enabled)return
      $('format-count').textContent='本桌 '+(n-bots)+' 位真人 · '+bots+' 位 AI'
      $('ai-help').hidden=n===6
      const choices=Object.entries(formats).map(([key,[title,count,desc]])=>{
        const b=document.createElement('button'),label=document.createElement('strong')
        const size=document.createElement('span'),copy=document.createElement('small')
        b.dataset.mode=key
        b.disabled=!permits(key,n)
        b.setAttribute('aria-pressed',s.mode===key)
        const missing=({ffa:2,duo:4,trio:6}[key]||1)-n
        size.textContent=missing>0?'差 '+missing+' 人':count
        label.append(title,size)
        copy.textContent=desc
        b.append(label,copy)
        b.onclick=()=>{
          $('formats').close()
          if(s.mode!==key)send('mode',{mode:key})
        }
        return b
      })
      $('choices').replaceChildren(...choices)
      $('formats').showModal()
    }
  }
}

function teamLine(s){
  const [red,blue]=teamTotals(s.crew)
  return '红队 '+red+'　蓝队 '+blue
}
export function matchUI($,s,mine,names,role,owner,done){
  const grouped=teams(s),mode=formats[s.mode][0],r=s.round||1
  const [red,blue]=teamTotals(s.crew)
  const best=Math.max(...s.crew.map(p=>p.earned))
  const index=s.crew.indexOf(mine)
  const badge=grouped&&mine?'我在'+teamName(index)+'队':''
  const round='第 '+r+'/'+ROUNDS+' 轮'
  $('money').textContent=grouped?'红队 '+red:mine?'我 '+mine.earned+' 分':'自由混战'
  $('mark').textContent=grouped?'蓝队 '+blue:'领先 '+best+' 分'
  $('level').textContent=round+'\n'+roundNames[r]
  $('rank-hint').textContent=(grouped?teamLine(s)+'。按两队累计采得定胜负。':'按个人六轮累计采得定胜负。')+'每 $1 计 1 分，购物不扣分。'
  if(s.status==='map'){
    $('mission').textContent=[role||badge,'六轮积分赛','首轮第 '+s.stage+' 关'].filter(Boolean).join(' · ')
    $('start').textContent=owner?'开始对战':'等待开局'
  }else if(s.status==='dig'){
    const time=digTime(s),warn=tidal(s)&&warning(time)
    const submerged=tidal(s)&&waterY(r,time)<HEIGHT
    $('status').classList.toggle('hot',warn||submerged)
    const tip=warn?'即将涨水 · 先抓深矿':submerged?'水下暂不可抓':tidal(s)?'留意水位':r===2||r===5?'当心连环炸药桶':'每 $1 计 1 分'
    $('status').textContent=[role||badge||mode,mine?'本轮 +'+mine.stageEarned:'',tip].filter(Boolean).join(' · ')
  }else if(s.status==='shop'){
    $('shop-title').textContent=round+'结算'
    $('shop-standing').textContent=grouped?teamLine(s):'领先 '+best+' 分'
    $('purse').textContent=mine?[badge,'本轮 +'+mine.stageEarned,'累计 '+mine.earned,'余额 $'+mine.cash,'雷管 ×'+mine.bombs].filter(Boolean).join(' · '):'旁观中'
    $('nextGoal').textContent='下轮 · '+roundNames[r+1]+'　换位继续，购物不扣分'
  }
  if(done){
    const winners=s.crew.filter(p=>p.earned===best)
    $('verdict').textContent=grouped?(red===blue?'两队平局':(red>blue?'红队':'蓝队')+'获胜'):
      winners.length>1?'并列冠军':names[s.crew.indexOf(winners[0])]+' 获胜'
    $('report').textContent=mode+' · 六轮总分　'+(grouped?teamLine(s):'最高 '+best+' 分')
  }
}
