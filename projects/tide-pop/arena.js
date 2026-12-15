import {user} from './identity.js'
import {W,FUSE,STEP} from './gameplay.js'
import {M,T,BW,BH} from './island.js'
import {track,observe,frame} from './motion.js'
import {mapFor} from './maps.js'
import {terrain,landscape,drawWalls,drawPads} from './scenery.js'
import {ink,box,bevel,oval,balloon,mascot,icon,colors,spark,surface,stamp} from './pixels.js'
const xy=pos=>[M+(pos%W)*T+16,M+Math.floor(pos/W)*T+16]
const digits=['111101101101111','010110010010111','111001111100111','111001111001111','101101111001001']
const me=['...1.1.1.','111..1..1','..1..1...','111111111','..1..1.1.','..111.1..','111..11..','..1.1..11','.11....11']
function mark(g,x,y,skin,self){
  const width=self?31:17,h=self?14:11,left=x-(width>>1),top=Math.max(0,y-h)
  const fill=self?'#ffed39':colors[skin][3]
  bevel(g,ink,left,top,width,h,3)
  bevel(g,fill,left+1,top+1,width-2,h-2)
  box(g,self?'#fffacd':colors[skin][1],left+3,top+1,width-6,1)
  const tip=top+h
  for(let i=0;i<(self?5:3);i++){
    const r=(self?5:3)-i
    box(g,ink,x-r,tip+i,r*2+1,1)
    box(g,fill,x-r+1,tip+i-1,r*2-1,1)
  }
  if(self){
    stamp(g,me,{'1':ink},left+4,top+3)
    box(g,'#dbaa26',left+15,top+3,1,8)
  }
  for(const [dx,str] of [[-3,'111101111100100'],[1,digits[skin+1]]])
    for(let i=0;i<15;i++)if(str[i]==='1')box(g,self?ink:'#fff',x+(self?7:0)+dx+i%3,top+(self?5:3)+Math.floor(i/3),1,1)
}
export function arena(canvas,sky,direction,pending,lead) {
  canvas.width=BW;canvas.height=BH
  const g=canvas.getContext('2d'),scenery=surface(BW,BH)
  let level=mapFor(0),base=terrain(level.style)
  g.imageSmoothingEnabled=false
  const background=()=>landscape(sky,level.style)
  background()
  window.addEventListener('resize',background)
  let v,lastMap,match,observedAt=0
  const positions=new Map()
  function update(view){
    const now=performance.now()
    if(view.matchId!==match||v.me.seat!==view.me.seat||v.canAct!==view.canAct||
      v.status!==view.status||v.data.phase!==view.data.phase){
      positions.clear()
      match=view.matchId
    }
    const lastEvent=v?.data.events.at(-1)?.id??0
    if(v?.data.tick!==view.data.tick)observedAt=now
    v=view
    const selected=mapFor(v.data.mapId)
    if(selected!==level){
      level=selected
      lastMap=null
      positions.clear()
      base=terrain(level.style)
      background()
    }
    for(const p of v.data.actors){
      if(!p.hp){positions.delete(p.seat);continue}
      const m=positions.get(p.seat)
      if(!m)positions.set(p.seat,track(p,now))
      else observe(m,p,now,v.data.events.some(e=>e.id>lastEvent && e.seat===p.seat && e.type==='warp'))
    }
    if(lastMap!==v.data.map){
      lastMap=v.data.map
      drawWalls(scenery,base,level.style,lastMap)
    }
  }
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  function draw(now){
    requestAnimationFrame(draw)
    if(!v)return
    const s=v.data,time=s.phase==='over'?0:now
    const tick=s.tick+(s.phase==='running'?Math.min(5,(now-observedAt)/STEP):0)
    g.clearRect(0,0,BW,BH)
    g.drawImage(scenery.canvas,0,0)
    drawPads(g,level,s.tick,reduced?0:time)
    for(const item of s.items){
      const [x,y]=xy(item.pos),dy=reduced?0:Math.round(1.5*Math.sin(time/330+item.pos))
      oval(g,'#ad602d55',x,y+9,10,3)
      bevel(g,'#905724',x-12,y-13+dy,25,25,4)
      bevel(g,'#ffc735',x-11,y-12+dy,23,23,4)
      bevel(g,'#fffce3',x-11,y-12+dy,23,21,4)
      g.drawImage(icon(item.kind),x-10,y-11+dy,21,21)
      if(Math.sin(time/330+item.pos)>.42)spark(g,x+10,y-10+dy)
    }
    for(const b of s.bombs){
      const [x,y]=xy(b.pos),life=b.due-tick
      const r=Math.round(11+Math.sin(time/(life<14?48:119))*1.5)
      const skin=s.actors.find(a=>a.seat===b.seat).skin
      oval(g,'#884b3655',x,y+9,13,4)
      balloon(g,x,y,r,skin)
      box(g,'#fff',x-10,y+11,21,3)
      box(g,life<14?'#ff3d24':ink,x-10,y+11,Math.max(1,21*life/FUSE),3)
      spark(g,x+7,y-10,life<14?'#ff653c':'#fff588')
    }
    const waves=new Set(s.waves.map(w=>w.pos))
    for(const w of s.waves){
      const [x,y]=xy(w.pos)
      const a=Math.max(2,Math.min(13,Math.ceil((w.until-tick)*3)))
      for(const [d,c] of [[a,'#1caae9'],[Math.max(2,a-3),'#68faff'],[Math.max(1,a-8),'#ecffff']]){
        oval(g,c,x,y,d)
        for(const n of [-1,1]){
          if(waves.has(w.pos+n)&&Math.floor(w.pos/W)===Math.floor((w.pos+n)/W))box(g,c,x+(n<0?-16:0),y-d,16,2*d+1)
          if(waves.has(w.pos+n*W))box(g,c,x-d,y+(n<0?-16:0),2*d+1,16)
        }
      }
      for(let i=0;i<6;i++){
        const ang=w.pos+i*2.4+time*.002
        oval(g,i%2?'#fff':'#45c3ff',Math.round(x+Math.cos(ang)*15),Math.round(y+Math.sin(ang)*15),i%2+1)
      }
    }
    const ordered=s.actors.filter(p=>p.hp).sort((a,b)=>Number(a.seat===v.me.seat)-Number(b.seat===v.me.seat))
    const labels=[]
    for(const p of ordered){
      const own=p.seat===v.me.seat
      const dir=own?direction():0
      const [col,row]=frame(positions.get(p.seat),s,p,now,
        own&&v.canAct?{dir,inputs:pending(),at:observedAt-lead()*STEP}:null)
      if(own&&v.canAct&&s.phase==='running'&&s.tick>=0&&now-observedAt>650){
        // When prediction stops, mark the last authoritative cell explicitly.
        const [cx,cy]=xy(p.pos)
        g.save()
        g.strokeStyle='#fff09a'
        g.lineWidth=2
        g.setLineDash([4,3])
        g.strokeRect(cx-14,cy-14,28,28)
        g.restore()
      }
      const overlaps=ordered.filter(a=>a.pos===p.pos)
      const shift=overlaps.indexOf(p)-(overlaps.length-1)*.5
      const x=Math.round(M+16+T*col+(own?0:shift*10))
      const y=Math.round(M+14+T*row)
      oval(g,'#90502b55',x,y+12,13,4)
      if(own){
        oval(g,ink,x,y+10,17,6)
        oval(g,'#ffed39',x,y+10,16,5)
        oval(g,'#fffad9',x,y+10,14,4)
        oval(g,colors[p.skin][3],x,y+10,13,3)
      }
      if(tick>=0&&p.invulnerable>tick&&Math.floor(tick/2)%2)g.globalAlpha=.46
      if(p.shield){oval(g,'#55efffa3',x,y,18);oval(g,'#e9ffff90',x,y,16)}
      const face=dir||p.face
      const img=mascot(p.skin,face===4?-1:face===2?1:0,(time+p.skin*1107)%3900<119,user(v,p).avatar)
      g.drawImage(img,x-16,y-20)
      g.globalAlpha=1
      const bob=own&&!reduced?Math.round(1.5*Math.sin(time/190)):0
      const margin=16+(overlaps.length-1)*12
      const groupX=Math.min(BW-margin,Math.max(margin,M+16+T*col))
      const labelX=Math.round(groupX+shift*24)
      labels.push([labelX,y-(own?23:21)+bob,p.skin,own])
      const under=s.bombs.find(b=>b.pos===p.pos)
      if(under){
        const left=Math.max(0,(under.due-tick)/FUSE)
        const [bx,by]=xy(p.pos)
        balloon(g,bx+8,by+5,9,s.actors.find(a=>a.seat===under.seat).skin)
        bevel(g,ink,bx-12,by+10,26,6,1)
        box(g,left<.35?'#ff5944':'#ffdf38',bx-10,by+12,22*left,2)
      }
    }
    for(const e of s.events){
      if(!['break','hurt','get','defend','warp'].includes(e.type))continue
      const [x,y]=xy(e.pos),a=(tick-e.tick)/18
      if(a>=1) continue
      g.globalAlpha=Math.min(1,2-2*a)
      if(e.type==='warp'){
        for(let i=0;i<8;i++){
          const angle=i*Math.PI/4+a*1.5,r=12+12*a
          spark(g,x+Math.cos(angle)*r,y+Math.sin(angle)*r,i%2?'#fff':'#71f7fc')
        }
      }else if(e.type==='get'){
        g.drawImage(icon(e.kind),x-8,Math.round(y-15-22*a),16,16)
        spark(g,x+6,y-17-19*a,'#fff5a2')
      } else if(e.type==='hurt'||e.type==='defend'){
        g.drawImage(icon(e.type==='hurt'?'heart':'shield'),x-7,Math.round(y-22-18*a),14,13)
        box(g,'#cd2347',x-13,y-17-18*a,5,2)
      }else if(!reduced){
        for(let i=0;i<7;i++)box(g,i%2?'#af5430':'#ffca54',x+Math.sin(i*4)*a*28,y+Math.cos(i*4)*a*19-20*Math.sin(a*Math.PI),4,4)
      }
      g.globalAlpha=1
    }
    for(const args of labels)mark(g,...args)
  }
  requestAnimationFrame(draw)
  update.cancel=()=>{
    const self=v?.data.actors.find(p=>p.seat===v.me.seat)
    if(self)positions.set(self.seat,track(self,performance.now()))
  }
  return update
}
