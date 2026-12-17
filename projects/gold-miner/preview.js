// Loopback SDK test fixture only. None of these routes or host controls ship in release.json.
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {run} from './runtime.js'
import driver from './rules.js'
const packet=JSON.parse(readFileSync('dist/release.json'))
// Use the exact stream bundle for frame integration, alongside the regular setup/act adapter.
globalThis.nanInput={op:'stream'}
await import('data:text/javascript;base64,'+Buffer.from(packet.worker).toString('base64'))
const port=Number(process.env.PREVIEW_PORT||JSON.parse(readFileSync('preview.json')).port)
const host='http://127.0.0.1:'+port,gameURL='http://127.0.0.1:'+(port+1)
const games=new Map(),clients=new Set()
function create(n,count) {
  const seats=Array.from({length:n},(_,i)=>i+1)
  const bots=seats.slice(n-count)
  const match={id:randomUUID(),seats,bots,hostSeat:1,window:1,controls:new Map(),receipts:new Map(),inputs:[],
    active:false,players:seats.map(seat=>({seat,id:'local-'+seat,avatar:seat,
      ...(bots.includes(seat)?{name:'机器人 '+seat,bot:true}:{name:'矿工 '+seat})}))}
  match.result=run(driver,{op:'setup',seats,bots,hostSeat:1})
  games.set(n+'-'+count,match)
  return match
}
function view(g,seat,id) {
  const over=g.result.out.scores
  return {matchId:g.id,roomId:'preview',gameId:packet.manifest.id,version:packet.manifest.version,
    game:{...packet.manifest,realtime:1,bot:packet.contract.bot,minPlayers:packet.contract.min,maxPlayers:packet.contract.max},
    players:g.players,me:g.players[seat-1]||{seat:null,name:'观众',id:'guest',avatar:0},
    hostSeat:g.hostSeat,status:over?'finished':'active',window:g.window,
    canAct:!!seat && !over && g.controls.get(seat)===id,
    results:g.seats.map((seat,i)=>({seat,score:over?.[i]??null})),data:g.result.views[seat]}
}
function publish(g) {
  for(const client of clients)if(client.n===g.seats.length && client.count===g.bots.length && client.res.writableLength<65536) {
    client.res.write('data: '+JSON.stringify(view(g,client.seat,client.id))+'\n\n')
  }
}
function apply(g,input) {
  const batch={...input,seats:g.seats,hostSeat:g.hostSeat,state:g.result.state}
  const r=input.op==='frame'?globalThis.nanFrame(batch):run(driver,batch)
  if(r.error)throw r.error
  g.result=r
  g.window++
  if(r.out.running)g.active=true
  if(r.out.scores)g.active=false
}
setInterval(()=>{
  for(const g of games.values())if(g.active){
    const inputs=g.inputs.splice(0).filter(x=>x.id===g.controls.get(x.seat))
    const start=performance.now()
    apply(g,{op:'frame',now:Date.now(),inputs})
    const computed=performance.now()
    publish(g)
    if(process.send)process.send({start,worker:computed-start,push:performance.now()-computed})
  }
},50)
function request(g,{method,body},seat,id) {
  if(method==='view')return view(g,seat,id)
  if(method==='reset'){
    const next=create(g.seats.length,g.bots.length)
    next.controls=g.controls
    publish(next);return true
  }
  if(method==='claim' && seat){
    g.controls.set(seat,id);publish(g);return true
  }
  if(!seat || g.controls.get(seat)!==id)throw {code:'CONTROL_LOST',message:'没有控制权'}
  if(method==='transfer'&&seat===g.hostSeat&&g.seats.includes(body.seat)&&!g.bots.includes(body.seat)){
    g.hostSeat=body.seat;publish(g);return true
  }
  const key=seat+':'+body.commandId
  const prior=g.receipts.get(key)
  if(method==='receipt'){
    if(!prior)throw {code:'NO_RECEIPT',message:'未找到回执'}
    return prior.result
  }
  if(prior){
    if(prior.body!==JSON.stringify(body))throw {code:'ID_REUSED',message:'命令冲突'}
    return prior.result
  }
  if(g.result.out.scores)throw {code:'ENDED',message:'已结束'}
  if(method==='act'&&!g.active && body.window===g.window) {
    apply(g,{op:'act',seat,action:body.action})
    publish(g)
  } else if(method==='input'&&g.active){
    g.inputs.push({seat,id,action:body.action,received:Date.now()})
  } else throw {code:'STALE_WINDOW',message:'窗口已变化'}
  const result={commandId:body.commandId,window:g.window,finished:false}
  g.receipts.set(key,{body:JSON.stringify(body),result})
  if(g.receipts.size>1024)g.receipts.delete(g.receipts.keys().next().value)
  return result
}
function reply(res,type,body){
  res.writeHead(200,{'Content-Type':type+';charset=utf-8','Cache-Control':'no-store'})
  res.end(body)
}
createServer((req,res)=>{
  if(req.headers.host!==gameURL.slice(7)){res.writeHead(403);res.end();return}
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; frame-ancestors "+host)
  const file=req.url.slice(1)||'index.html'
  if(file==='config.js')return reply(res,'text/javascript','export default '+JSON.stringify(host))
  if(!Object.hasOwn(packet.files,file)){res.writeHead(404);res.end();return}
  reply(res,{'index.html':'text/html','game.css':'text/css','client.js':'text/javascript'}[file],packet.files[file])
}).listen(port+1,'127.0.0.1')
createServer(async(req,res)=>{
  if(req.headers.host!==host.slice(7)){res.writeHead(403);res.end();return}
  const {pathname,searchParams:q}=new URL(req.url,host)
  if(pathname==='/favicon.ico'){res.writeHead(204);res.end();return}
  if(pathname==='/')return reply(res,'text/html',readFileSync('preview.html'))
  if(pathname==='/lab.js')return reply(res,'text/javascript',readFileSync('lab.js'))
  const n=Number(q.get('players')),seat=Number(q.get('seat')),id=q.get('id')
  if(!Number.isInteger(n)||n<packet.contract.min||n>packet.contract.max||!Number.isInteger(seat)||seat<0||seat>n||!id||id.length>64){
    res.writeHead(400);res.end();return
  }
  const count=Number(q.get('bots')||0)
  if(!Number.isInteger(count)||count<0||count>=n||seat>n-count){res.writeHead(400);res.end();return}
  const g=games.get(n+'-'+count)||create(n,count)
  if(pathname==='/events'&&req.headers['sec-fetch-site']==='same-origin'){
    req.socket.setNoDelay(true)
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
    const client={res,n,count,seat,id}
    clients.add(client)
    req.on('close',()=>clients.delete(client))
    if(seat&&!g.controls.has(seat))g.controls.set(seat,id)
    publish(g);return
  }
  if(pathname==='/request'&&req.method==='POST'&&req.headers.origin===host){
    try{
      let src=''
      for await(const chunk of req){src+=chunk;if(src.length>8192)throw Error('请求过大')}
      const result=request(g,JSON.parse(src),seat,id)
      reply(res,'application/json',JSON.stringify({result}))
    }catch(e){reply(res,'application/json',JSON.stringify({error:{code:e.code||'INVALID',message:e.message}}))}
    return
  }
  res.writeHead(404);res.end()
}).listen(port,'127.0.0.1',()=>console.log('金脉探险队',host,' · 多人模拟房',host+'/?lab=1&players='+packet.contract.max+'&seat=1'))
