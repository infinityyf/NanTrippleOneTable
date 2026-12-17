// Measure the built iframe and SDK via the loopback host. Instrumentation is test-only.
import { launch } from './browser.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { writeFileSync,mkdirSync } from 'node:fs'
const port=24916
const fixture=spawn(process.execPath,['preview.js'],{windowsHide:true,env:{...process.env,PREVIEW_PORT:String(port)},stdio:['ignore','pipe','inherit','ipc']})
const report=[],errors=[],frames=[]
fixture.on('message',m=>frames.push(m))
let browser
const stats=xs=>{
  const sorted=xs.slice().sort((a,b)=>a-b)
  const percentile=f=>Math.round(sorted[Math.ceil(f*sorted.length)-1]*10)/10
  return {samples:xs.length,p50:percentile(.5),p95:percentile(.95),max:percentile(1),over100:xs.filter(t=>t>100).length}
}
function probe({seat,slow}){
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
  const data=window.metrics={draw:[],fps:[],interval:[],latency:[],samples:[],late:0}
  const draw=CanvasRenderingContext2D.prototype.drawImage
  let painted=0
  CanvasRenderingContext2D.prototype.drawImage=function(...args){
    if(previous && this.canvas.id==='field'){
      const now=performance.now()
      if(painted)data.draw.push(now-painted)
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
      if(!previous)previous=-1
      if(lastTime)data.interval.push(now-lastTime)
      lastTime=now
      data.samples.push([w,JSON.stringify(s)])
      if(waiting&&p.shot>shot){
        data.latency.push(now-waiting)
        waiting=0
      }
      if(waiting&&now-waiting>1600){throw new Error('input not acknowledged by seat '+seat)}
      if(!waiting&&p.hook==='aim'&&now>=due&&s.left>47500){
        due=now+350+seat*57
        requestAnimationFrame(()=>{
          const button=document.querySelector('#drop')
          if(!button.disabled && button.getClientRects().length){
            shot=p.shot;waiting=performance.now();button.click()
          }
        })
      }
    })
  })
}
try{
  await once(fixture.stdout,'data')
  browser=await launch()
  const pages=await Promise.all([1,2,3,4,5].map(async seat=>{
    const page=await browser.newPage({viewport:{width:980,height:700}})
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(probe,{seat,slow:seat===5})
    await page.goto('http://127.0.0.1:'+port+'/?players=5&seat='+seat)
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
  await pages[0].page.waitForTimeout(14200)
  const same=new Map(),seen=new Map()
  for(const [i,{page}] of pages.entries()){
    const result=await page.frames().find(f=>f!==page.mainFrame()).evaluate(()=>window.metrics)
    const {samples,fps,interval,latency,late}=result
    for(const [w,s] of samples){
      if(same.has(w))assert.equal(s===same.get(w),true,'divergence at '+w)
      else same.set(w,s)
      seen.set(w,(seen.get(w)||0)+1)
    }
    const entry={seat:i+1,impaired:i===4,drawMs:stats(result.draw),snapshotMs:stats(interval),clickToShotMs:stats(latency),late}
    report.push(entry);console.log(JSON.stringify(entry))
    assert(samples.length>60 && fps.length>60)
  }
  const host={tick:stats(frames.slice(1).map(({start},i)=>start-frames[i].start)),worker:stats(frames.map(f=>f.worker)),broadcast:stats(frames.map(f=>f.push))}
  console.log({host})
  const common=[...seen.values()].filter(n=>n===5).length
  assert(common>=50)
  assert.deepEqual(errors,[])
  assert(report.every(r=>r.clickToShotMs.samples>=2))
  console.log({common,mismatches:0})
  mkdirSync('output',{recursive:true})
  writeFileSync('output/network.json',JSON.stringify({report,host,common,mismatches:0},null,2))
}finally{
  if(browser)await browser.close()
  fixture.kill()
}
