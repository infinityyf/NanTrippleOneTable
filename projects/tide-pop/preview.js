import {networkInterfaces} from 'node:os'
import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {WebSocketServer} from 'ws'
import {Room} from './room.js'
const pkg=JSON.parse(readFileSync('dist/release.json','utf8'))
const lan=process.argv[2]==='--lan'
const lane=process.argv[2]==='--lane'
const base=JSON.parse(readFileSync('preview.json','utf8')).port
const port=Number(process.env.PORT||(lane?24394:lan?base+1:base))
function lanAddress(){
  const addresses=Object.values(networkInterfaces()).flat().filter(i=>!i.internal&&i.family==='IPv4'&&/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(i.address)).map(i=>i.address)
  if(!addresses.length)throw Error('当前没有局域网 IPv4 地址')
  const selected=process.argv[3]||addresses[0]
  if(!addresses.includes(selected))throw Error('请选择本机局域网地址 '+addresses.join(', '))
  return selected
}
const address=lan?lanAddress():'127.0.0.1'
const host=address+':'+port, origin='http://'+host
// Older browsers and plain HTTP on a private LAN lack crypto.randomUUID.
const uuidShim=readFileSync('uuid-preview.js','utf8')+'\n'
const pages={
  ...pkg.files,
  'config.js':uuidShim+'export const local=true, lan='+lan+'; export default '+JSON.stringify(origin),
  'lab.js':uuidShim+readFileSync('lab.js','utf8'),
  'host.css':'html,body,iframe{border:0;display:block;width:100%;height:100%;margin:0;overflow:hidden;background:#67dfee}',
  'host.html':'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>潮汐泡泡战 · 本机联机</title><link rel="stylesheet" href="/host.css"></head><body><iframe title="潮汐泡泡战" allow="fullscreen; clipboard-write" src="/index.html"></iframe><script type="module" src="/lab.js"></script></body></html>'
}
const server=createServer((req,res)=>{
  if(req.headers.host!==host||req.method!=='GET')return res.writeHead(403).end()
  const path=req.url.split('?')[0]
  if(path==='/favicon.ico')return res.writeHead(204).end()
  const file=path==='/'?'host.html':path.slice(1)
  if(!Object.hasOwn(pages,file))return res.writeHead(404).end()
  const type={js:'text/javascript',css:'text/css',html:'text/html'}[file.split('.').at(-1)]
  res.writeHead(200,{'Content-Type':type+';charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'self'; object-src 'none'; frame-ancestors 'self'; connect-src "+(file==='host.html'?'ws://'+host:"'none'")})
  res.end(pages[file])
})
const rooms=new Map()
const wss=new WebSocketServer({server,path:'/local',maxPayload:4096,
  verifyClient:({origin:o,req})=>o===origin&&req.headers.host===host})
function send(socket,data){
  if(socket.readyState===1&&socket.bufferedAmount<100000)socket.send(JSON.stringify(data))
}
function publish(room){
  for(const c of room.clients)send(c.socket,{type:'view',view:room.view(c)})
}
wss.on('connection',socket=>{
  let room,client
  socket.on('message',data=>{
    try{
      const msg=JSON.parse(data.toString())
      if(!client){
        if(!/^[0-9a-f-]{36}$/.test(msg.key))return socket.close()
        room=rooms.get(msg.room)
        if(!room){
          const id=randomBytes(5).toString('hex').toUpperCase()
          room=new Room(id,pkg.manifest)
          rooms.set(id,room)
        }
        client=room.join(socket,msg.key)
        publish(room)
        return
      }
      const {method,id,body}=msg
      const starting=lane&&method==='act'&&body.action?.type==='start'&&room.state.phase==='waiting'
      const reply=room.call(client,method,body)
      if(starting&&reply.result){
        // Loopback-only driving range. No map or AI changes in release.json.
        const s=room.state
        s.map.fill('.')
        s.items=[]
        s.hidden={}
        s.actors.forEach((p,i)=>{
          p.pos=[14,150,44,120][i]
          if(p.seat<0)p.botAt=Number.MAX_SAFE_INTEGER
        })
      }
      send(socket,{type:'reply',id,...reply})
      if(method==='act'||method==='back')publish(room)
      if(method==='back'&&!reply.result.stay)socket.close()
    }catch(e){console.warn(e.message);socket.close()}
  })
  socket.on('close',()=>{if(client)room.leave(client)})
})
setInterval(()=>{
  const now=Date.now()
  for(const [id,r] of rooms){
    const old=r.window
    if(r.advance(now)||r.window!==old)publish(r)
    if(!r.clients.size&&now-r.updated>900000)rooms.delete(id)
  }
},25)
server.listen(port,address,()=>console.log(pkg.manifest.name,origin))
