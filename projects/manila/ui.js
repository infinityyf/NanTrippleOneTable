import {destinations,thresholds,berthInfo,berthChoice,berthHelp} from './berths.js'
import {ic,safe,avatar} from './shared.js'
import {instructions} from './play-guide.js'
import {asset} from './sdk/resources.js'
import {prices,finish,minimumPrice,goods,routes,positions,phases,credit,breaksBid,advance,repay,price,freight,vacancies,canBoard,legalMoves,inc,stockValue,totalRounds,arrived,loansNeeded,paymentDue} from './market.js'

const $=id=>document.getElementById(id)
// Small counters are pictorial. Prices stay readable at a glance, including in the account dialog.
const coin=`<span aria-hidden="true" class="ducat">${ic('star-solid')}</span>`
const purse=`<span aria-hidden="true" class="purse">${ic('moneybag')}</span>`
const bundle=(art,n,label,cls)=>`<span class="${cls}" role="img" aria-label="${label}" title="${label}">${art}<span aria-hidden="true">${n}</span></span>`
const money=n=>bundle(coin,n,n+' 金','money')
const prize=n=>bundle(purse,n,'收益 '+n+' 金','prize')
const seatFee=(n,usage='登船费')=>`<span class="seat-fee" title="${usage} ${n} 金" aria-label="${usage} ${n} 金" role="img">${n}</span>`
function glyphKey(){
 return `<details class="glyph-key"><summary>桌面图标</summary>
  <div><span>${money(4)}</span>现金、股价或费用</div>
  <div><span>${seatFee(2)}</span>空船位上的金币是登船费，棋子表示已占位</div>
  <div><span>${prize(goods[0].purse)}</span>钱袋表示货款或可领取的金额</div>
  <div><span>付　领</span>付是占位费用，领是达到船数后才有的收入</div>
  <div><span>船头</span>顺着船尖的金线看当前格。红色 13 是关口，锚是目的港。</div>
  <div><span>彩色筹码</span>图案与头像旁的小筹码对应。船上有筹码的位置已经有人。</div>
  <div><span>行情</span>圈起的数字是当前股价。货物牌角上的数字是你持有的股数。</div>
  <div><span>${[1,2,3].map(n=>ic('dice-'+n+'-solid')).join('')}</span>顶部骰子依次表示第一、第二、第三掷</div>
  <div><span>${ic('chess').repeat(3)}</span>金色棋子标出当前派人圈次</div>
 </details>`
}
const btn=(cmd,body,cls='plain',disabled=false,title='')=>`<button type="button" data-cmd="${cmd}" class="${cls}" ${disabled?'disabled':''} ${title?`title="${title}" aria-label="${title}"`:''}>${body}</button>`
const stepper=(cmd,val,lo,hi,label='')=>`<div class="stepper">${btn(cmd+':-',ic('minus'),'plain',lo,'减少'+label)}<b>${val}</b>${btn(cmd+':+',ic('plus'),'plain',hi,'增加'+label)}</div>`
const motion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches
const paint=(id,html)=>{if($(id)._content!==html){$(id).innerHTML=html;$(id)._content=html}}
const art=i=>`<span class="cargo-art g${i}" aria-hidden="true"></span>`
const title=i=>art(i)+goods[i].name
const emblems=['anchor','star','clover','sun','moon']
// A single tidal mark is printed across the lane at each station.
const crest=`<svg class="crest" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
 <g fill="none" stroke="currentColor" stroke-linecap="round">
  <path d="M43 4Q65 12 54 21T48 40Q59 47 43 64T53 96" opacity=".34" stroke-width="10"/>
  <path d="M39 1Q59 7 55 17T53 29Q38 43 51 54Q44 57 40 69T57 98" stroke-width="3"/>
  <path d="M66 14L61 21 M37 28Q26 36 39 47 M51 59L46 63 M30 66Q27 78 40 82 M60 87L65 89" stroke-width="2.2" stroke-dasharray="3 4 5 1 2" />
 </g></svg>`
