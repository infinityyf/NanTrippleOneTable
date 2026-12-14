import {chromium} from 'playwright'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',headless:true})
const folder='output/playwright'
mkdirSync(folder,{recursive:true})
const url='http://127.0.0.1:'+Number(process.env.PORT||36636)+'/'
const checks=[],failures=[]
const record=s=>{console.log(s);checks.push(s)}
const frame=p=>p.frameLocator('iframe')
const query=(p,sel)=>frame(p).locator(sel).first()
const op=(p,name)=>query(p,'[data-op="'+name+'"]')
const ready=p=>frame(p).locator('.toolbar strong').filter({hasText:'你的回合'}).waitFor()
async function point(loc){
  const r=await loc.boundingBox()
  assert.ok(r)
  return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
}
async function capture(p,name){
  await p.screenshot({path:folder+'/'+name+'.png'})
}
async function check(touch){
  const ctx=await browser.newContext({viewport:touch?{width:390,height:844}:{width:1440,height:900},hasTouch:touch})
  let p=await ctx.newPage()
  p.setDefaultTimeout(4500)
  p.on('pageerror',e=>failures.push(e.message))
  p.on('console',msg=>{if(msg.type()==='error')failures.push(msg.text())})
  const finger=await ctx.newCDPSession(p)
  const contact=(type,loc)=>finger.send('Input.dispatchTouchEvent',{type,touchPoints:loc?[{...loc,id:7}]:[]})
  const drag=async(a,b,live)=>{
    const start=await point(query(p,a)),target=await point(query(p,b))
    if(touch)await contact('touchStart',start)
    else{await p.mouse.move(start.x,start.y);await p.mouse.down()}
    for(let step=1;step<=10;step++){
      const x=Math.round(start.x+(target.x-start.x)*step/10),y=Math.round(start.y+(target.y-start.y)*step/10)
      if(touch)await contact('touchMove',{x,y})
      else await p.mouse.move(x,y)
    }
    await query(p,'.moving').waitFor()
    if(live)await live()
    if(touch)await contact('touchEnd')
    else await p.mouse.up()
    await query(p,'.moving').waitFor({state:'detached'})
  }
  try{
    await p.goto(url)
    await ready(p)
    const chip='.trays .token.c1 .piece'
    await drag(chip,'.market .painting')
    assert.equal(await op(p,'token:1').getAttribute('aria-pressed'),'false')
    await drag(chip,'.toolbar',async()=>{
      await query(p,'.toolbar.aim').waitFor()
      if(!touch)await capture(p,'drag')
    })
    await op(p,'remove:1').waitFor()
    assert.equal(await op(p,'token:1').getAttribute('aria-pressed'),'true')
    await drag('.minus','.bank')
    assert.equal(await op(p,'token:1').getAttribute('aria-pressed'),'false')
    await drag(chip,'.player.self')
    assert.ok(await op(p,'take').isDisabled())
    await op(p,'token:0').click();await op(p,'token:2').click()
    await op(p,'take').click()
    await frame(p).locator('.toolbar strong').filter({hasText:'等待行动'}).waitFor()
    await ready(p)
    assert.match(await query(p,'.self .balance.c1').innerText(),/1/)
    await op(p,'token:5').click()
    assert.match(await query(p,'dialog').innerText(),/黄金可以代替|黄金可以替代/)
    await op(p,'close').click()
    await drag('.market .painting .bonus','.hand')
    await query(p,'dialog [data-op^="reserve:"]').waitFor()
    await op(p,'close').click()
    assert.equal(await frame(p).locator('.hand .mini').count(),0)
    await drag('.market [data-op="deck:0"]','.hand',async()=>{
      await query(p,'.hand.aim').waitFor()
      if(touch)await capture(p,'touch-deck')
    })
    await op(p,'draw:0').click()
    await query(p,'.reveal .painting').waitFor()
    await query(p,'.reveal').evaluate(async el=>{
      const animations=el.getAnimations({subtree:true})
      if(animations.length!==3)throw Error('Missing reveal animation')
      for(const anim of animations){anim.pause();anim.currentTime=630}
      if(getComputedStyle(el.querySelector('.deck')).visibility!=='hidden')throw Error('Card back still visible')
      if(getComputedStyle(el.querySelector('.painting')).visibility!=='visible')throw Error('Front hidden')
      await Promise.all([...el.querySelectorAll('img')].map(img=>img.decode()))
    })
    const reserved=await query(p,'.hand .mini b').textContent()
    assert.equal(await query(p,'.reveal .painting b').textContent(),reserved)
    if(touch)await capture(p,'turnover')
    await query(p,'.reveal').evaluate(el=>el.getAnimations({subtree:true}).forEach(a=>a.play()))
    await query(p,'.reveal').waitFor({state:'detached'})
    record((touch?'Touch':'Mouse')+' verified drop outside, undo, collect, gold information, cancel reserve, private flip')
  }catch(e){await capture(p,touch?'touch-failure':'mouse-failure');throw e}
  finally{await ctx.close()}
}
try{
  await check(false)
  await check(true)
  assert.deepEqual(failures,[])
  writeFileSync(folder+'/touch.json',JSON.stringify({checks,failures},null,2))
}finally{await browser.close()}
