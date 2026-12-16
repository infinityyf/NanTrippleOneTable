import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { resourceView, route, sendResource } from './sdk/resource-pack.mjs'

import { randomUUID } from 'node:crypto'
import { run } from './runtime.js'
import driver from './rules.js'

const packet = JSON.parse(readFileSync('dist/release.json', 'utf8'))
const { manifest, resources, files } = packet
const local = '127.0.0.1'
const port = Number(process.env.PORT ?? 28460)
if (!Number.isInteger(port) || port < 1024 || port > 65534) throw Error('预览端口无效')
const host = 'http://' + local + ':' + port
const game = 'http://' + local + ':' + (port+1)
const media = resourceView(manifest.id, resources)
const page = readFileSync('lab.html','utf8').replaceAll('GAME_ORIGIN', game)
const lab=new Map([['/',page],['/lab.js',readFileSync('lab.js','utf8')],['/lab.css',readFileSync('lab.css','utf8')]])
const client = new Map([
  ['/index.html', media.html(files['index.html'])],
  ['/client.js', files['client.js']],
  ['/game.css', media.expand(files['game.css'])],
  ['/config.js', media.module + 'export default ' + JSON.stringify(host)],
])
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; "
// Loopback workbench only. No player accounts, database or privileged APIs.
// A new tab has its own table. Reloading a tab recovers its existing table.
const games=new Map()
const names=['雪松','松石','岩青','榛子','铜铃','岩盐','石墨','琥珀','银杉','青金']
function open(count) {
  const seats=Array.from({length:count},(_,i)=>i+1)
  const players=seats.map((seat,i)=>({seat,name:names[i],avatar:i%8,id:'local-'+seat,...(i?{bot:true}:{})}))
  const step=run(driver,{op:'setup',seats,bots:seats.slice(1),hostSeat:1})
  return {seats,players,step,window:1,id:randomUUID(),receipts:new Map(),control:true,observer:false,time:Date.now()}
}
function view(g){
  const {players,step,seats,observer}=g
  const results=step.out.scores
  return {
    matchId:g.id,roomId:'loopback',gameId:manifest.id,version:manifest.version,hostSeat:1,
    game:{...manifest,minPlayers:driver.min,maxPlayers:driver.max,bot:1,resourceFormat:1},
    window:g.window,players,me:observer?{id:'observer',name:'观众',seat:null,avatar:0}:players[0],
    canAct:!observer&&g.control&&!results,status:results?'finished':'active',
    data:step.views[observer?0:1],results:results?seats.map((seat,i)=>({seat,score:results[i]})):[],
  }
}
const error=(code,message)=>({error:{code,message}})
function act(g,seat,action) {
  const step=run(driver,{op:'act',seats:g.seats,seat,action,state:g.step.state,hostSeat:1})
  if(step.error)return step
  g.step=step
  g.window++
}
function processRequest({token,method,body={},matchId}){
  if(!/^[0-9a-f-]{36}$/.test(token))throw Error()
  for(const [key,g] of games)if(Date.now()-g.time>12*3600*1000)games.delete(key)
  let g=games.get(token)
  if(method==='new' || (!g && method==='view')){
    if(!g && games.size>=32)return error('BUSY','本机牌桌已满')
    const count=method==='new'?body.count:4
    if(!Number.isInteger(count)||count<3||count>10)throw Error()
    games.set(token,g=open(count))
  }
  if(!g || (method!=='view'&&method!=='new'&&matchId!==g.id))return error('NO_MATCH','牌桌已更新，请刷新')
  g.time=Date.now()
  let result
  if(method==='mode'){
    g.observer=body.observer===true
    g.control=body.control===true
  }else if(method==='tick'){
    const seat=g.step.state.turn
    if(!g.step.out.scores && seat && (seat!==1 || g.observer) && body.window===g.window){
      const {action}=run(driver,{op:'bot',seats:g.seats,seat,view:g.step.views[seat]})
      const failure=act(g,seat,action)
      if(failure)return failure
    }
  }else if(method==='act'||method==='receipt'){
    if(g.observer)return error('SPECTATOR','旁观者不可操作')
    const key=body.commandId
    if(!/^[0-9a-f-]{36}$/.test(key))throw Error()
    const old=g.receipts.get(key)
    if(method==='receipt' && !old)return error('NO_RECEIPT','尚无该回执')
    const input=JSON.stringify([body.window,body.action])
    if(old){
      if(method==='act'&&old.input!==input)return error('ID_REUSED','指令号已使用')
      result=old.result
    }else{
      if(!g.control)return error('CONTROL_LOST','当前页面为只读')
      if(body.window!==g.window)return error('STALE_WINDOW','请刷新后重新选择')
      const failure=act(g,1,body.action)
      if(failure)return failure
      result={commandId:key,window:g.window,finished:!!g.step.out.scores}
      g.receipts.set(key,{input,result})
    }
  }else if(!['new','view'].includes(method))throw Error()
  return {view:view(g),result,control:g.control}
}
async function rpc(req,res){
  try{
    let raw=''
    for await(const chunk of req){raw+=chunk;if(raw.length>32768)throw Error()}
    const answer=processRequest(JSON.parse(raw))
    res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'application/json'}).end(JSON.stringify(answer))
  }catch{res.writeHead(400).end()}
}
function serve(port, assets, policy) {
  createServer((req,res) => {
    if(assets===lab && req.url==='/step' && req.method==='POST' && req.headers.origin===host &&
       req.headers.host===local+':'+port && req.headers['content-type']==='application/json')return rpc(req,res)
    if (req.headers.host !== local + ':' + port || !['GET','HEAD'].includes(req.method))
      return res.writeHead(403).end()
    if (req.url === '/favicon.ico') return res.writeHead(204).end()
    const match = route.exec(req.url)
    if (assets === client && match?.[1] === manifest.id)
      return sendResource(req,res,'dist/resources',match[2],media.keys.get(match[2]))
    if (!assets.has(req.url)) return res.writeHead(404).end()
    const type = req.url.endsWith('.png') ? 'image/png' : req.url.endsWith('.js') ?
      'text/javascript' : req.url.endsWith('.css') ? 'text/css' : 'text/html'
    res.writeHead(200, {
      'content-type':type+';charset=utf-8', 'cache-control':'no-store',
      'content-security-policy': csp+policy, 'x-content-type-options':'nosniff',
      'cross-origin-resource-policy':'same-origin',
    })
    res.end(assets.get(req.url))
  }).listen(port, local, () => console.log('http://' + local + ':' + port, assets===lab ? '本地联调入口' : '游戏页面'))
}
serve(port,lab,"frame-ancestors 'none'; connect-src 'self'; frame-src "+game)
serve(port+1,client,'frame-ancestors '+host)
