import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {launch} from './browser.mjs'
import {PIVOT} from '../mine.js'
import {fieldLayout} from '../scene.js'
const {pivot,depth}=fieldLayout()
const port=24932
const version=JSON.parse(readFileSync('dist/release.json')).manifest.version
const server=spawn(process.execPath,['preview.js'],{windowsHide:true,env:{...process.env,PREVIEW_PORT:String(port)},stdio:['ignore','pipe','inherit']})
let browser
const blocked=Number(process.env.GAP_MS||800)
assert([800,1600].includes(blocked))
function probe({blocked,ratio}){
  if(window.top===window)return
  const m=window.trace={lines:[],drops:0,sent:0,missing:0,confirmed:0}
  const proto=CanvasRenderingContext2D.prototype
  const move=proto.moveTo,line=proto.lineTo
  let y0=0,armed=false
  proto.moveTo=function(x,y){
    if(this.canvas.id==='field')y0=x===560 && y>0?y:0
    return move.apply(this,arguments)
  }
  proto.lineTo=function(x,y){
    if(y0 && this.canvas.id==='field'){
      const dy=(y-y0)*ratio/y0,dx=x-560
      y0=0
      const now=performance.now()
      if(armed && !m.sent && Math.atan2(dx,dy)>.215 && Math.atan2(dx,dy)<.31){
        m.sent=now
        document.querySelector('#drop').click()
      }else if(m.sent && dy>0 && now-m.sent<blocked){
        m.lines.push([now-m.sent,Math.hypot(dx,dy)])
      }
    }
    return line.apply(this,arguments)
  }
  window.addEventListener('message',e=>{
    if(e.data?.type!=='nan.connect')return
    const port=e.ports[0],post=port.postMessage
    port.postMessage=function(msg,...args){
      if(msg.method==='input' && msg.body.action.type==='drop')m.drops++
      return post.call(this,msg,...args)
    }
    port.addEventListener('message',e=>{
      if(e.data?.type!=='view')return
      const s=e.data.view.data
      if(s.status!=='dig')return
      armed=true
      if(m.sent && performance.now()-m.sent<blocked){
        m.missing++
        e.stopImmediatePropagation()
      }else if(m.sent && s.crew[0].shot>0 && !m.confirmed){
        m.confirmed=performance.now()-m.sent
      }
    })
  })
}
try{
  await once(server.stdout,'data')
  browser=await launch()
  const page=await browser.newPage({viewport:{width:1120,height:792}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(probe,{blocked,ratio:version==='1.3.1'?PIVOT:pivot/depth})
  await page.goto('http://127.0.0.1:'+port+'/?players=1&seat=1')
  const f=page.frameLocator('iframe')
  await f.locator('#start:enabled').click({timeout:6000})
  await f.locator('#drop[data-shot="1"]:enabled').waitFor({timeout:10000})
  const m=await page.frames().find(f=>f!==page.mainFrame()).evaluate(()=>window.trace)
  assert.deepEqual(errors,[])
  const samples=m.lines.filter(([t])=>t<800)
  let stationary=0,lastChange=0,previous=43,peak=0
  for(const [t,len] of samples){
    if(Math.abs(len-previous)>.1){lastChange=t;previous=len}
    stationary=Math.max(stationary,t-lastChange)
    peak=Math.max(peak,len)
  }
  const last=samples.at(-1)[1]
  const report={version,blockedMs:blocked,ignored:m.missing,drops:m.drops,confirmedMs:Math.round(m.confirmed),
    samples:samples.length,longestStillMs:Math.round(stationary),peakLength:Math.round(peak),lastLength:Math.round(last)}
  assert(m.drops===1 && m.missing>5 && m.confirmed>=blocked && samples.length>=20)
  if(version!=='1.3.1'){
    assert(stationary<50)
    assert(peak>500 && peak-last>60)
    if(blocked===1600){
      const at=t=>Math.round(m.lines.find(([ms])=>ms>=t)[1])
      report.reelingAt1050=at(1050)
      report.restAt1400=at(1400)
      assert(report.reelingAt1050>110 && report.restAt1400===43)
    }
  }
  console.log(report)
  mkdirSync('output',{recursive:true})
  writeFileSync('output/gap-'+version+(blocked===800?'':'-long')+'.json',JSON.stringify(report,null,2)+'\n')
}finally{
  await browser?.close()
  server.kill()
}
