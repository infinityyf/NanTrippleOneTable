import {chromium} from 'playwright'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const url='http://127.0.0.1:'+Number(process.env.PORT||36636)+'/'
const folder='output/playwright'
mkdirSync(folder,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})
const ctx=await browser.newContext({viewport:{width:1440,height:900}})
const errors=[],checks=[],media=new Set()
const record=(s)=>{checks.push(s);console.log(s)}
const tab=async address=>{
  const page=await ctx.newPage()
  page.setDefaultTimeout(8500)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{
    if(r.status()>=400)errors.push(r.status()+' '+r.url())
    if(r.url().includes('/assets/v1/'))media.add(r.url())
  })
  await page.goto(address)
  return page
}
const f=p=>p.frameLocator('iframe')
const op=(p,k)=>f(p).locator('[data-op="'+k+'"]').last()
const click=(p,k)=>op(p,k).click()
const action=p=>f(p).locator('.toolbar .context strong')
const ready=p=>action(p).filter({hasText:'你的回合'}).waitFor()
const view=p=>action(p).waitFor()
async function capture(p,name){
  await f(p).locator('body').evaluate(async b=>Promise.all([...b.querySelectorAll('img')].map(img=>img.decode())))
  await p.screenshot({path:folder+'/'+name+'.png',animations:'disabled'})
}
const openSeat=async(p,seat)=>{
  const link=p.locator('#links a').filter({hasText:seat?seat+' 号席':'旁观入口'})
  const u=await link.getAttribute('href')
  const q=await tab(new URL(u,url).href)
  await view(q)
  return q
}
async function create(p,n,solo=false){
  await p.locator('#room').click()
  await p.selectOption('select',String(n))
  const old=p.url()
  await p.click(solo?'#solo':'#group')
  await p.waitForURL(u=>u.href!==old)
  if(solo)await ready(p)
  else await p.locator('#links a').first().waitFor()
}
async function checkLayout(p,width,height){
  await p.setViewportSize({width,height})
  const info=await f(p).locator('body').evaluate(b=>{
    const issues=[...b.querySelectorAll('.toolbar,.row,.player,.balance,.cost,.bar,.trays,.ledger,.people-cards,.deck,.market,.need')].filter(x=>x.scrollWidth>x.clientWidth+3)
    const [brand,round,nav]=['.brand','.round','header nav'].map(sel=>b.querySelector(sel).getBoundingClientRect())
    if(brand.right>round.left||round.right>nav.left)issues.push(b.querySelector('.round'))
    return {overflow:issues.map(x=>x.className),width:b.clientWidth,scroll:b.scrollWidth}
  })
  assert.equal(info.width,info.scroll)
  assert.deepEqual(info.overflow,[])
  record('layout '+width+'x'+height)
}
let p
try{
  p=await tab(url)
  await ready(p)
  for(const [w,h] of [[1440,900],[1280,720],[1024,768],[768,1024],[320,640],[361,780],[390,844]]){
    await checkLayout(p,w,h)
    if(w===1440)await capture(p,'desktop')
    if(w===390)await capture(p,'phone')
  }
  await click(p,'profile:1')
  assert.match(await f(p).locator('dialog').innerText(),/头像编号 0/)
  assert.match(await f(p).locator('dialog code').innerText(),/^LOCAL-/)
  await capture(p,'identity')
  await click(p,'close')
  const rows=f(p).locator('.market')
  assert.deepEqual(await rows.evaluateAll(r=>r.map(x=>[x.dataset.level,x.querySelectorAll('.painting').length])),[['2',4],['1',4],['0',4]])
  assert.equal(await f(p).locator('.person').count(),4)
  for(const k of [2,1,0]){
    await click(p,'deck:'+k)
    assert.ok(await op(p,'draw:'+k).isEnabled())
    await click(p,'close')
  }
  record('three markets, 12 face-up cards and three independent decks')
  await click(p,'token:0')
  await click(p,'token:1')
  await click(p,'token:1')
  assert.equal(await op(p,'token:1').getAttribute('aria-pressed'),'true')
  assert.ok(await op(p,'take').isDisabled())
  await click(p,'remove:1')
  await click(p,'token:0')
  assert.ok(await op(p,'take').isEnabled())
  await capture(p,'select')
  await click(p,'clear')
  await click(p,'trade')
  await click(p,'inc:3');await click(p,'inc:2')
  assert.ok(await op(p,'take').isDisabled())
  await click(p,'inc:1')
  assert.ok(await op(p,'take').isEnabled())
  await click(p,'clear')
  await click(p,'deck:2')
  await capture(p,'draw-preview')
  await click(p,'draw:2')
  await f(p).locator('.hand .mini').waitFor()
  const hidden=await f(p).locator('.hand .mini').getAttribute('data-card')
  await p.reload();await ready(p)
  assert.equal(await f(p).locator('.hand .mini').getAttribute('data-card'),hidden)
  await ctx.setOffline(true)
  try{
    await action(p).filter({hasText:'连接中断'}).waitFor()
    assert.ok(await op(p,'token:2').isDisabled())
  }finally{await ctx.setOffline(false)}
  await ready(p)
  record('avatar 0, ID, cancel, blind draw, refresh, offline and recovery')
  await create(p,2)
  const other=await openSeat(p,3),visitor=await openSeat(p,null)
  await p.click('#resume')
  await ready(p)
  assert.ok(await op(visitor,'token:2').isDisabled())
  const copy=await tab(p.url())
  await ready(copy)
  await p.locator('#claim').waitFor()
  assert.ok(await op(p,'token:1').isDisabled())
  await p.click('#claim');await ready(p);await copy.close()
  record('two seats 1/3, spectator, controller handoff')
  for(const q of [other,visitor])await f(q).locator('body').evaluate(body=>{
    new MutationObserver(records=>{
      if(records.some(r=>[...r.addedNodes].some(n=>n.matches?.('.reveal'))))body.dataset.sawFace='yes'
    }).observe(body,{childList:true})
  })
  await click(p,'deck:0');await click(p,'draw:0')
  await ready(other)
  const secret=await f(p).locator('.hand .mini').getAttribute('data-card')
  for(const q of [other,visitor]){
    await f(q).locator('[data-seat="1"] small').filter({hasText:'预留 1'}).waitFor()
    assert.equal(await f(q).locator('[data-card="'+secret+'"]').count(),0)
    assert.equal(await f(q).locator('body').getAttribute('data-saw-face'),null)
    await click(q,'history')
    assert.match(await f(q).locator('dialog').innerText(),/暗抽 Ⅰ牌堆/)
    await click(q,'close')
  }
  record('blind draw and face animation protected on both remote views')
  const first=f(other).locator('.market .painting').first()
  const original=await first.getAttribute('data-card')
  await first.click()
  assert.ok(await op(other,'pay:'+original).isDisabled())
  await capture(other,'insufficient')
  await click(other,'reserve:'+original)
  await ready(p)
  assert.notEqual(await first.getAttribute('data-card'),original)
  for(const q of [p,other])assert.match(await f(q).locator('.self .balance.c5 span').first().innerText(),/1/)
  for(const q of [p,other]){
    assert.equal(await f(q).locator('.self .balance b:empty').count(),6)
    assert.equal(await f(q).locator('.self .gain').count(),0)
  }
  record('reserve, refill and gold never add permanent gems')
  const take=async(q,indices)=>{
    for(const i of indices)await click(q,'token:'+i)
    await click(q,'take')
  }
  for(const ids of [[0,1,2],[2,3,4],[0,1,3],[1,3,4],[0,2,4],[0,1,2]]){
    const who=await action(p).innerText()
    const current=who==='你的回合'?p:other
    await ready(current)
    await take(current,ids)
    await ready(current===p?other:p)
  }
  await ready(p)
  await click(p,'deck:0')
  await click(p,'draw:0')
  await op(p,'give:5').waitFor()
  assert.ok(await op(p,'commit').isDisabled())
  await click(p,'give:5');await click(p,'keep:5')
  await click(p,'give:0')
  await capture(p,'exchange')
  await click(p,'commit')
  await ready(other)
  assert.equal(await f(p).locator('.hand .mini').count(),2)
  assert.match(await f(p).locator('.self .balance.c5 span').first().innerText(),/2/)
  record('full wallet allows returning a color or the newly received gold')
  const buy=f(other).locator('.market .painting.afford').first()
  assert.ok(await buy.count())
  const c=await buy.getAttribute('data-card')
  const color=await buy.evaluate(n=>n.classList[1])
  const self=f(other).locator('.self')
  const earned=self.locator('.balance.'+color)
  await buy.click()
  await capture(other,'payment')
  await other.setViewportSize({width:390,height:844})
  await visitor.emulateMedia({reducedMotion:'reduce'})
  const height=await self.evaluate(x=>x.offsetHeight)
  await click(other,'pay:'+c)
  await earned.locator('.gain').waitFor()
  assert.equal(await earned.locator('.gain').textContent(),'+1')
  assert.equal(await earned.locator('.gain span').getAttribute('data-from'),'')
  assert.equal(await self.locator('.balance b:empty').count(),5)
  assert.equal(await self.locator('.c5 b').textContent(),'')
  assert.equal(await self.evaluate(x=>x.offsetHeight),height)
  await ready(p)
  await self.evaluate(n=>Promise.allSettled(n.getAnimations({subtree:true}).map(a=>a.finished)))
  await capture(other,'gem-phone')
  const seen=f(visitor).locator('[data-seat="3"] .balance.'+color)
  await seen.locator('.gain').waitFor()
  assert.equal(await seen.locator('.gain').textContent(),'+1')
  assert.equal(await f(visitor).locator('.earned').count(),0)
  record('spectator receives purchase without motion when reduced motion is enabled')
  const held=await self.locator('.held-count').allTextContents()
  for(const width of [320,360,375,390,430,768,1440]){
    await checkLayout(other,width,844)
    await self.screenshot({path:folder+'/ledger-'+width+'.png'})
  }
  await click(other,'profile:3')
  assert.match(await f(other).locator('dialog').innerText(),/永久宝石[\s\S]*\+1/)
  await click(other,'close')
  await other.reload();await view(other)
  assert.equal(await earned.locator('.gain').textContent(),'+1')
  assert.equal(await self.locator('.earned').count(),0)
  assert.deepEqual(await self.locator('.held-count').allTextContents(),held)
  record('permanent +1 in purchased color, steady height, no replay on reload')
  await create(p,4,true)
  assert.equal(await f(p).locator('.person').count(),5)
  for(const [w,h] of [[320,730],[375,820],[970,712],[1280,720],[1440,900]]){
    await checkLayout(p,w,h)
    const hit=await f(p).locator('.market .bonus').first().evaluate(el=>{
      const r=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    })
    assert.ok(hit,'bonus covered at '+w)
  }
  await capture(p,'four')
  await p.setViewportSize({width:390,height:844})
  await capture(p,'four-phone')
  await p.setViewportSize({width:320,height:730})
  await capture(p,'compact')
  assert.deepEqual(errors,[])
  writeFileSync(folder+'/report.json',JSON.stringify({checks,errors,media:media.size},null,2))
}catch(e){if(p)await p.screenshot({path:folder+'/browser-failure.png'});throw e}
finally{await browser.close()}
