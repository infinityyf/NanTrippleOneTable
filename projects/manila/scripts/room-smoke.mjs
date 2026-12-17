import {chromium} from 'playwright-core'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
const out='output/playwright/1.8.0'
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-proxy-server']})
const errors=[]
async function page(width,height){
 const p=await browser.newPage({viewport:{width,height},isMobile:width<=420,hasTouch:width<=420})
 p.setDefaultTimeout(6000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 return p
}
const click=(p,op)=>p.locator('[data-op="'+op+'"]').first().click()
const shot=(p,name)=>p.screenshot({path:out+'/'+name+'.png',fullPage:true})
try{
 const a=await page(1280,800)
 await a.goto('http://127.0.0.1:'+(process.env.PORT||30482)+'/')
 await a.locator('#nick').waitFor()
 await shot(a,'desktop')
 await a.fill('#nick','阿林')
 await click(a,'create')
 await click(a,'invite')
 const url=await a.inputValue('#link')
 await a.waitForFunction(()=>document.querySelector('.invite img')?.naturalWidth>0)
 await click(a,'hide')
 const b=await page(390,844),c=await page(980,720),d=await page(320,700)
 for(const [p,n] of [[b,'南星'],[c,'阿明'],[d,null]]){
   await p.goto(url)
   if(n){
    await p.fill('#nick',n)
    await click(p,'face')
    await click(p,'join')
   }else await click(p,'watch')
   await p.locator('.people').waitFor()
 }
 await a.locator('.people>div').nth(2).waitFor()
 assert.equal(await d.locator('[data-op=ready]').count(),0)
 assert.equal(await a.locator('.people .a0').count(),1)
 assert.equal(await b.locator('[data-op=ready]').count(),0)
 await a.locator('.people').getByText('已入座').nth(1).waitFor()
 const seat=await b.locator('.people>div').nth(1).locator('div>small').first().innerText()
 await b.reload()
 await b.locator('.people').waitFor()
 assert.equal(await b.locator('.people>div').nth(1).locator('div>small').first().innerText(),seat)
 await shot(b,'room-mobile')
 await click(b,'help')
 await b.getByText('停在第 13 格，会发生什么？').click()
 assert(await b.getByText('第三掷停在 13。',{exact:true}).isVisible())
 await b.locator('.guide details').evaluateAll(items=>items.forEach(el=>el.open=true))
 assert(await b.locator('#home-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 await b.getByText('第三掷停在 13。',{exact:true}).scrollIntoViewIfNeeded()
 await shot(b,'guide-mobile')
 await click(b,'hide')
 await b.context().setOffline(true)
 await b.locator('#network').waitFor()
 await b.context().setOffline(false)
 await b.locator('#network').waitFor({state:'hidden'})
 for(const p of [a,b,c,d]){
  const bounds=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth])
  assert(bounds[0]<=bounds[1],'room width '+bounds.join(' / '))
 }
 for(const p of [a,b,c]){
   await p.bringToFront()
   await p.waitForFunction(count=>document.querySelectorAll('.people>div').length===count,[3,2,1][[a,b,c].indexOf(p)])
   await click(p,'leave')
   await p.locator('#nick').waitFor()
 }
 assert.deepEqual(errors.filter(m=>!m.includes('ERR_INTERNET_DISCONNECTED')),[])
 console.log('OK: desktop, mobile, 3 seats + viewer, QR, refresh, offline, recovery, exits',url.split('#')[0])
} finally {console.log(errors);await browser.close()}
