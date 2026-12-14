import {total,invoice,position,identity,qualify,pickProblem,reserveGift,titles,shops,returnCount,comparePlayers} from './model.js'
import {my,nameOf,amount,describe,ico,art,safe,avatar,card,deck,gem,off,local} from './board.js'
const line=(name,value)=>`<p><span>${name}</span><b>${value}</b></p>`
const row=(key,label,disabled=false,main=false)=>`<button data-op="${key}" ${off(disabled)} class="${main?'main':''}">${label}</button>`
const group=html=>'<div class="actions">'+html+'</div>'
const wrap=html=>'<div class="bill">'+html+'</div>'
function info(v,u){
  const p=v.data.players.find(a=>a.seat===u.seat)
  return `<div class="bio">${avatar(u)}<div><h3>${safe(u.name)}</h3><small>${u.seat?u.seat+' 号席':'旁观'} · 头像编号 ${u.avatar}</small></div></div>
    <p class="identifier">局内 ID　<code>${safe(u.id)}</code></p>`+(p?
    wrap(line('声望',p.score)+line('持有筹码',amount(p.wallet,'无'))+line('永久宝石',amount(p.discount,'无','+'))+line('预留',p.held+' 张'))+
    '<p><small>白字是手中筹码。金色 +N 是永久宝石，每次购牌可少付 N 枚同色筹码。</small></p><h3>收藏 · '+(p.stock.length+p.portraits.length)+'</h3><div class="assets">'+
    [...p.stock,...p.portraits].map(c=>`<span>${art(c.art,'',c.id)}${c.name} +${c.points}</span>`).join('')+'</div>':'')
}
function history(v){
  const verbs={collect:'拿取筹码',reserve:'预留',draw:'暗抽',purchase:'购入',claim:'人物来访'}
  return v.data.events.map(a=>`<div class="event"><small>第 ${a.round} 轮</small> <strong>${nameOf(v,a.seat)}</strong> ${verbs[a.type]}
    ${a.type==='draw'?shops[+a.source.at(-1)]+'牌堆':a.name}${a.points?' · +'+a.points+' 声望':''}
    <div>${a.delta.map((n,i)=>n?(n>0?'+':'−')+amount(a.delta.map((m,j)=>i===j?m:0)):'').join(' ')}</div></div>`).join('')||'<p>暂无行动记录。</p>'
}
function instructions(){
  return `<div class="notes">
  <h3>先达到 15 分，打完当前轮</h3>
  <p>每回合拿筹码、预留一张牌或购买一张牌。三层市集同时开放，每层四张明牌。购入或预留后从同层补牌，牌堆耗尽才会留空。</p>
  <p><b>取筹</b>　取三种颜色各一枚。若不足三色，每种可用颜色各取一枚。也可从至少有四枚的同色堆取两枚。点选或拖动，点击已选项可撤销。</p>
  <p><b>预留和黄金</b>　预留一张明牌，或从任一牌堆暗抽并预留。有黄金时自动拿一枚。每人最多预留三张，预留后只能自己购买。</p>
  <p><b>持有上限</b>　含黄金在内最多十枚。超额时选择退回多出的数量，可退刚拿的筹码。确认前不改变牌桌。</p>
  <p><b>购买</b>　每买一张牌，永久宝石 +1。即使是 0 分牌，减免也一直有效。玩家栏白字是手中筹码，金色 +N 表示每次购牌少付 N 枚同色筹码。黄金可代替任意颜色。</p>
  <p><b>贵族</b>　开局展示人数加一位。行动后满足条件的贵族会自动来访，获得 3 声望，不消耗永久宝石。每回合最多一位，同时满足时必须选一位。</p>
  <p><b>计分</b>　有人达到 15 分后，所有玩家打完相同回合数。声望最高者获胜，同分时已购发展牌少者优先，仍相同则并列。</p></div>`+group(row('close','知道了',false,true))
}
export function panel(s,o){
  const v=s.v,d=v.data,p=my(v)
  const [key,arg]=o.panel.split(':')
  let title='',html=''
  const room=p&&p.held<d.settings.storage&&!d.choice.length
  const gift=d.choice.length?'请先选择来访人物。':room?(reserveGift(d)?'预留获得 '+gem(5)+' 1 枚黄金'+(total(p.wallet)===d.settings.capacity?'，请再选一枚退回。':'。'):'黄金已空，仍可预留。'):p?'预留区已满，请先购买一张。':'观众只能查看。'
  if(key==='card'){
    const place=position(d,d.hand,arg)
    if(!place)return ''
    const {card:c,stored}=place
    const q=p&&invoice(p,c,o.gold)
    title=stored?'预留牌':'发展牌 · '+shops[c.pack]
    html=`<div class="inspect">${card(c,p,true)}<div><h3>${c.name}</h3>
      <p>${ico('crown')} +${c.points} 声望</p><p>永久宝石 ${gem(c.color)} +1</p>
      <small>${stored?'仅你可购买':'购入后从同堆补牌'}</small></div></div>`
    if(p){
      const deficit=total(q.required)-p.wallet[5]
      html+=wrap(line('牌面费用',amount(c.price))+line('减免后',amount(q.due))+
        (q.valid?line('实际支付',amount(q.payment))+'<p class="good">可以购买</p>':
          line('缺少的宝石',amount(q.required))+'<p class="warning">'+(p.wallet[5]?'用 '+p.wallet[5]+' 枚黄金抵扣后，':'')+'还差 '+deficit+' 枚</p>'))
      if(q.valid&&p.wallet[5]&&total(q.due)){
        html+='<h4>黄金抵扣 · 已用 '+total(q.use)+' / '+p.wallet[5]+'</h4><div class="payment">'+q.due.map((n,i)=>n?
          `<span>${gem(i)} ${row('less:'+i,'−',q.use[i]<=q.required[i])} ${q.use[i]} ${row('moreGold:'+i,'+',total(q.use)>=p.wallet[5]||q.use[i]>=n)}</span>`:'').join('')+'</div>'
      }
      html+=(!stored?'<p>'+gift+'</p>':'')+group((stored?'':row('reserve:'+c.id,ico('bookmark')+'预留',!s.mine||!room))+row('pay:'+c.id,'确认购买',!s.mine||!!d.choice.length||!q.valid,true))
    }
  }else if(key==='portrait'){
    const c=d.portraits.find(x=>x.art===+arg)
    if(!c)return ''
    const ok=p&&d.choice.includes(c.art)
    title='贵族'
    html=`<div class="inspect"><div class="panel-art">${local?art(c.art):ico('crown')}</div><div><h3>${c.name}</h3><p>${ico('crown')} +${c.points} 声望</p><small>领取时不消耗永久宝石</small></div></div>`+
      wrap(line('所需永久宝石',amount(c.need))+(p?line('还缺',amount(c.need.map((n,i)=>Math.max(0,n-p.discount[i])),'已满足')):''))+
      group(row('close','关闭')+(s.mine&&ok?row('claim:'+arg,'选择此人',false,true):'<small>行动后自动检查条件</small>'))
  }else if(key==='deck'){
    title='暗抽 · '+shops[arg]
    html='<div class="center">'+deck(+arg,d.left[arg],true)+'</div><p>从牌堆顶抽一张，放入个人预留区。只有你能看见牌面。</p><p>'+gift+'</p>'+
      group(row('close','取消')+row('draw:'+arg,'抽牌并预留',!s.mine||!room||!d.left[arg],true))
  }else if(key==='choose'&&s.mine&&d.choice.length){
    title='选择一位来访人物'
    html='<p>你同时满足多位人物的要求，本回合任选一位。</p><div class="list">'+d.portraits.filter(c=>d.choice.includes(c.art)).map(c=>row('claim:'+c.art,art(c.art,'choice-face')+'<b>'+c.name+'</b><span>'+amount(c.need)+'</span><strong>+'+c.points+'</strong>')).join('')+'</div>'
  }else if(key==='give'&&p&&o.pending){
    const {take}=o.pending
    const need=returnCount(p,take)
    title='选择退回 '+need+' 枚'
    html=wrap(line('本次拿取',amount(take))+line('持有上限','10 枚'))+
      '<p>可退回刚拿到的筹码，确认后才结算本次行动。</p><div class="trade">'+
      titles.map((t,i)=>{
        const n=p.wallet[i]+take[i]
        return n?'<div><span>'+gem(i)+t+'</span><span>共 '+n+'</span><span>余 '+(n-o.give[i])+'</span><span>'+row('keep:'+i,'−',!o.give[i])+'<b>'+o.give[i]+'</b>'+row('give:'+i,'+',o.give[i]>=n||total(o.give)>=need)+'</span></div>':''
      }).join('')+'</div>'+group(row('close','取消')+row('commit','确认退回 '+total(o.give)+' / '+need,!s.mine||total(o.give)!==need,true))
  }else if(key==='trade'&&p){
    title='拿取筹码'
    const why=pickProblem(d,o.take)
    const excess=returnCount(p,o.take)
    html=`<p>三种颜色各一枚，或从至少有四枚的一堆拿两枚。黄金通过预留获得。</p>
    <div class="trade"><div><span>筹码</span><span>池中</span><span>持有</span><span>本次拿取</span></div>
    ${titles.slice(0,5).map((name,i)=>{
      const next=[...o.take];next[i]++
      return `<div><span>${gem(i)}${name}</span><span>${d.bank[i]}</span><span>${p.wallet[i]}</span>
      <span>${row('dec:'+i,'−',!o.take[i])}<b>${o.take[i]}</b>${row('inc:'+i,'+',!!pickProblem(d,next,true))}</span></div>`
    }).join('')}</div>
    <p class="${why?'warning':'good'}">${why||(excess?'超出上限，下一步选择退回的筹码':'本次拿取 '+total(o.take)+' 枚')}</p>`+
      group(row('clear','全部取消')+row('take',excess?'选择退回':'确认拿取',!!why||!s.mine,true))
  }else if(key==='profile'||key==='observer'){
    title='玩家信息'
    html=info(v,key==='observer'?v.me:identity(v,+arg))
  }else if(key==='overview'){
    title='市集总览'
    html=d.rows.map((a,k)=>'<h4>'+shops[k]+'</h4><div class="list">'+a.map(c=>c?row('card:'+c.id,gem(c.color)+'<b>'+c.name+'</b><span>'+amount(c.price)+'</span><strong>+'+c.points+'</strong>'):'').join('')+'</div>').join('')
  }else if(key==='history'){title='最近行动';html=history(v)}
  else if(key==='rules'||key==='how'){title='牌桌说明';html=instructions(s)}
  else if(key==='gold'){
    title='如何获得黄金'
    html='<p>选一张明牌点「预留」，或点击牌背「抽牌并预留」。黄金可以替代任意颜色支付，不能直接从筹码池拿取。</p>'+wrap(line('剩余黄金',d.bank[5]+' 枚'))+group(row('close','知道了',false,true))
  }else if(key==='result'&&v.status!=='active'){
    const entries=[...d.players].sort(comparePlayers)
    const won=entries.filter(x=>comparePlayers(x,entries[0])===0)
    title='本桌结算'
    const breakdown=x=>{
      const member=d.players.find(p=>p.seat===x.seat)
      if(!member)return line(nameOf(v,x.seat),x.score+' 分')
      const points=xs=>total(xs.map(c=>c.points))
      return '<div class="summary-row">'+avatar(identity(v,x.seat))+'<span><b>'+nameOf(v,x.seat)+'</b><small>发展牌 '+points(member.stock)+' 分（'+member.stock.length+' 张）　人物 '+points(member.portraits)+' 分</small></span><strong>'+x.score+' 分</strong></div>'
    }
    html=(v.status==='aborted'?'<p>本局已中止。</p>':`<div class="win">${ico('trophy')}<h3>${won.map(x=>nameOf(v,x.seat)).join('、')}${won.length>1?' 并列':''}获胜</h3></div>`+'<p class="summary-round">共完成 '+d.steps+' 次行动 · 第 '+d.round+' 轮</p>'+wrap(entries.map(breakdown).join('')))+group(row('close','回看牌桌')+row('back','返回房间',false,true))
  }
  return title?`<div class="heading"><h2 id="title">${title}</h2><button aria-label="关闭" data-op="close">${ico('x')}</button></div>${html}`:''
}
