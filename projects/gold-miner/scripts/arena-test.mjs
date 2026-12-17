// Use the built worker and the real iframe transport. Only the test host's
// clock is scaled. Set MATCH_SPEED=1 to play all six rounds in real time.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,writeFileSync} from 'node:fs'
import {launch} from './browser.mjs'
const speed=Number(process.env.MATCH_SPEED||6)
assert([1,6].includes(speed))
const mode=process.env.MATCH_MODE||'trio'
const count={trio:6,duo:4,ffa:5}[mode]
assert(count)
const bots=Number(process.env.MATCH_BOTS||0),humans=count-bots
assert(Number.isInteger(bots) && bots>=0 && humans>0)
const prefix=bots?mode+'-'+bots+'ai-':mode==='trio'?'':mode+'-'
const port=bots?24968:speed===1?24962:24958
const clock='const base=Date.now(),t=performance.now();Date.now=()=>base+Math.floor((performance.now()-t)*'+speed+');await import("./preview.js")'
const server=spawn(process.execPath,['--input-type=module','-e',clock],{windowsHide:true,env:{...process.env,PREVIEW_PORT:String(port)},stdio:['ignore','pipe','inherit']})
let browser
const folder='output/playwright/'
mkdirSync(folder,{recursive:true})
const errors=[]
function trace(){
  if(window===window.top)return
  const m=window.traces={frames:[],shots:0,splashes:0}
  window.addEventListener('message',e=>{
    if(e.data?.type!=='nan.connect')return
    e.ports[0].addEventListener('message',event=>{
      if(event.data?.type!=='view')return
      const v=event.data.view,s=v.data
      if(s.status!=='dig')return
      const summary=[s.round,s.left,s.stage,s.ore,s.crew.map(p=>[p.seat,p.x,p.shot,p.cash,p.earned,p.load?.id])]
      m.frames.push([v.window,JSON.stringify(summary)])
      if(s.effects.some(e=>e.type==='splash'))m.splashes++
    })
  })
  setInterval(()=>{
    const b=document.querySelector('.dig #drop:enabled')
    if(b){b.click();m.shots++}
  },125)
}
async function open(n,seat,width=1050,height=650){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true})
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(trace)
  await page.goto('http://127.0.0.1:'+port+'/?players='+n+'&seat='+seat+'&bots='+bots)
  const f=page.frameLocator('iframe')
  const at=q=>f.locator(q)
  await at('#level').filter({hasText:'第'}).waitFor()
  return {page,at,shot:name=>page.screenshot({path:folder+'arena-'+prefix+name+'.png'})}
}
async function choose(host,key){
  await host.at('#mode').click()
  await host.at('[data-mode="'+key+'"]').click()
  await host.at('#game[data-versus="'+(key!=='coop')+'"] #start:enabled').waitFor()
}
try{
  await once(server.stdout,'data')
  browser=await launch()
  const seats=Array.from({length:humans},(_,i)=>i+1)
  const group=await Promise.all([...seats,0].map(i=>i===(humans>1?2:0)?open(count,i,390,844):open(count,i)))
  const [host,phone]=group,guest=group.at(-1)
  assert(await phone.at('#mode').isDisabled())
  assert.equal(await host.at('#crew [data-bot=true]').count(),bots)
  if(bots)await host.at('#crew [aria-label*="机器人"]').first().waitFor()
  assert(await guest.at('#start').isDisabled())
  await host.at('#mode').click()
  assert((await host.at('#format-count').textContent()).includes(bots+' 位 AI'))
  assert.equal(await host.at('[data-mode=duo]').isEnabled(),count===4)
  assert.equal(await host.at('[data-mode=trio]').isEnabled(),count===6)
  await host.shot('select')
  await host.at('#format-back').click()
  await choose(host,'ffa')
  await choose(host,'coop')
  await choose(host,mode)
  await phone.at('#mode').filter({hasText:{trio:'3v3',duo:'2v2',ffa:'自由混战'}[mode]}).waitFor()
  await phone.shot('phone-map')
  await host.at('#start').click()
  for(let r=1;r<=6;r++){
    await host.at('.dig #level').filter({hasText:r+'/6'}).waitFor({timeout:21000})
    assert(await host.at('#leave').isHidden())
    assert.equal(await host.at('#crew .badge[data-team="红"]').count(),mode==='ffa'?0:count/2)
    assert.equal(await guest.at('#crew .badge[data-team="蓝"]').count(),mode==='ffa'?0:count/2)
    const xs=await host.at('#crew>div').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().x))
    assert.equal(xs.indexOf(Math.min(...xs)),(count*2+1-r)%count)
    if(r===2)await host.shot('barrels')
    if(r===3||r===6){
      await host.at('#status').filter({hasText:'即将涨水'}).waitFor()
      await host.shot('warning')
      await host.at('#status').filter({hasText:'水下'}).waitFor()
      await host.page.waitForTimeout(2180/speed)
      await host.shot('tide')
      await phone.shot('phone-tide')
    }
    if(r===4)await guest.page.reload()
    if(r<6){
      await host.at('.shop #ready').waitFor({timeout:50000})
      assert(await host.at('#finish').isHidden())
      if(r===1){
        await host.shot('shop')
        if(await host.at('#buy-power').isEnabled())await host.at('#buy-power').click()
      }
      await Promise.all(group.slice(0,humans).map(({at})=>at('#ready').click()))
    }
  }
  await Promise.all(group.map(({at})=>at('.done #exit').waitFor({timeout:50000})))
  const verdicts=await Promise.all(group.map(({at})=>at('#done').innerText()))
  assert(verdicts.every(v=>v.includes('六轮总分')))
  for(const v of verdicts)assert.deepEqual(v.split('\n').filter(Boolean).slice(0,2),verdicts[0].split('\n').filter(Boolean).slice(0,2))
  await host.shot('final');await phone.shot('phone-final')
  const results=await Promise.all(group.map(({at})=>at('#scores tr[data-seat]').evaluateAll(rows=>
    rows.map(row=>[row.dataset.seat,...[0,2,3,4].map(i=>row.cells[i].textContent)]))))
  for(const scores of results)assert.deepEqual(scores,results[0])
  for(const [seat,,,earned] of results[0]){
    if(+seat>humans)assert(Number(earned.slice(1))>0)
  }
  const map=new Map(),counts=new Map(),shots=[]
  let splashes=0
  for(const {page} of (humans===1?group:group.slice(0,humans))){
    const m=await page.frames().find(f=>f!==page.mainFrame()).evaluate(()=>window.traces)
    if(page!==guest.page)shots.push(m.shots)
    splashes+=m.splashes
    for(const [w,s] of m.frames){
      if(map.has(w))assert.equal(map.get(w),s)
      map.set(w,s);counts.set(w,(counts.get(w)||0)+1)
    }
  }
  const common=[...counts.values()].filter(v=>v===Math.max(2,humans)).length
  assert(common>300 && shots.every(v=>v>10))
  assert.deepEqual(errors,[])
  const report={mode,bots,speed,shots,common,differences:0,splashes,verdict:verdicts[0].split('\n').filter(Boolean).slice(0,2),scores:results[0]}
  console.log(report)
  writeFileSync('output/arena-'+mode+'-'+(bots?bots+'ai-':'')+speed+'.json',JSON.stringify(report,null,2)+'\n')
}finally{
  await browser?.close()
  server.kill()
}
