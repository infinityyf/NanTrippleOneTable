import {asset,hasAsset} from './sdk/resources.js'
import mapping from './media/mapping.json' with {type:'json'}
import {identity,shops,titles,invoice,total,qualify,pickProblem,returnCount} from './model.js'
export const safe=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const packed=hasAsset('boot/wood.webp')
if(packed)document.body.dataset.gallery='resources'
export const local=packed||document.body.dataset.gallery==='local'
export const ico=n=>`<svg aria-hidden="true" class="i"><use href="#ico-${n}"></use></svg>`
export const off=b=>b?' disabled':''
export const nameOf=(v,s)=>safe(identity(v,s)?.name??'空席')
export function resourceURL(path,tier='play'){
  if(!packed)return '/media/'+path
  const [group,file]=path.split('/')
  const stem=file.split('.')[0].toLowerCase()
  if(group==='pieces')return asset((stem.startsWith('cardback_')?'play/':'boot/')+stem+'.webp')
  if(group==='sounds')return asset('play/'+file.toLowerCase())
  if(tier==='avatar')return asset('play/avatar-'+stem+'.webp')
  return asset(tier+'/'+stem+(tier==='detail'&&group==='gallery'?'.jpg':'.webp'))
}
export const image=(path,cls='',tier)=>local?`<img class="${cls}" data-file="${path}" src="${resourceURL(path,tier)}" draggable="false" alt="">`:''
export function picturePath(id,key){
  const n=mapping.cards[key]??mapping.paintings[id]??id
  return n>=910001&&n<=930012?'paintings/'+n+'.png':'gallery/'+n+'.jpg'
}
export const art=(id,cls='',key,tier)=>image(picturePath(id,key),cls,tier)
const {gems:files,chips,avatars:portraitMap}=mapping
export const gem=i=>`<span class="stone c${i}" role="img" title="${titles[i]}" aria-label="${titles[i]}">${local?image('pieces/'+files[i]):ico(i===5?'coins':'gem')}</span>`
export const amount=(values,empty='无需支付',prefix='')=>values.some(Boolean)?values.map((n,i)=>n?`<span class="quantity">${gem(i)}${prefix}${Math.abs(n)}</span>`:'').join(''):empty
export const pad=n=>String(n).padStart(2,'0')
export const my=v=>v.data.players.find(p=>p.seat===v.me.seat)
export const describe=arr=>arr.map((n,i)=>n?titles[i]+' × '+Math.abs(n):'').filter(Boolean).join('、')
export function avatar(user){
  const id=user.avatar??null
  const picture=portraitMap[id]
  return `<span class="avatar" data-avatar="${id}" aria-label="头像 ${id}">${local&&picture?art(picture,'',undefined,'avatar'):safe(Array.from(user.name)[0]??'·')}</span>`
}
export function card(c,p,large=false){
  if(!c)return '<div class="depleted">已售出</div>'
  const tag=large?'div':'button'
  const ready=p&&invoice(p,c).valid
  return `<${tag} class="painting c${c.color} ${ready?'afford':''}" ${large?'':'data-op="card:'+c.id+'"'} data-card="${c.id}" aria-label="${c.name}，${c.points}分，永久${titles[c.color]}加一，费用${describe(c.price)}">
    ${art(c.art,'scene',c.id)}<span class="film"></span><span class="bonus">${gem(c.color)}</span>
    <span class="painting-text"><b>${c.name}</b><span>${ico('crown')}${c.points}</span></span>
    <span class="cost">${amount(c.price)}</span>
    ${ready&&!large?'<span class="ready">'+ico('check')+'可购</span>':''}
  </${tag}>`
}
export function deck(k,n,large=false){
  const tag=large?'div':'button'
  return `<${tag} class="deck d${k}" ${large?'':('data-op="deck:'+k+'"'+off(n===0))} aria-label="暗抽${shops[k]}，剩余${n}张">
    ${image('pieces/cardBack_'+mapping.decks[k]+'5.png','backprint')}
    <span class="deck-top">${ico('layers')}${n}</span>
    <span class="emblem">${ico(['gem','landmark','crown'][k])}</span>
    <b>${shops[k]}</b><span class="draw">${n?'抽牌 '+ico('chevron-right'):'已空'}</span>
  </${tag}>`
}
function gallery(d,p){
  return `<section class="shelf" aria-label="发展牌">
    <div class="bar market-bar"><h2>${ico('landmark')}发展牌</h2>
      <span class="divider"></span>
      <button class="sub" data-op="overview">总览 ${ico('wallet-cards')}</button>
    </div>
    ${[2,1,0].map(k=>`<div class="market" data-level="${k}" role="group" aria-label="${shops[k]} 级发展牌">
      ${deck(k,d.left[k])}${d.rows[k].map(c=>card(c,p)).join('')}
    </div>`).join('')}
  </section>`
}
function portraits(d,p){
  return `<section class="patrons"><h2>${ico('crown')}贵族</h2><div class="people-cards">
  ${d.portraits.map(c=>`<button class="person ${p&&d.turn===p.seat&&qualify(p,c)?'lit':''}" aria-label="${c.name}，${c.points}分，需要${describe(c.need)}" data-op="portrait:${c.art}">
    <span class="canvas">${local?art(c.art):ico('crown')}</span><span class="patron-info">
      <span class="patron-label"><span>${c.name}</span><em>${ico('crown')}${c.points}</em></span>
      <span class="need">${amount(c.need)}</span></span></button>`).join('')||'<small>已全部领取</small>'}</div></section>`
}
function bank(d,p,mine,take){
  return `<section class="bank"><div class="bar"><h2>${ico('gem')}筹码池</h2><span class="divider"></span><small>${p?'持有 <strong>'+total(p.wallet)+'</strong> / '+d.settings.capacity:'公共库存'}</small></div>
    <div class="trays">${d.bank.map((n,i)=>{
      const count=n-take[i]
      return `<button class="token c${i} ${take[i]?'picked':''} ${count?'':'empty'}" data-op="token:${i}" aria-pressed="${!!take[i]}" aria-label="${titles[i]}${i===5?'，预留一张牌时获得':''}，剩余 ${count} 枚" ${off(i!==5&&(!mine||!n||count===0))}>
        <span class="stack height-${Math.min(3,Math.max(0,count))}">
          <span class="piece">${i<5?image('pieces/chip'+chips[i]+'.png','base'):''}${gem(i)}</span>
          <b>${count}</b>${take[i]?'<i>+'+take[i]+'</i>':''}
        </span>
        <span class="token-label">${titles[i]}${i===5?' · 预留':''}</span></button>`
    }).join('')}</div>
  </section>`
}
function balance(p,n,i){
  const bonus=p.discount[i]??0
  const label=titles[i]+'筹码 '+n+(bonus?'，永久宝石 +'+bonus:'')
  return `<span class="balance c${i}" data-bal="${i}" role="img" aria-label="${label}" title="${label}">
    <span class="held-count">${gem(i)}${n}</span>
    <b${bonus?' class="gain"':''}>${bonus?'<span>+'+bonus+'</span>':''}</b>
  </span>`
}
function player(v,p){
  const u=identity(v,p.seat)
  if(!u)return ''
  const active=p.seat===v.data.turn&&v.status==='active'
  const self=p.seat===v.me.seat&&v.me.id===u.id
  return `<button class="player ${active?'active':''} ${self?'self':''}" data-op="profile:${p.seat}" data-seat="${p.seat}" title="查看 ${safe(u.name)} 的局内 ID 与持牌">
    <span class="person-row">${avatar(u)}
    <span class="namebox"><span class="nick"><strong>${safe(u.name)}</strong>${self?'<em>我</em>':''}</span>
    <small>${p.seat} 号席 · ${active?'行动中':'预留 '+p.held+' 张'}</small></span>
    <span class="points">${ico('crown')}${p.score}</span></span>
    <span class="ledger"><span class="legend"><small>筹码</small><small>永久</small></span>
    ${p.wallet.map((n,i)=>balance(p,n,i)).join('')}</span>
  </button>`
}
function hand(v){
  if(v.me.seat===null)return ''
  const d=v.data
  return `<div class="hand"><div class="bar"><h2>${ico('bookmark')}我的预留</h2><small>${ico('lock-keyhole')} ${d.hand.length} / ${d.settings.storage}</small></div>
    <div class="slots">${Array.from({length:d.settings.storage},(_,i)=>{
      const c=d.hand[i]
      if(!c)return '<button class="empty-slot" title="选择市集明牌预留或点击牌堆暗抽" data-op="how:hold">'+ico('plus')+'</button>'
      return `<button class="mini ${invoice(my(v),c).valid?'can':''}" data-op="card:${c.id}" data-card="${c.id}" title="${c.name} · ${describe(c.price)}">${art(c.art,'',c.id)}${gem(c.color)}<b>${c.name}</b></button>`
    }).join('')}</div></div>`
}
function toolbar(s,o){
  const {v,busy,online,waiting,control,mine}=s,d=v.data,p=my(v)
  let label='',hint='',buttons=''
  if(v.status!=='active'){
    label=v.status==='finished'?'本桌已结算':'对局已中止'
    buttons='<button data-op="back">返回房间</button><button class="main" data-op="result">查看结果</button>'
  }else if(!online||busy||waiting){
    label=!online?'连接中断':busy?'正在同步…':'等待回执'
    hint=!online?'网络恢复后自动同步':'请勿重复操作'
    if(online&&!busy)buttons='<button data-op="retry" class="main">查询并重试</button>'
  }else if(mine&&d.choice.length){
    label='选择来访人物'
    hint='本回合只可选一位'
    buttons='<button class="main" data-op="choose">选择人物</button>'
  }else if(!mine){
    label=!p?'旁观中':!control?'只读模式':'等待行动'
    hint=nameOf(v,d.turn)+' 的回合'
    buttons='<button data-op="sync">'+ico('refresh-cw')+' 同步</button>'
  }else if(total(o.take)){
    const why=pickProblem(d,o.take)
    const excess=returnCount(p,o.take)
    label=why?'继续选择':o.take.includes(2)?'同色两枚':'不同颜色'
    hint=o.take.map((n,i)=>n?`<button class="minus" data-op="remove:${i}" aria-label="撤销${titles[i]}">${gem(i)}${n} ×</button>`:'').join('')
    buttons=`<button data-op="clear">取消</button><button data-op="take" class="main" ${off(why)}>${why?'选择中':excess?'退回 '+excess+' 枚':'确认拿取'}</button>`
  }else{
    label='你的回合'
    hint='三色各一枚 · 同色两枚需库存 ≥ 4'
    buttons='<button class="main" data-op="trade">'+ico('hand-coins')+'拿取筹码</button>'
  }
  return `<section class="toolbar"><div class="context"><strong>${label}</strong><div>${hint}</div></div><div class="actions">${buttons}</div></section>`
}
export function draw(s,o){
  const {v}=s,d=v.data,p=my(v)
  return `<header><div class="shell">
    <div class="brand"><span class="sigil">${ico('gem')}</span><h1>宝石牌桌<small>GEM ATELIERS</small></h1></div>
    <div class="round">第 <b>${pad(d.round)}</b> 轮 ${d.lastRound?'<small>最后一轮</small>':''} <span></span><strong>${v.status==='active'?(s.mine?'轮到你':nameOf(v,d.turn)+' 行动'):'已结束'}</strong></div>
    <nav>${local?`<button title="${o.sound?'关闭声音':'开启声音'}" data-op="sound">${ico(o.sound?'volume-2':'volume-x')}</button>`:''}
      <button title="行动记录" data-op="history">${ico('history')}<span>记录</span></button>
      <button title="桌规与说明" data-op="rules">${ico('book-open')}<span>桌规</span></button>
      <button title="返回房间" data-op="back">${ico('log-out')}<span>回房</span></button>
    </nav></div></header>
  <main class="shell count-${d.players.length} ${s.mine?'my-turn':''}">
    <div class="felt">${[4,5,6,7].map(i=>image('pieces/'+i+'.png','corner k'+i)).join('')}
    ${portraits(d,p)}${gallery(d,p)}${bank(d,p,s.mine&&!d.choice.length,o.take)}
    </div>
    <aside><div class="bar"><h2>${ico('users')}玩家 <small>${d.players.length}</small></h2>${p?'<span>声望 '+ico('crown')+'</span>':'<button data-op="observer">'+ico('eye')+' 旁观身份</button>'}</div>
      <div class="roster">${d.players.map(a=>player(v,a)).join('')}</div>
      ${hand(v)}
    </aside>${toolbar(s,o)}
  </main>`
}
