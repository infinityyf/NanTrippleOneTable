import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync,writeFileSync } from 'node:fs'
import { launch } from './browser.mjs'
import { fieldLayout } from '../scene.js'
const port=24944
const server=spawn(process.execPath,['preview.js'],{windowsHide:true,env:{...process.env,PREVIEW_PORT:String(port)},stdio:['ignore','pipe','inherit']})
let browser
function observe(seat){
  if(window===window.top)return
  const m=window.trace={poses:[],bursts:[],inputs:0,ids:[],images:{}}
  const proto=CanvasRenderingContext2D.prototype
  const label=proto.fillText,stroke=proto.stroke
  function frame(c,name){
    if(!seat || m.images[name])return
    m.images[name]=true
    queueMicrotask(()=>{m.images[name]=c.canvas.toDataURL()})
  }
  proto.fillText=function(text,...args){
    if(text==='TNT' && this.canvas.id==='field'){
      const {e,f}=this.getTransform()
      m.poses.push([performance.now(),e,f])
      if(m.poses.length===5)frame(this,'windup')
      if(m.poses.length===19)frame(this,'flight')
    }
    return label.call(this,text,...args)
  }
  proto.stroke=function(...args){
    if(this.strokeStyle==='#ffcd59' && this.canvas.id==='field'){
      const {e,f}=this.getTransform()
      m.bursts.push([performance.now(),e,f])
      if(m.bursts.length===7)frame(this,'burst')
    }
    return stroke.apply(this,args)
  }
  window.addEventListener('message',e=>{
    if(e.data?.type!=='nan.connect')return
    const port=e.ports[0],post=port.postMessage
    port.postMessage=function(msg,...args){
      if(msg.method==='input' && msg.body.action.type==='blast')m.inputs++
      return post.call(this,msg,...args)
    }
    port.addEventListener('message',e=>{
      if(e.data?.type!=='view')return
      const s=e.data.view.data
      if(s.status!=='dig')return
      const p=s.crew[0]
      // Aim for the right-hand medium gold on the first board.
      if(seat && !p.shot && p.angle>1.105 && p.angle<1.18)
        requestAnimationFrame(()=>document.querySelector('#drop').click())
      for(const fx of s.effects)if(fx.toss && !m.ids.includes(fx.id))m.ids.push(fx.id)
      m.bombs=p.bombs
      m.cash=p.cash
    })
  })
}
try{
  await once(server.stdout,'data')
  browser=await launch()
  const errors=[]
  const views=[]
  for(const seat of [1,0]){
    const page=await browser.newPage({viewport:{width:1120,height:792},hasTouch:true})
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(observe,seat)
    await page.goto('http://127.0.0.1:'+port+'/?players=1&seat='+seat)
    const f=page.frameLocator('iframe')
    await f.locator('#level').filter({hasText:'第'}).waitFor({timeout:6000})
    views.push({page,f})
  }
  const {page,f}=views[0]
  await f.locator('#start').click()
  await f.locator('#blast:enabled').tap({timeout:10000})
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(1250)
  mkdirSync('output/playwright',{recursive:true})
  const report=[]
  for(const {page} of views){
    const m=await page.frames().find(f=>f!==page.mainFrame()).evaluate(()=>window.trace)
    for(const [name,data] of Object.entries(m.images))
      writeFileSync('output/playwright/tnt-'+name+'.png',Buffer.from(data.split(',')[1],'base64'))
    assert.equal(m.inputs,report.length?0:1)
    assert.equal(m.ids.length,1)
    assert.equal(m.cash,0)
    assert.equal(m.bombs,0)
    assert(m.poses.length>12 && m.bursts.length>6)
    // A spectator can first see the throw partway through the windup.
    // Compare the apex against the crank at rest in this 1120 x 680 field.
    const {pivot,room}=fieldLayout()
    const lift=pivot-26*room-Math.min(...m.poses.map(p=>p[2]))
    assert(lift>35,'arm lift '+lift)
    assert(m.poses.at(-1)[1]-m.poses[0][1]>230)
    assert(m.poses.at(-1)[0]<m.bursts[0][0])
    report.push({id:m.ids[0],inputs:m.inputs,lift:Math.round(lift),flightFrames:m.poses.length,burstFrames:m.bursts.length,
      impactMs:Math.round(m.bursts[0][0]-m.poses[0][0]),point:m.bursts[0].slice(1).map(Math.round)})
  }
  assert.equal(report[0].id,report[1].id)
  assert.deepEqual(report[0].point,report[1].point)
  assert.deepEqual(errors,[])
  console.log(report)
  writeFileSync('output/toss.json',JSON.stringify(report,null,2)+'\n')
}finally{
  await browser?.close()
  server.kill()
}
