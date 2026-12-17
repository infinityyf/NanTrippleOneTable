// Measure the built iframe and SDK via the loopback host. Instrumentation is test-only.
import { STAGE_MS } from '../mine.js'
import { fieldLayout } from '../scene.js'
const {pivot,depth}=fieldLayout()
import { launch } from './browser.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { writeFileSync,mkdirSync } from 'node:fs'
const port=24916
const count=Number(process.env.TEST_SEATS||6)
assert(count===5||count===6)
const bots=Number(process.env.TEST_BOTS||0),humans=count-bots
assert(Number.isInteger(bots)&&bots>=0&&humans>=2)
const fixture=spawn(process.execPath,['preview.js'],{windowsHide:true,env:{...process.env,PREVIEW_PORT:String(port)},stdio:['ignore','pipe','inherit','ipc']})
const report=[],errors=[],frames=[]
fixture.on('message',m=>frames.push(m))
let browser
const stats=(xs,bytes=false)=>{
  const sorted=xs.slice().sort((a,b)=>a-b)
  const percentile=f=>Math.round(sorted[Math.ceil(f*sorted.length)-1]*10)/10
  return {samples:xs.length,p50:percentile(.5),p95:percentile(.95),max:percentile(1),...(!bytes&&{over100:xs.filter(t=>t>100).length})}
}
function probe({seat,slow,ratio}){
  if(window===window.top){
    if(!slow)return
    const post=MessagePort.prototype.postMessage,send=window.fetch
    // A single impaired seat gets 45ms upstream delay, 45-75ms downstream
    // variation and every fifth digging snapshot omitted. Commands stay intact.
    window.fetch=async(...args)=>{
      if(args[1]?.body && JSON.parse(args[1].body).method==='input')
        await new Promise(r=>setTimeout(r,45))
      return send(...args)
    }
    MessagePort.prototype.postMessage=function(msg,...args){
      if(msg?.type!=='view'||msg.view?.data.status!=='dig')return post.call(this,msg,...args)
      if(msg.view.window%5===0)return
      setTimeout(()=>post.call(this,msg,...args),45+msg.view.window%4*10)
    }
    return
  }
  let previous=0,last=0,lastTime=0,waiting=0,shot=0,due=0
  const data=window.metrics={motion:[],aim:[],draw:[],stalls:[],fps:[],interval:[],latency:[],samples:[],late:0}
  const draw=CanvasRenderingContext2D.prototype.drawImage
  // Observe the actual rope segment drawn on the playing surface, not a UI flag.
  const proto=CanvasRenderingContext2D.prototype
  const move=proto.moveTo,line=proto.lineTo
  let pivotX,originY=0,angle,clickedAngle,pressed=0
  proto.moveTo=function(x,y){
    if(this.canvas.id==='field')originY=x===pivotX && y>0?y:0
    return move.apply(this,arguments)
  }
  proto.lineTo=function(x,y){
    if(originY && this.canvas.id==='field'){
      const dx=x-pivotX,dy=(y-originY)*ratio/originY
      originY=0
      const length=Math.hypot(dx,dy)
      if(length>=42.99 && dy>0){
        angle=Math.atan2(dx,dy)
        if(pressed && length>45){
          data.motion.push(performance.now()-pressed)
          pressed=0
        }
      }
    }
    return line.apply(this,arguments)
  }
  let painted=0
  CanvasRenderingContext2D.prototype.drawImage=function(...args){
    if(previous && this.canvas.id==='field'){
      const now=performance.now()
      if(painted){
        data.draw.push(now-painted)
        if(now-painted>100){
          const s=JSON.parse(data.samples.at(-1)[1])
          data.stalls.push({gapMs:Math.round(now-painted),phase:document.getElementById('game').className,leftMs:s.left,wave:s.wave})
        }
      }
      painted=now
    }
    return draw.apply(this,args)
  }
  function frame(t) {
    if(previous>0&&t>previous)data.fps.push(t-previous)
    if(previous!==0)previous=t
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  window.addEventListener('message',event=>{
    if(event.data?.type!=='nan.connect')return
    event.ports[0].addEventListener('message',({data:msg})=>{
      if(msg.type!=='view'||msg.view.data.status!=='dig')return
      const {data:s,window:w}=msg.view
      if(w<=last){data.late++;return}
      last=w
      const now=performance.now(),p=s.crew.find(x=>x.seat===seat)
      pivotX=p.x
      if(!previous)previous=-1
      if(lastTime)data.interval.push(now-lastTime)
      lastTime=now
      data.samples.push([w,JSON.stringify(s)])
      if(waiting&&p.shot>shot){
        data.latency.push(now-waiting)
        if(p.hook!=='aim' && Number.isFinite(clickedAngle))data.aim.push(Math.abs(p.angle-clickedAngle)*180/Math.PI)
        waiting=0
      }
      if(waiting&&now-waiting>1600){throw new Error('input not acknowledged by seat '+seat)}
      if(!waiting&&p.hook==='aim'&&now>=due&&s.left>1800){
        due=now+350+seat*57
        requestAnimationFrame(()=>{
          const button=document.querySelector('#drop')
          if(!button.disabled && button.getClientRects().length){
            shot=p.shot;clickedAngle=angle;pressed=waiting=performance.now();button.click()
          }
        })
      }
    })
  })
}
try{
  await once(fixture.stdout,'data')
  browser=await launch()
  const pages=await Promise.all(Array.from({length:humans},(_,i)=>i+1).map(async seat=>{
    const page=await browser.newPage({viewport:{width:980,height:700}})
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(probe,{seat,slow:seat===humans,ratio:pivot/depth})
    await page.goto('http://127.0.0.1:'+port+'/?players='+count+'&seat='+seat+'&bots='+bots)
    const frame=page.frameLocator('iframe')
    await frame.locator('#level').filter({hasText:'第'}).waitFor({timeout:9000})
    return {page,frame}
  }))
  const f=pages[0].frame
  await f.locator('#pick').click()
  await f.locator('#stage').fill('65')
  await f.locator('#accept').click()
  await f.locator('#level').filter({hasText:'65'}).waitFor()
  await f.locator('#start').click()
  await f.locator('.dig').waitFor()
  await Promise.all(pages.map(({frame})=>frame.locator('.shop').waitFor({timeout:STAGE_MS+7000})))
  const totals=await Promise.all(pages.map(({frame})=>frame.locator('#money').textContent()))
  assert(totals.every(v=>v===totals[0]))
  const same=new Map(),seen=new Map()
  for(const [i,{page}] of pages.entries()){
    const result=await page.frames().find(f=>f!==page.mainFrame()).evaluate(()=>window.metrics)
    const {samples,fps,interval,latency,late}=result
    for(const [w,s] of samples){
      if(same.has(w))assert.equal(s===same.get(w),true,'divergence at '+w)
      else same.set(w,s)
      seen.set(w,(seen.get(w)||0)+1)
    }
    const entry={seat:i+1,viewBytes:stats(samples.map(([,s])=>Buffer.byteLength(s)),true),impaired:i+1===humans,drawMs:stats(result.draw),stalls:result.stalls,snapshotMs:stats(interval),clickToMotionMs:stats(result.motion),aimErrorDeg:stats(result.aim,true),clickToShotMs:stats(latency),late}
    report.push(entry);console.log(JSON.stringify(entry))
    assert(samples.length>60 && fps.length>60)
  }
  const host={tick:stats(frames.slice(1).map(({start},i)=>start-frames[i].start)),worker:stats(frames.map(f=>f.worker)),broadcast:stats(frames.map(f=>f.push))}
  console.log({host})
  const common=[...seen.values()].filter(n=>n===humans).length
  const snapshots=[...same.values()].map(v=>JSON.parse(v))
  const waves=[...new Set(snapshots.map(s=>s.wave))].sort()
  const reached=snapshots.find(s=>s.crew.reduce((n,p)=>n+p.cash,0)>=s.target)
  assert(reached && snapshots.at(-1).left<500)
  assert.deepEqual(waves,[0,1,2,3])
  assert(common>=700)
  const ai=snapshots.at(-1).crew.filter(p=>p.bot)
  assert.equal(ai.length,bots)
  assert(ai.every(p=>p.shot>0 && p.earned>0))
  assert.deepEqual(errors,[])
  assert(report.every(r=>r.clickToShotMs.samples>=2))
  assert(report.every(r=>r.clickToMotionMs.samples>=r.clickToShotMs.samples-1))
  assert(report.at(-1).clickToMotionMs.p95<report.at(-1).clickToShotMs.p50)
  if(count===6){
    const last=pages.at(-1).frame
    await last.locator('#redress').click()
    await last.locator('#outfits [data-look="2"]').click()
    await f.locator('#crew .badge[data-seat="'+humans+'"][data-look="2"]').waitFor({state:'attached'})
    await Promise.all(pages.map(({frame})=>frame.locator('#ready').click()))
    await f.locator('.dig #leave:enabled').waitFor({timeout:STAGE_MS})
    assert(await pages.at(-1).frame.locator('#leave').isHidden())
    await pages[0].page.waitForTimeout(1100)
    assert(await f.locator('.dig #leave:enabled').isVisible())
    await f.locator('#leave').click()
    await Promise.all(pages.map(({frame})=>frame.locator('.shop').waitFor({timeout:3000})))
    await f.locator('#finish').click()
    await Promise.all(pages.map(({frame})=>frame.locator('.done').waitFor({timeout:3000})))
    const results=await Promise.all(pages.map(({frame})=>frame.locator('#scores tbody tr').evaluateAll(rows=>
      rows.map(row=>[row.dataset.seat,...[0,2,3,4].map(i=>row.cells[i].textContent)]))))
    assert.equal(results[0].length,6)
    for(const table of results)assert.deepEqual(table,results[0])
    console.log('Second stage: host early finish, shop and final six scores agree')
  }
  assert.deepEqual(errors,[])
  console.log({common,mismatches:0})
  mkdirSync('output',{recursive:true})
  writeFileSync(bots?'output/network-'+count+'-'+bots+'ai.json':count===6?'output/network.json':'output/network-5.json',JSON.stringify({report,host,common,mismatches:0,waves,atGoalMs:STAGE_MS-reached.left,final:totals[0]},null,2))
}finally{
  if(browser)await browser.close()
  fixture.kill()
}
