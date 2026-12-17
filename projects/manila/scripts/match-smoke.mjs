import {goods,opening,advance,repay,moorage,berthFee} from '../economy.js'
import {chromium} from 'playwright-core'
import {checkBow} from './check-bow.mjs'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {once} from 'node:events'
import manifest from '../game.json' with {type:'json'}
const out='output/playwright/'+manifest.version,root='http://127.0.0.1:30483/'
mkdirSync(out,{recursive:true})
const srv=spawn(process.execPath,['preview.js'],{windowsHide:true,env:{...process.env,LOCAL_ONLY:'1',PORT:'30483'},stdio:['ignore','pipe','inherit']})
let browser,errors=[],pages=[]
const click=(p,op)=>p.locator('[data-op="'+op+'"]').first().click()
const shot=async(p,name)=>{await p.waitForTimeout(640);await p.screenshot({path:out+'/'+name+'.png',fullPage:true})}
async function add(width,height,url){
 const p=await browser.newPage({viewport:{width,height},isMobile:width<550,hasTouch:width<550})
 p.setDefaultTimeout(7500)
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 pages.push(p);await p.goto(url)
 return p
}
const frame=p=>p.frameLocator('iframe')
const button=(p,key)=>frame(p).locator('[data-cmd="'+key+'"]')
const act=(p,key)=>button(p,key).first().click({timeout:5500})
const until=(p,phase)=>frame(p).locator('#table[data-phase='+phase+']').waitFor()
const ready=p=>frame(p).locator('#action.mine').waitFor({timeout:7500})
// Follow the randomly drawn opener using the public turn indicator.
async function auctionOrder(seats){
 await Promise.all(seats.map(p=>until(p,'auction')))
 const i=await frame(seats[0]).locator('#players .person').evaluateAll(players=>players.findIndex(p=>p.classList.contains('now')))
 assert(i>=0&&i<seats.length)
 return [...seats.slice(i),...seats.slice(0,i)]
}
const financeButton=(p,cmd)=>frame(p).locator('[data-cmd^="'+cmd+':"]:enabled').first()
async function checkShares(p,seat,total,pledged=0){
 const counter=button(p,'user:'+seat).getByRole('img',{name:`持股 ${total} 股，其中抵押 ${pledged} 股`,exact:true})
 await counter.waitFor()
 assert.equal(await counter.textContent(),total+'股'+(pledged?'押'+pledged:''))
}
async function layout(){
 const p=await add(390,844,root)
 await p.fill('#nick','翻山越海的小船长')
 await click(p,'create')
 for(let i=2;i<=5;i++){
  await click(p,'bot')
  await p.locator('.people>div').nth(i-1).waitFor()
 }
 await click(p,'start');await until(p,'auction');await ready(p)
 await act(p,'wallet');await financeButton(p,'loan').click()
 await checkShares(p,1,opening.handSize,1)
 for(const [width,height] of [[320,640],[360,740],[390,844],[430,932],[768,1024],[667,375],[844,390],[1024,768],[1366,768],[1920,1080]]){
   await p.setViewportSize({width,height});await p.waitForTimeout(220)
   if(await button(p,'tab:berths').isVisible())await act(p,'tab:berths')
   const metrics=await frame(p).locator('#table').evaluate(el=>{
     const areas=[...el.querySelectorAll('.lane')].map(lane=>{
       const rect=selector=>lane.querySelector(selector).getBoundingClientRect()
       const start=rect('.point'),end=rect('.finish'),boat=rect('.barge'),route=rect('.route')
       const nested=[...lane.querySelectorAll('.manifest,.crew i')].every(n=>{
         const r=n.getBoundingClientRect()
         return r.left>=boat.left&&r.right<=boat.right&&r.top>=boat.top&&r.bottom<=boat.bottom
       })
       return {up:start.y>end.y&&Math.abs(start.x-end.x)<1,right:start.x<end.x&&Math.abs(start.y-end.y)<1,
        nested,inside:boat.left>=route.left-1&&boat.right<=route.right+1&&boat.top>=route.top-1&&boat.bottom<=route.bottom+1}
     })
     const box=k=>el.querySelector(k).getBoundingClientRect()
     const cut=[...el.querySelectorAll('.wharf,.slips .post,.berth-head span,.roles .post,.manifest,.stock,.crew,.person .money')].filter(node=>node.clientWidth&&node.scrollWidth>node.clientWidth+2).map(n=>n.className)
     for(const player of el.querySelectorAll('.person')){
       const cell=player.getBoundingClientRect(),text=player.querySelector('.persontext').getBoundingClientRect()
       for(const item of player.querySelectorAll('.funds .money,.share-count')){
         const r=item.getBoundingClientRect()
         const bounds=getComputedStyle(item).position==='absolute'?cell:text
         if(!r.width||r.left<bounds.left-1||r.right>bounds.right+1||r.top<cell.top-1||r.bottom>cell.bottom+1)cut.push(item.className)
       }
     }
     const headings=[...el.querySelectorAll('.berth-head span')].map(n=>n.innerText)
     const aligned=[...el.querySelectorAll('.berth-head span')].every((h,i)=>{
       const x=h.getBoundingClientRect().left
       return ['.dock','.yard'].every(key=>Math.abs(el.querySelectorAll(key+' .berth')[i].getBoundingClientRect().left-x)<1)
     })
     return {areas,cut,headings,aligned,scrollX:document.body.scrollWidth-innerWidth,scrollY:Math.round(el.offsetHeight-innerHeight),
     overlaps:box('.brand').right>box('.voyage-status').left||box('.tools').left<box('.voyage-status').right}
   })
   console.log(width,JSON.stringify(metrics))
   if([320,390,667,768,844,1024,1920].includes(width))await shot(p,'five-'+width)
   assert.deepEqual(metrics.headings,['至少 1 艘','至少 2 艘','全部 3 艘']);assert(metrics.aligned);assert.deepEqual(metrics.cut,[],'clipping at '+width+' '+metrics.cut.join('/'))
   if(await button(p,'tab:market').isVisible())await act(p,'tab:market')
   assert(!metrics.overlaps&&metrics.scrollX<=1&&metrics.scrollY<=1,'window '+width)
   assert(metrics.areas.every(a=>a.inside&&a.nested&&(width<height?a.up:a.right)), 'lanes '+width)
 }
 await p.setViewportSize({width:390,height:844})
 await act(p,'tab:roles');await act(p,'job:pilot2');await shot(p,'mobile-job')
 await act(p,'close');await act(p,'tab:market');await act(p,'wallet')
 await shot(p,'mobile-wallet');await act(p,'close')
 console.log('layout OK')
}
async function full(){
 const p=await add(1366,820,root)
 await p.fill('#nick','阿林')
 await click(p,'create')
 await click(p,'invite')
 const url=await p.inputValue('#link')
 await click(p,'hide')
 const b=await add(390,844,url),c=await add(1280,720,url),d=await add(320,700,url)
 for(const [n,who] of [[b,'南星'],[c,'云帆']]){
  await n.fill('#nick',who);await click(n,'face');await click(n,'join')
  await n.locator('.people').getByText('已入座',{exact:true}).first().waitFor()
 }
 await click(d,'watch');await d.locator('.people').waitFor()
 await click(p,'start')
 const order=await auctionOrder([p,b,c])
 await until(d,'auction')
 const first=order[0]
 await shot(p,'match-auction');await shot(b,'mobile-auction');await shot(d,'spectator')
 assert.equal(await button(d,'offer').count(),0)
 assert(!((await frame(d).locator('#stocks').innerText()).includes('我的')))
 assert.deepEqual(await frame(p).locator('.reserves').evaluateAll(nodes=>nodes.map(n=>n.children.length)),[4,4,4])
 for(const seat of [1,2,3])await checkShares(d,seat,opening.handSize)
 await act(first,'bid:+')
 await act(b,'wallet');await financeButton(b,'loan').click()
 await frame(b).locator('#stocks').getByText('抵押 1 股').waitFor({state:'attached'})
 await Promise.all([p,b,d].map(q=>checkShares(q,2,opening.handSize,1)))
 await act(b,'wallet');await financeButton(b,'redeem').click()
 await frame(b).locator('#stocks').getByText('抵押 0 股').waitFor({state:'attached'})
 await checkShares(d,2,opening.handSize)
 // Wait for the bidder's own SDK window to catch up with the other seat's redemption.
 await frame(first).locator('#players .person').nth(1).getByText(String(opening.cash+advance-repay)).waitFor()
 assert.equal(await frame(first).locator('.stepper b').innerText(),'2')
 await act(first,'offer')
 for(const q of order.slice(1)){await ready(q);await act(q,q===b?'offer':'pass')}
 if(first!==b){await ready(first);await act(first,'pass')}
 await until(b,'buy');await shot(b,'mobile-buy')
 await act(b,'buy:0');await act(b,'purchase')
 await until(b,'plan');await shot(b,'mobile-plan')
 await Promise.all([p,b,d].map(q=>checkShares(q,2,opening.handSize+1)))
 await act(b,'lane:2')
 await act(b,'start:0:+');assert(await button(b,'plan').isDisabled())
 await act(c,'wallet');await financeButton(c,'loan').click()
 await frame(b).locator('#players .person').nth(2).getByText(String(opening.cash+advance)).waitFor()
 assert.equal(await frame(b).locator('.lane .stepper b').first().innerText(),'4')
 await act(b,'start:1:-');await act(b,'plan')
 await until(b,'place');await shot(b,'mobile-place');await until(p,'place');await shot(p,'match-place')
 await frame(p).locator('#players').screenshot({path:out+'/players.png'})
 assert.equal(await frame(b).locator('.crew .seat-fee').count(),[0,1,3].reduce((n,i)=>n+goods[i].fees.length,0))
 assert.equal(await frame(b).locator('.crew-rounds i.current').count(),1)
 assert.equal(await frame(d).locator('.certs').count(),0)
 await act(b,'tab:roles');await shot(b,'mobile-roles')
 await act(b,'tab:berths');await act(b,'lane:0');await shot(b,'mobile-fare');await act(b,'send')
 await ready(c);await act(c,'job:pilot1');await act(c,'send')
 await ready(p);await act(p,'job:pirate');await act(p,'send')
 await ready(b);await b.reload();await ready(b);await shot(b,"mobile-second")
 await checkShares(b,2,opening.handSize+1);await checkShares(b,3,opening.handSize,1)
 await act(b,'job:dock1')
 assert.match(await frame(b).locator('#action').innerText(),/至少 2 艘到港/)
 assert((await frame(b).locator('#action').innerText()).includes('净赚 '+(moorage[1]-berthFee[1])+' 金'))
 await shot(b,'berth-preview');await act(b,'undo')
 await act(b,'job:yard2')
 assert((await frame(b).locator('#action').innerText()).includes('全部 3 艘送修'))
 await act(b,'undo');await act(b,'job:dock0');await shot(b,'mobile-dock');await act(b,'send')
 await ready(c);await act(c,'job:dock0')
 await frame(c).locator('#modal').getByText('南星').first().waitFor()
 await shot(c,'berth-occupied');await act(c,'close')
 await act(c,'job:insure');await act(c,'send')
 await ready(p);await act(p,'lane:1');await act(p,'send')
 await until(b,'roll');await act(b,'roll')
 await until(b,'place');await b.waitForTimeout(660);await shot(b,'mobile-travel');await shot(p,'travel')
 await act(b,'berths');await shot(b,'berth-help');await act(b,'close')
 await frame(p).locator('#berths').screenshot({path:out+'/berth-panel.png'})
 await act(b,'guide');await frame(b).locator('.glyph-key').waitFor();await shot(b,'guide-start')
 await frame(b).getByText('停在第 13 格，会发生什么？').click()
 await frame(b).getByText('第三掷停在 13。',{exact:true}).scrollIntoViewIfNeeded()
 await shot(b,'guide-pirates')
 await frame(b).locator('.guide details').evaluateAll(items=>items.forEach(el=>el.open=true))
 assert(await frame(b).locator('#modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 await frame(b).getByText('做保险人会赔多少？').scrollIntoViewIfNeeded()
 await shot(b,'guide-insurance')
 await act(b,'close')
 await act(b,'stop');await act(b,'send')
 await act(c,'stop');await act(c,'send')
 await act(p,'stop');await act(p,'send')
 await act(b,'roll')
 const seen=new Set(),people=[p,b,c]
 let done=false
 for(let k=0;k<390;k++){
  let target
  for(let j=0;j<70&&!target;j++){
   const states=await Promise.all(people.map(async(n,i)=>{
    const t=await frame(n).locator('#table').evaluate(el=>({phase:el.dataset.phase,mine:!!el.querySelector('#action.mine'),keys:[...el.querySelectorAll('[data-cmd]:enabled')].map(x=>x.dataset.cmd)}))
    return {...t,i}
   }))
   target=states.find(t=>t.mine||t.phase==='end')
   if(!target)await p.waitForTimeout(48)
  }
  assert(target,'missing actor')
  const {i,phase,keys}=target,q=people[i]
  if(!seen.has(phase)){console.log('phase',phase,'seat',i+1,k);seen.add(phase);await shot(q,'game-'+phase)}
  if(phase==='ledger'&&k<9){
    await until(p,'ledger')
    const arrivals=await frame(p).locator('.slips.dock .wharf small').innerText()
    const outcome=await frame(p).locator('.dock0 .berth-outcome').innerText()
    assert.equal(outcome,parseInt(arrivals)>0?'已领 '+moorage[0]+' 金':'未达标')
    await frame(p).locator('#berths').screenshot({path:out+'/berth-result.png'})
  }
  if(phase==='end'){done=true;break}
  if(phase==='place'){
   const j=keys.find(a=>a.startsWith('job:')&&a==='job:yard0')
   const can=await frame(q).locator('.post.live:visible').count()
   if(can&&k%6===1){await frame(q).locator('.post.live:visible').first().click()}else await act(q,'stop')
   await act(q,'send')
  }else{
   const key=({board:'stay',pilot:'steer',raid:'dock',auction:'pass',buy:'skipBuy',plan:'plan',roll:'roll',ledger:'next'})[phase]
   assert(key,phase);await act(q,key)
  }
  await frame(q).locator('#action.mine').waitFor({state:'detached',timeout:90}).catch(()=>{})
 }
 assert(done)
 await Promise.all(pages.map(n=>until(n,'end')))
 const result=await Promise.all(pages.map(n=>frame(n).locator('.ledger').innerText()))
 assert(result.every(v=>v===result[0]))
 console.log('scores',result[0])
 for(const n of pages){
  assert(await frame(n).locator('body').evaluate(el=>el.scrollWidth<=innerWidth+1),'overflow '+n.viewportSize().width)
 }
 await act(p,'back');await click(p,'reset');await p.locator('[data-op=bot][data-seat="4"]').waitFor()
 await click(p,'start')
 const second=await auctionOrder(people)
 for(const q of second){await ready(q);await act(q,'pass')}
 await until(second[0],'buy');await ready(second[0])
 await second[0].reload();await until(second[0],'buy');await ready(second[0])
 assert.deepEqual((await frame(second[0]).locator('#players .person .money').allTextContents()).map(Number),[30,30,30])
 console.log('multiplayer OK')
}
// Fill a three-seat or four-seat barge through client actions and follow it after rolling.
async function pieces(four=false){
 const a=await add(1366,820,root)
 await a.fill('#nick','阿林')
 await click(a,'create');await click(a,'invite')
 const url=await a.inputValue('#link')
 await click(a,'hide')
 const b=await add(390,844,url),c=await add(320,640,url),d=await add(768,1024,url)
 const extra=four?await add(430,932,url):null
 const guests=[[b,'南星'],[c,'云帆']]
 if(four)guests.push([extra,'星桥'])
 const laneId=four?2:0,ship='#craft'+laneId,stem=four?'four-seat':'loaded'
 for(const [p,nick] of guests){
  await p.fill('#nick',nick);await click(p,'face');if(p===c||p===extra)await click(p,'face');if(p===extra)await click(p,'face');await click(p,'join')
  await p.locator('.people').getByText('已入座',{exact:true}).first().waitFor()
 }
 await click(d,'watch');await d.locator('.people').waitFor()
 await a.locator('.people>div').nth(guests.length).waitFor()
 await a.locator('.people').getByText('已入座',{exact:true}).nth(guests.length-1).waitFor()
 await click(a,'start')
 for(const q of await auctionOrder([a,...guests.map(([p])=>p)])){
   await ready(q);await act(q,q===a?'offer':'pass')
 }
 await until(a,'buy');await act(a,'skipBuy')
 await until(a,'plan')
 const other=four?0:2
 for(let i=0;i<2;i++){
  await act(a,'start:'+laneId+':+')
  await act(a,'start:'+other+':-')
 }
 assert.deepEqual(await frame(a).locator('#craft2 .seat-fee').allTextContents(),['3','4','5','5'])
 await act(a,'plan')
 const placements=four?[[a,2],[b,2],[c,2],[extra,2]]:[[a,0],[b,0],[c,0],[a,1],[b,1],[c,2]]
 for(const [p,lane] of placements){
  await ready(p);await until(p,'place')
  await act(p,'lane:'+lane)
  if(p===extra){
   assert.equal(await frame(p).locator('#craft2 .pawn').count(),3)
   assert.match(await frame(p).locator('#action').innerText(),/每个帮手可分 9 金，上船后满员/)
   await shot(p,'fourth-seat-offer')
  }
  await act(p,'send')
 }
 await until(a,'roll');await act(a,'roll');await until(a,'place')
 await a.waitForTimeout(660)
 for(const p of [a,...guests.map(([q])=>q),d]){
  const f=frame(p)
  await until(p,'place')
  assert.equal(await f.locator('.die').count(),3)
  assert.equal(await f.locator(ship+' .seat-fee').count(),0)
  for(let i=0;i<=guests.length;i++)assert.equal(await f.locator(ship+' .token-'+i).count(),1)
  if(four)assert.deepEqual((await f.locator('#players .person .money').allTextContents()).map(Number),[26,26,25,25])
  assert.equal(await f.locator('.portfolio').count(),p===d?0:1)
 }
 assert.equal(await frame(a).locator('.reserves .pawn').count(),four?8:6)
 for(const p of [a,b]){
  const overflow=await frame(p).locator('#table').evaluate(el=>el.offsetHeight-innerHeight)
  assert(overflow<=1,'loaded page overflow '+overflow)
 }
 await shot(a,stem);await shot(b,stem+'-phone')
 await act(d,'lane:'+laneId)
 for(const name of ['阿林',...guests.map(([,nick])=>nick)])await frame(d).locator('.roll-call').getByText(name).waitFor()
 await act(d,'close');await act(d,'wallet')
 assert.equal(await frame(d).locator('.certs,.portfolio').count(),0)
 await act(d,'close')
 for(const [width,height] of [[320,640],[360,740],[390,844],[430,932],[768,1024],[667,375],[844,390],[1024,768],[1366,768],[1920,1080]]){
  await c.setViewportSize({width,height});await c.waitForTimeout(150)
  const issues=await frame(c).locator('#table').evaluate(el=>{
   const failures=[]
   const check=(ok,info)=>{if(!ok)failures.push(info)}
   for(const lane of el.querySelectorAll('.lane')){
    const rect=selector=>lane.querySelector(selector).getBoundingClientRect()
    const r=rect('.route'),h=rect('.barge'),m=rect('.manifest'),t=rect('.current .tick')
    check(h.x>=r.x-1&&h.y>=r.y-1&&h.right<=r.right+1&&h.bottom<=r.bottom+1,'hull')
    check(h.left>=t.right||h.bottom<=t.top,'tick')
    const slots=Array.from(lane.querySelectorAll('.crew .pawn,.crew .seat-fee'),x=>x.getBoundingClientRect())
    for(const [i,q] of slots.entries()){
     check(q.x>=h.x&&q.y>=h.y&&q.right<=h.right&&q.bottom<=h.bottom,'socket '+i)
     const prev=slots[i-1]||m
     check(q.x>=prev.right-0.5||q.y>=prev.bottom-0.5,'overlap '+i)
    }
    const item=lane.querySelector('.manifest')
    check(item.scrollWidth<=item.clientWidth+2&&item.scrollHeight<=item.clientHeight+2,'cargo')
   }
   check(el.offsetHeight<=innerHeight+1,'scroll')
   return failures
  })
  if([320,667].includes(width))await shot(c,stem+'-'+width)
  assert.deepEqual(issues,[],width+' '+issues.join(','))
  if(four)await checkBow(frame(c).locator('#table'),width,height)
 }
 console.log(stem+' OK')
}

const selectShare=p=>frame(p).locator('[data-cmd^="pledge:"][data-cmd$=":+"]:enabled').last().click()
async function finance(){
 const a=await add(1366,820,root)
 await a.fill('#nick','阿林');await click(a,'create');await click(a,'invite')
 const link=await a.inputValue('#link')
 await click(a,'hide')
 const seats=[a]
 for(const name of ['南星','云帆']){
  const p=await add(390,844,link)
  await p.fill('#nick',name);await click(p,'join');seats.push(p)
  await a.locator('.people>div').nth(seats.length-1).waitFor()
 }
 await click(a,'start')
 const [p,b,c]=await auctionOrder(seats),seat=seats.indexOf(p)+1
 await p.setViewportSize({width:320,height:640})
 await ready(p)
 await frame(p).locator('#action').evaluate(el=>{
  for(let n=1;n<30;n++)el.querySelector('[data-cmd="bid:+"]').click()
 })
 await act(p,'offer')
 for(const q of [b,c]){await ready(q);await act(q,'pass')}
 await until(p,'buy');await act(p,'buy:0');await act(p,'purchase')
 assert(await button(p,'confirmPay').isDisabled())
 await selectShare(p);await shot(p,'pledge-buy')
 assert(await frame(p).locator('#modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 await act(p,'close');await checkShares(p,seat,2)
 await act(p,'purchase');assert(await button(p,'confirmPay').isDisabled())
 await selectShare(p);await act(p,'confirmPay')
 await until(p,'plan');await checkShares(b,seat,3,1)
 await act(p,'plan');await until(p,'place')
 await act(p,'tab:roles');await act(p,'job:pirate');await act(p,'send')
 for(const q of [b,c]){
  await ready(q);await act(q,'stop')
  await frame(q).getByText(/剩下的 4 个帮手/).waitFor()
  await act(q,'send')
 }
 await ready(p);await act(p,'tab:berths');await act(p,'job:dock0');await act(p,'send')
 await selectShare(p);await shot(p,'pledge-place')
 await act(p,'close');await checkShares(p,seat,3,1)
 await act(p,'send');await selectShare(p);await act(p,'confirmPay')
 await until(p,'roll');await checkShares(c,seat,3,2)
 assert.equal(Number(await button(p,'user:'+seat).locator('.funds .money').textContent()),10)
 console.log('buy, place, cancel, choose collateral and pass OK')
}
async function auction(){
 const host=await add(1366,820,root)
 await host.fill('#nick','白帆');await click(host,'create')
 await click(host,'invite')
 const url=await host.inputValue('#link')
 await click(host,'hide')
 const mobile=await add(390,844,url)
 await mobile.fill('#nick','青帆');await click(mobile,'join')
 await host.locator('.people>div').nth(1).waitFor()
 for(let seat=3;seat<=5;seat++){
   await host.locator('[data-op="bot"][data-seat="'+seat+'"]').click()
   await host.locator('.people>div').nth(seat-1).waitFor()
 }
 await click(host,'start')
 await until(mobile,'auction')
 const firstHuman=await Promise.race([host,mobile].map(async p=>{await ready(p);return p}))
 if(firstHuman===host)await act(host,'offer')
 await ready(mobile)
 await act(mobile,'wallet');await financeButton(mobile,'loan').click()
 await frame(mobile).locator('#players .person').nth(1).getByText('42').waitFor()
 await frame(mobile).locator('#action').evaluate(el=>{
   for(let i=1;i<54;i++)el.querySelector('[data-cmd="bid:+"]').click()
 })
 assert.equal(await frame(mobile).locator('.stepper b').innerText(),'54')
 await act(mobile,'offer')
 await shot(mobile,'bid-confirm')
 await act(mobile,'close');await checkShares(mobile,2,2,1)
 await act(mobile,'offer');await act(mobile,'confirmPay')
 await ready(host)
 await mobile.reload();await until(mobile,'auction')
 await act(mobile,'wallet')
 assert.equal(await financeButton(mobile,'redeem').count(),0)
 await shot(mobile,'reserved')
 await frame(mobile).getByText(/需要保留 54 金/).waitFor()
 await act(mobile,'close')
 await act(host,'pass');await until(mobile,'payBid');await checkShares(host,2,2,1)
 await selectShare(mobile);await mobile.reload();await until(mobile,'payBid')
 assert(await button(mobile,'confirmPay').isDisabled())
 await act(mobile,'close');await act(mobile,'pay');await selectShare(mobile)
 await shot(mobile,'bid-payment');await act(mobile,'confirmPay')
 await until(mobile,'buy');await ready(mobile)
 await frame(mobile).locator('#players .person').nth(1).getByText('0',{exact:true}).waitFor()
 await frame(mobile).locator('#stocks').getByText('抵押 2 股').waitFor({state:'attached'})
 await act(mobile,'skipBuy');await until(host,'plan')
 console.log('five seats, random first, max bid reserved on reconnect, final pass OK')
}
async function solo(){
 const p=await add(1280,800,root)
 await click(p,'solo');await until(p,'auction')
 await act(p,'offer')
 await p.waitForTimeout(2100)
 await shot(p,'practice')
 await act(p,'back');await click(p,'enter')
 await frame(p).locator('#table[data-phase]').waitFor()
 console.log('practice OK')
}
try{
 await once(srv.stdout,'data')
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
 if(process.argv.includes('--auction'))await auction()
 else if(process.argv.includes('--finance'))await finance()
 else if(process.argv.includes('--layout'))await layout()
 else if(process.argv.includes('--pieces'))await pieces()
 else if(process.argv.includes('--four'))await pieces(true)
 else {await full();await solo()}
 assert.deepEqual(errors,[])
} catch(e){for(let i=0;i<pages.length;i++)await shot(pages[i],'failure'+i).catch(()=>{});console.log(errors);throw e}
finally{await browser?.close();srv.kill()}