// The tip is at the midpoint of the leading edge, rotated up in portrait.
const prow=`<svg class="prow" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
 <g>
  <path fill="#643117" d="M0 0 Q62 8 100 50 Q62 92 0 100Z"/>
  <path fill="#fbb651" d="M0 2 Q61 11 95 50 Q61 89 0 98Z"/>
  <path fill="#a85724" d="M0 9 Q52 18 82 50 Q52 82 0 91Z"/>
  <path fill="#743418" d="M0 50H82 Q52 82 0 91Z"/>
  <path fill="#ffe4a0" d="M8 27 59 50 8 73 32 50Z"/>
  <path fill="#ffd980" d="M0 4 Q47 11 73 33 Q40 13 0 10Z"/>
 </g>
</svg>`
function cube(n){
 const dots=[[5],[1,9],[1,5,9],[1,3,7,9],[1,3,5,7,9],[1,3,4,6,7,9]][n-1]
 return `<span class="die" role="img" aria-label="掷出 ${n}">${Array.from({length:9},(_,i)=>dots.includes(i+1)?'<i></i>':'<span></span>').join('')}</span>`
}
export function mount(submit,back){
 let shelf='market',v,s,me,active,locked,online,selected='',amount,starts,loads,moves,open='',timer,sound=true,unlocked=false,allowed=[]
 const dlg=$('modal')
 let payment=null
 const findPlayer=p=>v.players.find(a=>a.seat===p)
 const name=p=>safe(findPlayer(p)?.name??'港务处')
 const pawn=p=>{
  const index=s.seats.indexOf(p)
  return `<span class="pawn token-${index}" title="${name(p)}" aria-label="${name(p)}的帮手" role="img">${ic(emblems[index])}</span>`
 }
 function reserves(p){
  const total=totalRounds(s)
  const spent=[...s.boats.flatMap(b=>b.crew),...s.pirates,...Object.values(s.jobs)].filter(i=>i===p).length
  const retired=s.phase!=='auction'&&s.pass.includes(p)||s.dice.length===3||['ledger','end'].includes(s.phase)
  const free=retired?0:Math.max(0,total-spent)
  return `<span class="reserves" title="剩余 ${free} 位帮手" aria-label="剩余 ${free} 位帮手">${Array.from({length:total},(_,n)=>n<free?pawn(p):'<i></i>').join('')}</span>`
 }
 const total=()=>starts.reduce((a,b)=>a+b,0)
 const currentVacancy=()=>allowed.find(a=>a.key===selected)
 const trade=k=>goods[k].name
 const shipName=i=>trade(s.boats[i].cargo)
 const available=()=>credit(s,me)
 const manage=()=>me!==null&&v.canAct&&v.status==='active'&&!locked&&online&&!(s.turn===me&&paymentDue(s))
 const plan=()=>s.phase==='plan'&&s.turn===me
 function sounds(key){
  if(!sound||!unlocked)return
  const a=new Audio(asset('play/'+key+'.ogg'));a.volume=.34;a.play().catch(()=>{})
 }
 function error(text){
   const el=$('toast');el.textContent=text;el.hidden=false
   clearTimeout(timer);timer=setTimeout(()=>el.hidden=true,3200)
 }
 function borrow(cost){
  if(me===null||cost<=s.cash[me])return ''
  return `<small class="warn">${s.phase==='auction'?'中标后':''}需自选抵押 ${loansNeeded(s,me,cost)} 股。</small>`
 }
 function requestPayment(action,cost,label){
  if(cost<=s.cash[me])return submit(action)
  payment={action,cost,label,chosen:goods.map(()=>0)}
  dialog('payment')
 }
 function paymentForm(){
  const {action,cost,label,chosen}=payment
  const need=loansNeeded(s,me,cost),cash=s.cash[me]
  const info=`${label} ${cost} 金，现有 ${cash} 金，还差 <b>${cost-cash}&nbsp;金</b>。`
  const cancel=btn('close','取消','outline')
  if(action.type==='bid')return `<h2>现金不足，继续出价？</h2><p>${info}</p>
   <p>若以此价中标，你必须付款。按当前现金，届时需自选 ${need} 股抵押。未中标不借款。</p>
   <div class="cta">${cancel}${btn('confirmPay','确认出价','gold')}</div>`
  const count=chosen.reduce((sum,n)=>sum+n,0)
  const rows=chosen.map((n,k)=>{
   const free=s.stock[k]-s.pledged[k]
   if(!free)return ''
   return `<div class="collateral"><span><b>${title(k)}</b>　可押 ${free} 股</span>
    ${stepper('pledge:'+k,n,!n,n>=free||count>=need,trade(k)+'抵押股数')}</div>`
  }).join('')
  const covered=s.phase==='payInsurance'&&s.repairs>cost?`赔款共 ${s.repairs} 金，公库补 ${s.repairs-cost} 金。`:''
  const required=action.type==='pay'
  return `<h2>${required?'选择抵押股票':'抵押股票并付款？'}</h2><p>${covered}${info}</p>
   <p>抵押 ${need} 股可借 ${need*advance} 金，付款后剩 ${cash+need*advance-cost} 金。每股赎回需 ${repay} 金。</p>
   ${rows}<p aria-live="polite">已选 <b>${count} / ${need}</b> 股</p>
   <div class="cta">${required?'':cancel}${btn('confirmPay','确认抵押并付款','gold',count!==need)}</div>`
 }
 function dialog(key){
  open=key
  if(key!=='payment')payment=null
  if(!open){dlg.close();return}
  let body
  if(key==='payment')body=paymentForm()
  else if(key==='guide')body=instructions.replace('</article>',glyphKey()+'</article>')
  else if(key==='berths')body=berthHelp
  else if(key==='log')body=`<h2>航行记录</h2><div class="log">${s.log.slice().reverse().map(e=>`<p>${e.seat?'<b>'+name(e.seat)+'</b>':''}${safe(e.text)}</p>`).join('')}</div>`
  else if(key==='stock')body=`<h2>商会持股</h2>${me?`<div class="wallet-line"><span>现金 ${money(s.cash[me])}</span><span>可再借 ${money(available()-s.cash[me])}</span><span>欠款 ${money(s.debt[me]*repay)}</span></div>`:''}${account()}${finance()}`
  else if(key==='ledger')body=settlement(true)
  else if(key.startsWith('job')){
    const j=positions.find(a=>a.key===key.slice(3))
    const owners=j.key==='pirate'?s.pirates:s.jobs[j.key]?[s.jobs[j.key]]:[]
    body=j.pay?berthDialog(j):`<h2>${ic(j.icon)} ${j.name}</h2><p>${j.hint}</p><p>${j.cost<0?'领取 '+prize(-j.cost):'派人费用 '+money(j.cost)}</p>${owners.map((p,i)=>`<p>${pawn(p)} ${name(p)}${j.key==='pirate'?(i?' · 副手':' · 船长'):''}</p>`).join('')}`
  }else if(key.startsWith('ship')){
    const i=+key.slice(4),b=s.boats[i],r=routes[i]
    body=`<h2>${r.name}航道</h2><p>越过第 ${r.line} 格直接到港。正好停在这里，要看时机。</p><p>第 2 掷，海盗可免费上空位。领航推到这里，海盗不行动。第 3 掷，海盗船有人就劫货，没人就正常到港。</p>`
    if(b){
     const status=b.raided?(b.dest==='dock'?'被劫后到港':'被劫后送修'):b.dest==='yard'?'已送修':b.dest==='dock'?'已到港':'第 '+b.pos+' 格'
     const split=b.crew.length&&b.dest!=='yard'&&!b.raided?(b.dest==='dock'?'每个帮手分 ':'按当前人数，正常到港每个帮手分 ')+freight(s,i)/b.crew.length+' 金。':''
     body+=`<p>${title(b.cargo)}船（对应${goods[b.cargo].reference}） · ${status} · 整船货款 ${prize(freight(s,i))}</p>
      <div class="roll-call">${goods[b.cargo].fees.map((fee,j)=>`<span>${b.crew[j]?pawn(b.crew[j])+name(b.crew[j]):b.raided?'已清空':seatFee(fee)+'空位'}</span>`).join('')}</div><p>${split}</p>`
    }
  }else{
   const p=findPlayer(+key)
   body=`<div class="identity">${avatar(p.avatar)}<h2>${name(p.seat)}</h2><p>${pawn(p.seat)} ${p.seat} 号位 · 头像 ${p.avatar}</p><p>局内 ID　${safe(p.id)}</p><p>现金 ${money(s.cash[p.seat])}　共 ${s.counts[p.seat]} 股　抵押 ${s.debt[p.seat]} 股</p>${p.seat===me?account():''}</div>`
  }
  dlg.innerHTML=btn('close',ic('x'),'close',false,'关闭')+body
  if(!dlg.open){dlg.showModal();dlg.scrollTop=0}
 }
 dlg.oncancel=()=>{open='';payment=null}
 function header(){
  const dice=s.dice.length
  return `<div class="nav brand">${btn('back',ic('arrow-left'),'plain',false,'返回房间')}<b>${ic('steering-wheel')}千帆港</b></div>
   <div class="voyage-status"><strong>第 ${s.round} 航</strong><span></span><div class="dice-count" role="img" title="已掷 ${dice} / 3 次" aria-label="已掷 ${dice} 次">${[1,2,3].map(n=>`<i class="${n<=dice?'rolled':n===dice+1?'upcoming':''}">${ic('dice-'+n+'-solid')}</i>`).join('')}</div><small>已掷 ${dice} / 3</small></div>
   <div class="nav tools">${btn('wallet',ic('wallet')+'<span>持股</span>','plain',false,'查看持股和赎回')}${btn('log',ic('history')+'<span>航志</span>','plain',false,'航行记录')}${btn('guide',ic('book-2')+'<span>玩法</span>','plain',false,'玩法说明')}${btn('mute',ic(sound?'volume':'volume-off'),'plain',false,'音效')}</div>`
 }
 function people(){
  return v.players.map(p=>{
   const i=p.seat,cap=i===s.captain
   const total=s.counts[i],pledged=s.debt[i]
   const summary=`持股 ${total} 股，其中抵押 ${pledged} 股`
   const shares=`<span class="share-count" role="img" aria-label="${summary}" title="${summary}">${total}股${pledged?`<span>押${pledged}</span>`:''}</span>`
   const tag=['ledger','end'].includes(s.phase)?'':s.pass.includes(i)?(s.phase==='auction'?'退出':'停派'):s.bidder===i&&s.phase==='auction'?money(s.bid):cap?'港务长':''
   return btn('user:'+i,`<span class="portrait">${avatar(p.avatar)}${pawn(i)}${cap?ic('crown'):''}</span><span class="persontext"><b>${name(i)}${me===i?'<em>我</em>':''}</b><span class="funds">${money(s.cash[i])}${shares}</span></span>
    ${reserves(i)}<span class="badge ${cap?'cap':''}">${tag|| (i===s.turn?'行动中':'')}</span>`,'person'+(i===s.turn?' now':'')+(me===i?' self':''))
  }).join('')
 }
 function switcher(){
  return [['berths','anchor','泊位'],['roles','users','特殊职位'],['market','trending-up','行情']].map(([key,icon,label])=>
   `<button data-cmd="tab:${key}" aria-pressed="${key===shelf}">${ic(icon)}${label}</button>`).join('')
 }
 function priceScale(value){
  return `<span class="price-scale" aria-label="现价 ${value} 金">${prices.map(n=>`<i class="${n===value?'marker':''}">${n}</i>`).join('')}</span>`
 }
 function priceBoard(){
  const buy=active&&s.phase==='buy'
  const track=goods.map((c,i)=>{
   const value=s.prices[i], cost=price(s,i)
   const holding=s.stock?`持 ${s.stock[i]} 股`:`余 ${s.bank[i]} 股`
   const end=buy?s.bank[i]?'买 '+cost:'售罄':'余 '+s.bank[i]
   const label=`${c.name}，现价 ${value} 金，${holding}，${buy?end:'库存 '+s.bank[i]+' 股'}`
   return btn(buy?'buy:'+i:'wallet',`<b>${title(i)}</b>${priceScale(value)}
    <span class="spot-price">${money(value)}</span><span class="in-bank">${end}</span><span class="holding">${holding}</span>`,
    'stock g'+i+(selected==='buy'+i?' chosen':'')+(buy?' offered':''),buy&&(!s.bank[i]||cost>available()),label)
  }).join('')
  const board=`<div class="market-top"><b>${ic('trending-up')} 商会行情</b><span>${buy?'点选一行购股':finish+' 金收盘'}</span></div><div class="rates">${track}</div>`
  if(!s.stock)return board
  const hand=s.stock.map((n,i)=>n?`<span class="deed g${i}" title="${trade(i)} ${n} 股">${art(i)}<span>${trade(i)}</span><b>${n}</b></span>`:'').join('')
  return board+btn('wallet',`<span class="hand">${hand}</span><span class="hand-count">我的持股 ${s.counts[me]} 股<small>市值 ${money(stockValue(s.stock,s.prices))}</small></span>
    <span class="debt">抵押 ${s.debt[me]} 股 ${ic('arrow-right')}</span>`,'portfolio')
 }
 function account(){
  const mine=s.stock
  return `<div class="book">
    <div class="market-top"><b>${ic('trending-up')} 商会行情</b><span>${finish} 金收盘</span></div>
    <div class="balance"><span>货物</span><span>股价 · 圈内为现价</span>${mine?'<span>持有</span>':''}<span>余股</span></div>
    ${goods.map((c,i)=>`<div class="balance g${i}"><b>${title(i)}</b>${priceScale(s.prices[i])}
      ${mine?`<span class="certs">${mine[i]} 股</span>`:''}<span>${s.bank[i]} 股</span></div>`).join('')}
   </div>${mine?`<div class="market-bottom"><div><small>持股市值</small>${money(stockValue(mine,s.prices))}</div><div><small>我的持股</small><b>${s.counts[me]} 股</b></div><span>抵押 ${s.debt[me]} 股</span></div>`:''}`
 }
 function finance(){
  if(!me)return '<p>每位玩家只能查看自己抵押的股票种类。</p>'
  if(s.turn===me&&paymentDue(s))return '<p>请先选择抵押股票并完成付款。</p>'+btn('pay','选择抵押股票','gold',!active)
  const reserved=breaksBid(s,me)
  const rows=s.stock.map((n,k)=>{
   if(!n)return ''
   const held=s.pledged[k]
   const loan=btn('loan:'+k,'抵押','outline',!manage()||held===n,'抵押 1 股'+trade(k))
   const redeem=btn('redeem:'+k,'赎回','outline',!manage()||!held||s.cash[me]<repay||reserved,'赎回 1 股'+trade(k))
   return `<div class="collateral"><span><b>${trade(k)}</b>　已押 ${held} / ${n} 股</span>${s.phase==='end'?'':loan+redeem}</div>`
  }).join('')
  return `<p>抵押 1 股借 ${advance} 金，赎回 1 股付 ${repay} 金。抵押股照算市值，终局每股扣 ${repay} 金。</p>
    ${reserved&&s.debt[me]?'<p class="warn">需要保留 '+s.bid+' 金支付当前最高出价，暂不可赎回。</p>':''}
    ${rows}`
 }
 function boat(i){
   const r=routes[i],b=s.boats[i],design=plan(),k=b?b.cargo:design?loads[i]:0,pos=b?b.pos:design?starts[i]:0
   const placed=!!b||design,job=allowed.find(a=>a.key==='boat'+i)
   const die=s.dice.at(-1)?.[i]
   const picking=active&&s.phase==='board'&&canBoard(s,i)
   const adjust=active&&s.phase==='pilot'&&b.dest==='sea'
   const here=adjust?pos+moves[i]:pos
   const goal=r.line+1
   const alert=here===r.line
   const earn=b?freight(s,i):goods[k].purse
   const label=!b?design?'出发 '+pos:'待启航':b.dest==='dock'?'到港':b.dest==='yard'?'送修':here>=goal?'抵港':alert?'第 13 格':'第 '+here+' 格'
   const cargo=placed?`${art(k)}<b>${trade(k)}</b>${prize(earn)}`:`${ic('sailboat')}<b>${r.name}</b><small>待装货</small>`
   const fees=goods[k].fees
   const sockets=fees.map((fee,x)=>{
    const next=job&&b.crew.length===x
    const piece=b?.crew[x]?pawn(b.crew[x]):b?.raided?ic('x'):placed?seatFee(next?job.cost:fee):ic('chess')
    return `<i class="${next?'next-seat':''}">${piece}</i>`
   }).join('')
   const barge=`<span id="craft${i}" class="barge" data-capacity="${fees.length}"><span class="bearing" aria-hidden="true"></span>${prow}<span class="deck"><span class="manifest">${cargo}</span><span class="crew">${sockets}</span></span></span>`
   const track=Array.from({length:goal+1},(_,n)=>{
    const mark=n===goal?ic('anchor'):n
    return `<span data-stop="${n}" class="point ${n===r.line?'danger':n===goal?'finish':''} ${n===here?'current':n<here?'past':''}">${crest}<span class="tick">${mark}</span>${n===here?barge:''}</span>`
   }).join('')
   const waterway=`<span class="fairway"><span class="launch" aria-hidden="true"><span><b>${r.name}</b>${ic('arrow-right')}</span></span><span class="stations">${track}</span></span>`
   const eligible=job||picking||design
   const controls=design?stepper('start:'+i,pos,pos===0,pos===5):adjust?stepper('move:'+i,inc(moves[i]),!canChange(i,-1),!canChange(i,1)):`<div class="landing">${die?cube(die):ic(b?.dest==='yard'?'hammer':b?.dest==='dock'?'anchor':'sailboat')}<span>${label}</span></div>`
   const description=placed?trade(k)+'船，'+(here===goal?'':here+' 格，')+label+'，共 '+fees.length+' 个船位，货款 '+earn+' 金，'+(job?'登船费 '+job.cost+' 金':(b?.crew.length??0)+' 人在船上')+(b?.crew.length?'，船员 '+b.crew.map(name).join('、'):''):r.name+'航道'
   return `<div class="lane ${placed?'g'+k:'unladen'} ${selected==='boat'+i||selected==='board'+i||s.target===i?'chosen':''} ${eligible?'live':''} ${alert?'alert':''}">
    ${btn('lane:'+i,waterway,'route',false,description)}${controls}</div>`
 }
 function canChange(i,d){const m=[...moves];m[i]+=d;return legalMoves(s,m)}
 function post(j){
   const occupants=j.key==='pirate'?s.pirates:s.jobs[j.key]?[s.jobs[j.key]]:[]
   const spot=allowed.find(a=>a.key===j.key)
   const cost=spot?.cost??j.cost
   const rate=cost<0?'收 '+prize(-cost):'付 '+money(cost)
   const text=occupants.length&&!spot?'':rate
   const occupied=occupants.map(pawn).join('')
   const main=`<span class="role-icon">${ic(j.icon)}</span><span class="role-name">${j.name}</span>`
   return btn('job:'+j.key,`${main}<small>${occupied}${text}</small>`,'post '+j.key+(spot?' live':'')+(selected===j.key?' chosen':'')+(occupants.length?' taken':''),false,j.name+' · '+(cost<0?'收取 '+-cost:'费用 '+cost)+' 金 · '+j.hint+(occupants.length?'，已派人 '+occupants.map(name).join('、'):''))
 }
 function berthDialog(j){
   const info=berthInfo(s,j.key,allowed.find(a=>a.key===j.key))
   const {side,owner,condition,amount,fee,settled,total,hit,result,insured}=info
   const verb=insured?'少赔':'领'
   const occupied=owner?`<p class="berth-who">${pawn(owner)} <b>${name(owner)}</b> 已占位</p>`:''
   const outcome=settled?`<p>本航 ${total} 艘${side.verb}，${result}。${!owner?'无人占位。':hit?(insured?'保险赔付抵消 '+amount+' 金。':'已领 '+amount+' 金。'):'没有收入。'}</p>`:''
   const why=!owner&&!settled&&arrived(s,j.key)?'已有船停在这里，不能再派帮手。':insured?'占位玩家也负责保险，这笔船坞收入会抵扣保险赔款。':!owner&&active&&s.phase==='place'?'当前可用资金不足，不能在这里派人。':''
   return `<h2>${ic(side.icon)} ${side.name} · ${condition}</h2>${occupied}
    <div class="berth-summary"><span>标准费用<b>${fee} 金</b></span><span>达标${verb}<b>${amount} 金</b></span><span>按标准费净赚<b>${amount-fee} 金</b></span></div>
    ${outcome}<p>${condition}才算达标。未达标领不到钱，已付费用不退。</p>
    ${why?'<p>'+why+'</p>':''}${btn('berths','查看泊位玩法','outline wide')}`
 }
 function berth(j){
   const spot=allowed.find(a=>a.key===j.key)
   const {side,owner,fee,amount,settled,hit,condition,insured}=berthInfo(s,j.key,spot)
   const selectedHere=spot&&selected===j.key
   const verb=insured||(!owner&&spot&&side.key==='yard'&&s.jobs.insure===me)?'少赔':'领'
   const title=side.name+'，'+condition
   let label,content
   if(owner){
     const state=settled?(hit?(insured?'已抵扣':'已领')+' '+amount+' 金':'未达标'):'达标'+verb+' '+amount+' 金'
     label=title+'，'+name(owner)+' 已占，'+state
     content=`<span class="berth-owner">${pawn(owner)}<b>${name(owner)}</b></span><span class="berth-outcome">${state}</span>`
   }else if(!settled&&arrived(s,j.key)){
     label=title+'，已有船到港，不能再派人'
     content='<span class="unused">已到港</span>'
   }else if(settled){
     label=title+'，无人占位'
     content=`<span class="unused">无人占位</span>`
   }else{
     label=title+'，先付 '+fee+' 金，达标'+verb+' '+amount+' 金'
     content=`<span class="berth-fee">付 <b>${fee}</b></span><span class="berth-pay">${verb} <b>${amount}</b></span>`
   }
   const cls='post berth '+j.key+(spot?' live':'')+(selectedHere?' chosen':'')+(owner?' taken':'')+(settled?(hit?' hit':' miss'):'')
   return btn('job:'+j.key,content,cls,false,label)
 }
 function renderJobs(){
   const heads=`<div class="berth-head">${btn('berths','泊位 '+ic('help-circle'),'berth-help',false,'泊位怎么选')}${thresholds.map(t=>`<span>${t}</span>`).join('')}</div>`
   const rows=destinations.map(({key,name,verb,icon})=>{
    const settled=['ledger','end'].includes(s.phase)
    const count=s.boats.filter(b=>b.dest===key).length
    return `<div class="slips ${key}"><div class="wharf">${ic(icon)}<span><b>${verb}</b><small>${settled?count+' 艘':name}</small></span></div>
     ${positions.filter(j=>j.key.startsWith(key)).map(berth).join('')}</div>`
   }).join('')
   paint('berths',heads+rows)
   paint('roles',`<div class="post-head"><b>特殊职位</b><span class="pirate-count" role="img" aria-label="已派 ${s.pirates.length} 名海盗，共两个位置">海盗位 ${[0,1].map(i=>s.pirates[i]?pawn(s.pirates[i]):ic('skull')).join('')}</span></div><div class="roles">${positions.filter(j=>!j.pay).map(post).join('')}</div>`)
 }
 function settlement(full=false){
   const end=s.phase==='end'
   const rows=end?[...s.results].sort((a,b)=>b.score-a.score):v.players
   const winners=end?rows.filter(r=>r.score===rows[0].score).map(r=>name(r.seat)):[]
   return `<div class="ledger"><h3>${ic(end?'medal':'receipt')} ${end?winners.join('、')+(winners.length>1?' 并列获胜':' 获胜'):'本航结算'}</h3>
   <div class="tally muted"><span>玩家</span><span>现金</span><span>${end?'股值':'分账'}</span><span>${end?'总值':'现金变化'}</span></div>
   ${rows.map(({seat:p,stock,score})=>`<div class="tally ${me===p?'mine':''}"><b>${name(p)}</b><span>${s.cash[p]}</span><span>${end?stockValue(stock,s.prices):inc(s.gains[p]??0)}</span><b>${end?score:inc(s.cash[p]-s.start[p])}</b></div>${full&&end?`<p>${stock.map((q,i)=>q?trade(i)+' × '+q:'').filter(Boolean).join('　')} · 欠款 ${repay*s.debt[p]}</p>`:''}`).join('')}
   ${full?`<p>${end?'总值 = 现金 + 股值 − 欠款。抵押股也算股值。':'分账包括货款、泊位收入和保险赔款。现金变化还包括竞拍、买股、派人、预收保费和借还款。'}</p>
    ${s.boats.map((b,i)=>{
      const crew=b.raided?s.pirates:b.dest==='dock'?b.crew:[]
      const split=crew.length?(b.raided?'每名海盗':'每个帮手')+'分 '+freight(s,i)/crew.length+' 金':'无人分货款'
      return `<p>${shipName(i)} · ${b.raided?'被劫后':''}${b.dest==='dock'?'到港，股价涨到 '+s.prices[b.cargo]+' 金':'送修，股价不变'} · ${split}</p>`
    }).join('')}
    <p>${s.jobs.insure?'保险人赔付 '+(s.repairs-s.covered)+' 金，公库补足 '+s.covered+' 金。':'无人承保，船坞收入由公库支付。'}</p>`:''}</div>`
 }
 function actions(){
  const prompt=me===null?'旁观中':!online?'重连中':locked?'确认中':!v.canAct?'只读':active?'轮到你':'等待 '+name(s.turn)
  const phase=s.phase
  let detail='',buttons=''
  const suffix=phase==='place'?`<span class="crew-rounds" role="img" aria-label="派人第 ${s.placement} 圈，共 ${totalRounds(s)} 圈" title="当前第 ${s.placement} / ${totalRounds(s)} 圈">${Array.from({length:totalRounds(s)},(_,i)=>`<i class="${i+1<s.placement?'done':i+1===s.placement?'current':''}">${ic('chess')}</i>`).join('')}</span>`:phase==='roll'?' · 第 '+(s.dice.length+1)+' 掷':''
  if(phase==='end'||phase==='ledger'){
    return `${settlement()}<div class="cta">${btn('ledger','明细','outline')}${phase==='end'?btn('back','返回房间','gold'):active?btn('next','下一航 '+ic('arrow-right'),'gold'):`<small>${prompt}</small>`}</div>`
  }
  const sym=({auction:'gavel',payBid:'gavel',payInsurance:'shield-check',buy:'trending-up',plan:'ship',place:'users',roll:'dice',board:'skull',pilot:'steering-wheel',raid:'skull'})[phase]
  const small=`<div class="caption"><strong>${ic(sym)}${phases[phase]+suffix}</strong><em>${prompt}</em></div>`
  if(phase==='auction'){
    const offer=s.bidder?`${name(s.bidder)} 领先，已出 ${s.bid} 金。`:`若全员退出，${s.first} 号位免费${s.round===1?'就任':'留任'}。`
    detail=offer+(active&&amount<=available()?borrow(amount):'')
    if(active)buttons=btn('pass','退出竞拍','outline')+(amount<=available()?stepper('bid',amount,amount<=s.bid+1,amount>=available())+btn('offer','出价','gold'):'')
  }
  if(paymentDue(s)){
    detail=active?`需付 ${paymentDue(s)} 金，请选择抵押 ${loansNeeded(s,me,paymentDue(s))} 股后付款。`:`等待${name(s.turn)}选择抵押股票并付款。`
    if(active)buttons=btn('pay','选择抵押股票','gold')
  }
  if(phase==='buy'){
   const k=selected?+selected.at(-1):-1
   detail=k<0?'港务长可以买入一股，最低 '+minimumPrice+' 金。点选行情中的货物。':'选择了 '+trade(k)+' · 购入价格 '+price(s,k)+' 金。'+borrow(price(s,k))
   if(active)buttons=btn('skipBuy','不购股','outline')+btn('purchase','确认买入','gold',k<0)
  }
  if(phase==='plan'){
   detail=active?`点船与岸上${art(loads[3])}<b>${trade(loads[3])}</b>互换，± 调起点。合计 <b>${total()}&nbsp;/&nbsp;9</b>。`:'港务长正为三条航道安排货物与起点。'
   if(active)buttons=btn('restore','重置','outline')+btn('plan','确认出航','gold',total()!==9)
  }
  if(phase==='place'){
    const a=currentVacancy()
    if(a){
     detail=(a.pay?berthChoice(s,a,me):`<b>${a.name}</b> · ${a.hint}。`)+borrow(a.cost)
     if(a.relief)detail='<b>'+a.name+'</b> · 救济登船，付完余款 '+a.cost+' 金。到港后照常分账。'
     buttons=btn('undo','取消','outline')+btn('send',a.pay?'付 '+a.cost+' 金派人':a.cost<0?'领取 '+prize(-a.cost):(a.relief?'救济登船 ':'派人 ')+money(a.cost),'gold')
    }else if(selected==='pass'){
     detail=`你剩下的 ${totalRounds(s)-s.placement+1} 个帮手本航都不再上场。已派的照常结算，其他玩家仍可派人。`
     buttons=btn('undo','取消','outline')+btn('send','确认停派','gold')
    }else{
     detail='从港务长开始，每人依次派一位帮手。'
     if(active){
       detail='点木船、泊位或职位，再确认。船上金币是登船费。'
       if(!allowed.length)detail='没有可派的位置，请点「本航停派」。'
       else if(allowed[0].relief)detail='救济登船。交出余款 '+s.cash[me]+' 金，选择最便宜的空船位。'
     }
     if(active)buttons=btn('stop','本航停派','outline')
    }
  }
  if(phase==='roll'){
   detail=['每艘在航船各掷一颗骰，按点数前进。','越过 13 就到港。停在 13，海盗可以免费登上空位。',s.pirates.length?'越过 13 到港，停在 13 被劫，没到 13 送修。':'没有海盗。到达或越过 13 就到港，否则送修。'][s.dice.length]
   if(active)buttons=btn('roll',ic('dice')+' 掷骰行船','gold')
  }
  if(phase==='board'){
   detail='登船免费，到港后与船员平分。留守才能在第 3 掷劫货。'
   if(active)buttons=btn('stay','留守','outline')+s.boats.map((b,i)=>canBoard(s,i)?btn('board:'+i,'登'+shipName(i),'gold'):'').join('')
  }
  if(phase==='pilot'){
   const used=moves.reduce((t,n)=>t+Math.abs(n),0)
   detail=`${s.pilot===1?'小':'大'}领航员可用 ± 调整在途船。剩余 ${s.pilot-used} 步，推到 13 不触发海盗，越过就到港。`
   if(active)buttons=btn('clear','重置','outline')+btn('steer',used?'确认移船':'放弃领航','gold')
  }
  if(phase==='raid'){
   detail=`${shipName(s.target)}被截获。由留守海盗分 ${freight(s,s.target)} 金，船长决定去向。`
   if(active)buttons=btn('yard',ic('hammer')+'送往船坞','outline')+btn('dock',ic('anchor')+'送港涨价','gold')
  }
  const recent=s.log.slice(-4,-1).reverse()
  const auction=phase==='auction'?`<div class="bid-info">
   <span>当前最高<b>${s.bidder?money(s.bid):'暂无'}</b></span>
   ${me?`<span>手中现金<b>${money(s.cash[me])}</b></span><span>可出价上限<b>${money(available())}</b></span>`:`<span>已退出<b>${s.pass.length} 人</b></span>`}
   </div>`:''
  const list=recent.length&&phase!=='auction'?`<aside class="recent"><b>${ic("history")} 航志</b>${recent.map(h=>`<div>${h.seat?name(h.seat)+' · ':''}${safe(h.text)}</div>`).join('')}</aside>`:''
  return `${small}<p>${detail}</p>${auction}<div class="cta">${buttons}</div>${list}`
 }
 function draw(view,pending,connected){
   const before=s,wasActive=active,previousMatch=v?.matchId,changed=!v||v.window!==view.window||v.matchId!==view.matchId
   v=view;s=v.data;me=v.me.seat;locked=pending;online=connected
   active=!!(v.canAct&&v.status==='active'&&s.turn===me&&me!==null&&!pending&&online)
   allowed=active&&s.phase==='place'?vacancies(s,me):[]
   const financeOnly=changed&&before&&view.matchId===previousMatch&&before.turnId===s.turnId
   if(changed&&!financeOnly){
    selected='';amount=s.bid+1;starts=[3,3,3];loads=[0,1,2,3];moves=[0,0,0]

   }
   if(financeOnly&&active){
    if(s.phase==='auction')amount=Math.max(s.bid+1,Math.min(amount,available()))
    if(s.phase==='place'&&selected!=='pass'&&!currentVacancy())selected=''
    if(s.phase==='buy'&&selected&&price(s,+selected.at(-1))>available())selected=''
   }
   if(changed&&(previousMatch!==view.matchId||before?.phase!==s.phase||!financeOnly&&before?.turn!==s.turn&&active)){
    shelf=s.phase==='place'?'berths':s.phase==='pilot'||s.phase==='raid'||s.phase==='board'?'roles':'market'
   }
   $('table').dataset.shelf=shelf
   paint('switcher',switcher())
   const prev=new Map([...document.querySelectorAll('.barge')].map(el=>[el.id,el.getBoundingClientRect()]))
   const h=s.log.at(-1)
   paint('bar',header());paint('players',people())
   paint('stocks',priceBoard())
   paint('water',`<div class="sea-info"><span>${ic('compass')} ${h.seat?name(h.seat)+' · ':''}${safe(h.text)}</span><b>${!s.boats.length?'准备出航':'关口 13'}</b></div>
    <div class="bay">${routes.map((_,i)=>boat(i)).join('')}</div>`)
   renderJobs();paint('action',actions())
   $('action').classList.toggle('mine',active)
   $('table').dataset.phase=s.phase
   if(changed&&before&&s.round===before.round){
     const rolled=s.dice.length>before.dice.length
     sounds(rolled?'die':before.phase==='place'?'place':'pay')
     if(motion()&&before.phase!=='plan'){
      for(const el of document.querySelectorAll('.barge')){
       const rect=el.getBoundingClientRect(),last=prev.get(el.id)
       if(!last)continue
       const idx=+el.id.slice(5)
       if(before.boats[idx]?.pos===s.boats[idx]?.pos)continue
       const dx=last.x-rect.x,dy=last.y-rect.y
       if(dx||dy)el.animate([{translate:dx+'px '+dy+'px'},{translate:'0 0'}],{duration:600,easing:'ease-in-out'})
      }
      for(const [idx,person] of [...$('players').children].entries()){
       const p=v.players[idx].seat
       if(before.cash[p]!==s.cash[p])person.querySelector('.money').animate([{transform:'scale(1.22)',color:'#fff4b9'},{transform:'scale(1)'}],{duration:450})
      }
      for(const [idx,stock] of [...$('stocks').querySelectorAll('.stock')].entries()){
       if(s.prices[idx]!==before.prices[idx])stock.animate([{backgroundColor:'#ffcb69'},{backgroundColor:'transparent'}],{duration:1100})
      }
      if(rolled)for(const el of document.querySelectorAll('.die'))el.animate([{transform:'rotate(-245deg) scale(1.5)'},{transform:'none'}],{duration:480})
     }
   }
   if(payment&&(!active||changed&&(!financeOnly||before.cash[me]!==s.cash[me])))dialog('')
   if(active&&paymentDue(s)&&(!wasActive||changed&&!financeOnly))requestPayment({type:'pay'},paymentDue(s),phases[s.phase])
   else if(open&&open!=='guide')dialog(open)
 }
 function click(k){
  unlocked=true
  const [cmd,arg,direction]=k.split(':'),id=Number(arg),d=direction==='+'?1:-1
  if(cmd==='back')return back().catch(e=>error(e.message))
  if(cmd==='close')return dialog('')
  if(['log','guide','ledger'].includes(cmd))return dialog(cmd)
  if(cmd==='tab'){
   shelf=arg;$('table').dataset.shelf=shelf;paint('switcher',switcher());return
  }
  if(cmd==='berths')return dialog('berths')
  if(cmd==='wallet')return dialog('stock')
  if(cmd==='user')return dialog(arg)
  if(cmd==='mute'){sound=!sound;paint('bar',header());sounds('place');return}
  if(locked&&['lane','job'].includes(cmd))return
  if(cmd==='lane'){
   if(plan())[loads[id],loads[3]]=[loads[3],loads[id]]
   else if(allowed.some(a=>a.key==='boat'+id))selected='boat'+id
   else if(active&&s.phase==='board'&&canBoard(s,id))return submit({type:'board',lane:id})
   else return dialog('ship'+id)
  }
  if(cmd==='job'){
   if(allowed.some(a=>a.key===arg))selected=arg
   else return dialog('job'+arg)
  }
  if(manage()&&(cmd==='redeem'||cmd==='loan')){dialog('');return submit({type:cmd,cargo:id})}
  if(!active)return
  if(cmd==='pay')return requestPayment({type:'pay'},paymentDue(s),phases[s.phase])
  if(cmd==='pledge'&&payment){
   payment.chosen[id]+=d
   return dialog('payment')
  }
  if(cmd==='confirmPay'&&payment){
   const {action,chosen}=payment
   dialog('')
   return submit(action.type==='bid'?action:{...action,collateral:chosen})
  }
  if(cmd==='bid')amount+=arg==='+'?1:-1
  if(cmd==='pass')return submit({type:'bid',amount:0})
  if(cmd==='offer')return requestPayment({type:'bid',amount},amount,'出价')
  if(cmd==='buy')selected='buy'+arg
  if(cmd==='skipBuy')return submit({type:'buy',cargo:null})
  if(cmd==='purchase'){
   const cargo=+selected.at(-1)
   return requestPayment({type:'buy',cargo},price(s,cargo),'买入 1 股'+trade(cargo)+'需付')
  }
  if(cmd==='start')starts[id]+=d
  if(cmd==='restore'){loads=[0,1,2,3];starts=[3,3,3]}
  if(cmd==='plan')return submit({type:'plan',cargo:loads.slice(0,3),starts})
  if(cmd==='stop')selected='pass'
  if(cmd==='undo')selected=''
  if(cmd==='send'){
   const a=currentVacancy()
   if(selected==='pass')return submit({type:'place',spot:'pass'})
   if(a)return requestPayment({type:'place',spot:selected},a.cost,'派往'+a.name+'需付')
   return
  }
  if(cmd==='roll'||cmd==='next')return submit({type:cmd})
  if(cmd==='stay'||cmd==='board')return submit({type:'board',lane:cmd==='stay'?null:id})
  if(cmd==='move')moves[id]+=d
  if(cmd==='clear')moves=[0,0,0]
  if(cmd==='steer')return submit({type:'pilot',moves})
  if(cmd==='dock'||cmd==='yard')return submit({type:'raid',dest:cmd})
  sounds('place');draw(v,locked,online)
 }
 document.addEventListener('click',e=>{
  const b=e.target.closest('[data-cmd]');if(b&&!b.disabled)click(b.dataset.cmd)
 })
 dlg.addEventListener('click',e=>{if(e.target===dlg&&e.offsetX<0)dialog('')})
 return {draw,error}
}
