// Browser-only probes. The game always talks through its bundled SDK.
// --platform-115 is exclusively for the disposable, operator-provisioned lab.
import {chromium} from 'playwright-core'
import {mkdirSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'

const args=process.argv.slice(2), live=args.includes('--platform'),real=live||args.includes('--platform-115')
const n=args.includes('--four')?4:2, weak=args.includes('--weak'), lane=args.includes('--lane')
const origin='http://127.0.0.1:'+(live?Number(process.env.TEST_PORT||(lane?15134:15136)):15124)
const all=(pages,f)=>Promise.all(pages.map(f))
const board=p=>p.frameLocator('iframe').locator('#board')
const button=(p,name)=>p.frameLocator('iframe').getByRole('button',{name,exact:true})
const percentile=(a,q)=>a.length?Math.round([...a].sort((x,y)=>x-y)[Math.ceil(a.length*q)-1]):null
const stats=a=>({n:a.length,p50:percentile(a,.5),p95:percentile(a,.95)})
async function room(pages){
  assert(live||!lane,'Long lane is a worker fixture only')
  const api=async(i,path,data)=>{
    const request=pages[i].request
    const url=origin+'/api/v1/'+path
    const r=await (data?request.post(url,{headers:{Origin:origin},data}):request.get(url))
    const json=await r.json()
    if(!r.ok())throw Error(path+' '+json.error?.code+' '+json.error?.message)
    return json
  }
  const catalog=await api(0,'games/status')
  assert.equal(catalog.games.length,1)
  const game=catalog.games[0].game
  if(live){assert.equal(game.id,'tide-pop');assert.equal(game.realtime,1)}
  else assert.equal(catalog.games[0].game.bundleId,'6b34351f06efed0d13ba5dfe9e7d8a21')
  for(let i=0;i<n;i++)await api(i,'register',{login:'tp'+randomUUID().slice(0,8),name:'试跑'+i,password:randomUUID()})
  const {roomId}=await api(0,'rooms/create',{game:{id:'tide-pop',version:game.version}})
  const edit=async(i,what,data)=>api(i,'rooms/'+what,{roomId,revision:(await api(i,'state')).room.revision,...data})
  const {token}=await api(0,'rooms/invite',{roomId,uses:n-1})
  for(let i=1;i<n;i++){
    await api(i,'invites/accept',{token})
    await edit(i,'seat',{seat:i+1})
  }
  for(let i=0;i<n;i++)await edit(i,'ready',{ready:true})
  const {matchId}=await edit(0,'start',{})
  await all(pages,async p=>{
    await p.goto(origin+'/play/'+matchId)
    await p.waitForTimeout(550)
    const claim=p.getByRole('button',{name:/接管|取得控制/})
    if(await claim.count())await claim.first().click()
    if(args.includes('--inspect'))console.log(await p.locator('body').innerText(),p.frames().map(f=>f.url()))
  })
  return ()=>api(0,'matches/abort',{matchId})
}
function probe(){
  if(window===top)return
  const time=()=>Math.round(performance.now())
  const x=window.probe={events:[],acts:[],views:[],frames:[],errors:[]}
  for(const type of ['keydown','keyup','blur','focus'])addEventListener(type,e=>{
    if(!e.repeat)x.events.push({t:time(),type,key:e.code})
  },true)
  addEventListener('message',e=>{
    if(e.data?.type!=='nan.connect')return
    const port=e.ports[0],send=port.postMessage.bind(port)
    port.postMessage=msg=>{
      if(msg.method==='act'||msg.method==='input')x.acts.push({id:msg.id,t:time(),win:msg.body.window,a:msg.body.action})
      send(msg)
    }
    port.addEventListener('message',({data})=>{
      if(data.type==='reply'){
        const r=x.acts.find(a=>a.id===data.id)
        if(r){r.end=time();r.error=data.error?.code;r.ack=data.result?.window}
      }
      if(data.type==='view'){
        const v=data.view,s=v.data
        x.views.push({t:time(),win:v.window,tick:s.tick,seat:v.me.seat,control:v.canAct,
          positions:s.actors.map(a=>a.pos),hp:s.actors.map(a=>a.hp),bombs:s.bombs.map(b=>b.pos),ack:s.self?.seq,applied:s.self?.applied,edges:s.actors.map(a=>a.edge??null)})
      }
    })
  },true)
  const ctx=CanvasRenderingContext2D.prototype,draw=ctx.drawImage,clear=ctx.clearRect
  let last
  ctx.clearRect=function(...args){if(this.canvas.id==='board')last=null;return clear.apply(this,args)}
  ctx.drawImage=function(img,u,v,...rest){
    if(this.canvas.id==='board'&&img.width===32&&img.height===36){
      if(!last){last=[time(),u,v];x.frames.push(last)}
      else {last[1]=u;last[2]=v} // the local player is drawn last
    }
    return draw.call(this,img,u,v,...rest)
  }
}
// Inject ordered transport delays into the host only. One in 17 uplinks
// needs a retransmit, one in 23 snapshots is discarded entirely.
function emulate({weak,index}){
  if(window!==top)return
  window.timing={lost:0,retransmits:0,bytes:0,sent:0}
  const Native=WebSocket
  let up=0,down=0,k=index*3,j=0
  window.WebSocket=class extends Native{
    constructor(...args){super(...args);window.testSocket=this}
    send(msg){
      if(JSON.parse(msg).type!=='input')return super.send(msg)
      timing.sent++
      if(!weak)return super.send(msg)
      const i=k++,lost=i%17===9
      if(lost)timing.retransmits++
      const now=performance.now()
      up=Math.max(up,now+[55,94,32,67,44][i%5]+(lost?80:0))
      setTimeout(()=>{if(this.readyState===1)super.send(msg)},up-now)
    }
    set onmessage(fn){
      super.onmessage=e=>{
        timing.bytes+=new TextEncoder().encode(e.data).length
        if(!weak)return fn(e)
        if(JSON.parse(e.data).type==='snapshot'&&++j%23===0){timing.lost++;return}
        const now=performance.now()
        down=Math.max(down,now+28)
        setTimeout(()=>{if(this.readyState===1)fn(e)},down-now)
      }
    }
  }
}
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true})
  let bench,cleanup
  const pages=[],errors=[],network={acts:0,views:0,sync:0,dropped:0}
  try{
    for(let i=0;i<n;i++){
      const p=await browser.newPage({viewport:{width:1200,height:760}})
      p.setDefaultTimeout(5500)
      pages.push(p)
      await p.addInitScript(probe)
      if(live)await p.addInitScript(emulate,{weak,index:i})
      p.on('pageerror',e=>errors.push(e.message))
      p.on('websocket',ws=>ws.on('framereceived',()=>network.sync++))
      p.on('request',r=>{if(r.url().includes('/matches/view'))network.views++;if(r.url().includes('/matches/act'))network.acts++})
      if(weak){
        let index=i*3
        await p.route('**/matches/act**',async route=>{
          const k=index++
          const action=route.request().postDataJSON().action
          if(action.type!=='start'&&k%17===9){network.dropped++;return route.abort('failed')}
          await sleep([55,94,32,67,44][k%5])
          return route.continue()
        })
        await p.route('**/matches/view**',async route=>{
          await sleep(28)
          await route.continue()
        })
      }
    }
    if(args.includes('--inspect'))for(const p of pages)p.on('response',r=>{if(r.status()>399)console.log(new URL(r.url()).pathname,r.status())})
    if(real)cleanup=await room(pages)
    else {
      const {lab}=await import('./worker-lab.mjs')
      bench=await lab(n,lane,args.includes('--base'))
      await all(pages,(p,i)=>p.goto(bench.url+'/?seat='+(i+1)))
    }
    await button(pages[0],args.includes('--base')?'开始对战':'开始游戏').click()
    if(n===2&&!live&&(real||args.includes('--base')))await button(pages[0],'仅真人对战').click()
    await all(pages,async p=>{
      await board(p).evaluate(async()=>{
        const t=performance.now()
        while(!window.probe.views.some(v=>v.tick<0)||window.probe.views.at(-1).tick<0){
          if(performance.now()-t>7500)throw Error(JSON.stringify(window.probe.acts.slice(-4)))
          await new Promise(r=>setTimeout(r,15))
        }
      })
      await board(p).click()
    })
    const inward=['KeyD','KeyA','KeyA','KeyD'],outward=['KeyA','KeyD','KeyD','KeyA']
    const keys=(how,list)=>all(pages,(p,i)=>p.keyboard[how](list[i]))
    const hold=async(list,duration)=>{await keys('down',list);await sleep(duration);await keys('up',list)}
    await hold(inward,lane?2250:720)
    await sleep(930)
    await keys('down',outward);await sleep(300)
    await keys('down',inward);await sleep(45);await keys('up',outward)
    await sleep(540);await keys('up',inward)
    await sleep(720)
    for(let j=0;j<2;j++){
      await hold(outward,410)
      await sleep(80)
      await hold(inward,435)
      await sleep(520)
    }
    await keys('down',outward)
    await sleep(160)
    await all(pages,p=>p.keyboard.press('Space'))
    await sleep(250)
    await all(pages,p=>board(p).evaluate(()=>window.dispatchEvent(new Event('blur'))))
    await keys('up',outward)
    await sleep(1450)
    const traces=await all(pages,p=>board(p).evaluate(()=>window.probe))
    if(live){
      network.live=await all(pages,p=>p.evaluate(()=>timing))
      network.dropped=network.live.reduce((n,x)=>n+x.lost,0)
      await all(pages,p=>p.evaluate(()=>testSocket.close()))
      await sleep(1100)
      const back=await all(pages,p=>board(p).evaluate(()=>probe.views.at(-1)))
      assert(back.every((v,i)=>v.control&&v.tick>traces[i].views.at(-1).tick+5))
      network.reconnected=back.length
    }
    if(weak)assert(network.dropped>0)
    assert(network.acts>0)
    const summary=analyse(traces,lane)
    const tag=[live?'realtime':real?'platform115':args.includes('--base')?'worker115':'worker',n,weak?'weak':'local',lane?'lane':'island'].join('-')
    const result={tag,network,workers:bench?.report(),...summary,errors}
    console.log(JSON.stringify(result,null,2))
    mkdirSync('output/playwright',{recursive:true})
    writeFileSync('output/playwright/'+tag+'.json',JSON.stringify({result,traces}))
    assert.deepEqual(errors,[])
    assert(summary.agree)
    if(live){
      assert.equal(summary.unconfirmed,0)
      assert(!traces.some(t=>t.acts.some(a=>a.a.type==='pulse')))
      assert(traces.every(t=>t.acts.filter(a=>a.a.drop).length===1&&t.views.some(v=>v.bombs.length)))
      assert(traces.every(t=>t.acts.some(a=>a.a.brake&&a.t>=t.events.findLast(e=>e.type==='blur').t)))
    }
  }finally{
    await cleanup?.().catch(()=>{})
    await browser.close()
    await bench?.close()
  }
}
function analyse(traces,lane){
  const stable=[],drift=[],stopAck=[],stopApplied=[],applied=[],first=[],stops=[],acks=[],queue=[],requests=[],visible=[],segments=[],failures={}
  let total=0,unconfirmed=0,retries=0
  const finals=traces.map(x=>x.views.at(-1).positions)
  for(const x of traces){
    const actions=x.acts.filter(a=>!['pulse','start','map'].includes(a.a.type))
    for(const [i,a] of actions.entries()){
      const prev=actions[i-1]
      if(prev?.error&&a.a.dir===prev.a.dir&&!a.a.drop&&a.t-prev.t<1000&&
        !x.events.some(e=>e.t>prev.t&&e.t<a.t&&e.key?.startsWith('Key')))retries++
    }
    for(const a of x.acts){
      total++
      if(a.error)failures[a.error]=(failures[a.error]||0)+1
      if(a.ack)requests.push(a.end-a.t)
    }
    const events=x.events.filter(e=>(e.key?.startsWith('Key')||e.type==='blur')&&e.t>=x.events.find(y=>y.type==='keydown').t)
    for(const [i,e] of events.entries()){
      if(e.type==='blur'||e.type==='keyup'&&(i===4||events[i-1]?.type==='blur'))continue
      const stop=e.type==='keyup',dir=stop?0:e.key==='KeyA'?4:2
      const next=events.slice(i+1).find(k=>k.type==='keydown'||k.type==='keyup'&&k.key===e.key||k.type==='blur')
      const end=next?.t??e.t+1300
      const samples=x.frames.filter(f=>f[0]>=e.t&&f[0]<end)
      const before=x.frames.findLast(f=>f[0]<e.t)
      if(!before||!samples.length)continue
      const matches=actions.filter(a=>a.t>=e.t&&a.t<end&&a.a.dir===dir)
      if(matches.length)queue.push(matches[0].t-e.t)
      const ok=matches.find(a=>a.ack)
      if(ok){
        acks.push(ok.end-e.t)
        const view=x.views.find(v=>v.t>=ok.t&&v.win>=ok.ack&&(!ok.a.seq||v.ack>=ok.a.seq))
        if(view)visible.push(view.t-e.t)
        const used=x.views.find(v=>v.t>=ok.t&&ok.a.seq&&v.applied>=ok.a.seq)
        if(used)applied.push(used.t-e.t)
        if(stop){stopAck.push(ok.end-e.t);if(used)stopApplied.push(used.t-e.t)}
      }else unconfirmed++
      if(stop){
        if(end-e.t>500){
          const final=samples.at(-1)[1],last=samples.findLast(f=>f[1]!==final)
          stops.push(last?last[0]-e.t:0)
          const confirmed=samples[samples.findLastIndex(f=>f[1]!==final)+1]
          stable.push(confirmed[0]-e.t)
          drift.push(Math.max(...samples.map(f=>Math.abs(f[1]-before[1]))))
        }
        continue
      }
      const sign=dir===2?1:-1
      const moved=samples.find(f=>sign*(f[1]-before[1])>0)
      if(moved)first.push(moved[0]-e.t)
      if(i!==0&&i!==3)continue
      let prev=before[1],changed=e.t,longest=0,reverse=0
      for(const [t,x] of samples){
        if(prev===x)continue
        if((x-prev)*sign<0)reverse+=Math.abs(x-prev)
        if(changed!==e.t)longest=Math.max(longest,t-changed)
        changed=t;prev=x
      }
      segments.push({type:i?'reverse':'hold',px:(prev-before[1])*sign,gap:longest,back:reverse,
        tail:lane&&!i?end-changed:undefined})
    }
  }
  const endStates=traces.map(x=>{
    const {positions,edges,hp,bombs}=x.views.at(-1)
    return JSON.stringify({positions,edges,hp,bombs})
  })
  return {stable:stats(stable),drift:stats(drift),stopAck:stats(stopAck),stopApplied:stats(stopApplied),first:stats(first),stop:stats(stops),queue:stats(queue),act:stats(requests),ack:stats(acks),
    view:stats(visible),applied:stats(applied),unconfirmed,retries,total,failures,segments,finals,agree:new Set(endStates).size===1}
}
if(args.includes('--analyse')){
  const fs=await import('node:fs')
  for(const file of fs.readdirSync('output/playwright').filter(f=>/^(worker|platform|realtime).*-(island|lane).json$/.test(f))){
    const {result,traces}=JSON.parse(fs.readFileSync('output/playwright/'+file))
    console.log(file,JSON.stringify({...result,...analyse(traces,file.endsWith('lane.json'))}))
  }
}else await run()
