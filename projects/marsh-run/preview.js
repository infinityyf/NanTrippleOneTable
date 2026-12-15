// Loopback-only SDK workbench. Only these built files and this host's shim are served.
import {build} from 'esbuild'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {route,resourceView,sendResource} from './sdk/resource-pack.mjs'
import {run} from './runtime.js'
import driver from './rules.js'
const read=name=>readFileSync(name,'utf8')
const pkg=JSON.parse(read('dist/release.json'))
const port=Number(process.env.PORT||JSON.parse(read('preview.json')).port),origin='http://127.0.0.1:'+port
const media=resourceView(pkg.manifest.id,pkg.resources)
const files={...pkg.files,'index.html':media.html(pkg.files['index.html']),'game.css':media.expand(pkg.files['game.css']),
  'config.js':media.module+'export default '+JSON.stringify(origin),'lab.js':read('lab.js')}
const games=new Map()
function start(n){
  const seats=Array.from({length:n},(_,i)=>i+1)
  const game={seats,tick:1,id:crypto.randomUUID(),step:run(driver,{op:'setup',seats}),clients:new Map(),keys:new Map(),queue:[],acks:new Map()}
  games.set(n,game)
  return game
}
const fail=(code,message)=>({error:{code,message}})
function view(g,seat,key){
  const players=g.seats.map(s=>({id:'lab-'+s,name:['舟舟','栗子','水杉','麦穗'][s-1],seat:s,avatar:s}))
  const scores=g.step.out.scores
  return {matchId:g.id,roomId:'local',gameId:pkg.manifest.id,version:pkg.manifest.version,
    game:{...pkg.manifest,minPlayers:1,maxPlayers:4,realtime:1},players,me:players.find(p=>p.seat===seat)||{seat:null,id:'guest',avatar:0,name:'观察员'},
    canAct:!!seat&&g.keys.get(seat)===key&&!scores,window:g.tick,status:scores?'finished':'active',data:g.step.views[g.seats.indexOf(seat)+1],
    results:scores?players.map((p,i)=>({seat:p.seat,score:scores[i]})):[]}
}
function push(g){
  for(const [res,{seat,key}] of g.clients)if(res.writableLength<262144)res.write('data: '+JSON.stringify(view(g,seat,key))+'\n\n')
}
function commit(g,c){
  const result={window:g.tick,commandId:c.id,finished:!!g.step.out.scores}
  g.acks.set(c.seat+':'+c.id,{result,text:JSON.stringify(c.action)})
  if(g.acks.size>5000)g.acks.delete(g.acks.keys().next().value)
  c.respond({result})
}
setInterval(()=>{
  for(const g of games.values())if(g.running&&!g.step.out.scores){
    const inputs=g.queue.splice(0).filter(c=>{
      if(g.keys.get(c.seat)===c.key)return true
      c.respond(fail('CONTROL_LOST','席位已被接管'));return false
    })
    g.step=run(driver,{op:'frame',seats:g.seats,state:g.step.state,now:Date.now(),inputs})
    g.tick++
    inputs.forEach(c=>commit(g,c))
    push(g)
  }
},50)
const markup=`<!DOCTYPE html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>雾汀行动 · 本机试玩</title><style>body{margin:0;color:#eee9d5;background:#162724;font:16px system-ui}iframe{border:none;width:100vw;height:100dvh;display:block}main{width:min(680px,86%);margin:10vh auto}a,button{display:inline-block;background:#fcbe5e;color:#242d29;padding:12px 20px;border-radius:6px;text-decoration:none;margin:5px;border:0;cursor:pointer}p{color:#bfccc3;line-height:1.7}</style><body><script type="module" src="/lab.js"></script></body></html>`
createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+port)return res.writeHead(403).end()
  res.setHeader('Cache-Control','no-store')
  const url=new URL(req.url,origin),p=url.searchParams,path=url.pathname
  if(path==='/')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(markup)
  if(path==='/gallery'){
    const code=(await build({entryPoints:['scripts/gallery.js'],bundle:true,platform:'browser',write:false})).outputFiles[0].text
    return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end('<!doctype html><body style="margin:0;background:#234"><canvas></canvas><script>'+code+'</script>')
  }
  if(path==='/favicon.ico')return res.writeHead(204).end()
  const resource=route.exec(path)
  if(resource&&resource[1]===pkg.manifest.id)return sendResource(req,res,'dist/resources',resource[2],media.keys.get(resource[2]))
  const file=path.slice(1)
  if(Object.hasOwn(files,file)){
    if(file==='index.html')res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'none'")
    return res.writeHead(200,{'Content-Type':{js:'text/javascript',html:'text/html',css:'text/css'}[file.split('.').pop()]+';charset=utf-8'}).end(files[file])
  }
  const n=Number(p.get('team')),seat=Number(p.get('seat')),key=p.get('key')
  if(![1,2,3,4].includes(n)||!Number.isInteger(seat)||seat<0||seat>n||!key)return res.writeHead(400).end()
  const g=games.get(n)||start(n)
  if(path==='/watch'){
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    g.clients.set(res,{seat,key});res.on('close',()=>g.clients.delete(res));push(g);return
  }
  if(req.method!=='POST'||req.headers.origin!==origin||path!=='/step')return res.writeHead(403).end()
  const respond=o=>res.end(JSON.stringify(o))
  try{
    let raw=''
    for await(const chunk of req){raw+=chunk;if(raw.length>32768)throw Error()}
    const {method,body}=JSON.parse(raw)
    if(method==='claim'){if(seat)g.keys.set(seat,key);push(g);return respond({result:true})}
    if(method==='reset'&&(!g.clients.size||g.step.out.scores)){
      for(const r of g.clients.keys())r.end()
      start(n);return respond({result:true})
    }
    if(method==='view')return respond({result:view(g,seat,key)})
    const {commandId:id,action}=body,old=g.acks.get(seat+':'+id)
    if(method==='receipt')return respond(old?{result:old.result}:fail('NO_RECEIPT','未提交'))
    if(!seat||g.keys.get(seat)!==key)return respond(fail('CONTROL_LOST','无操作权'))
    if(old)return respond(old.text===JSON.stringify(action)?{result:old.result}:fail('ID_REUSED','命令号冲突'))
    if(g.step.out.scores)return respond(fail('ENDED','本局结束'))
    const c={id,action,seat,key,received:Date.now(),respond}
    if(method==='input'&&g.running){g.queue.push(c);return}
    if(method!=='act'||g.running)return respond(fail('INVALID','无效阶段'))
    if(body.window!==g.tick)return respond(fail('STALE_WINDOW','请重新确认出发'))
    const next=run(driver,{op:'act',seats:g.seats,state:g.step.state,seat,action})
    if(next.error)return respond(next)
    g.step=next;g.running=next.out.running;g.tick++;commit(g,c);push(g)
  }catch(err){respond(fail('INVALID',err.message))}
}).listen(port,'127.0.0.1',()=>console.log('雾汀行动',origin))
