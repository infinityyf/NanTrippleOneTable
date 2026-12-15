// Local renderer fixture only. Fixed encounters use the game driver and projected view.
import {renderMix} from './mix-preview.js'
import driver from '../rules.js'
import {fresh,items} from '../kit.js'
import {enemy} from '../crews.js'
import {feedback} from '../feedback.js'
import {paintEffects,reticle} from '../effects.js'
import {soundscape} from '../sound.js'

export function showcase(canvas,draw,q){
  const hud=document.createElement('canvas'),c=hud.getContext('2d')
  const sound=soundscape(),bus=feedback(sound.play,matchMedia('(prefers-reduced-motion: reduce)').matches)
  document.title='雾汀行动 · 交战预览'
  document.body.append(hud)
  const W=1280,H=720
  for(const el of [canvas,hud]){
    el.width=W;el.height=H
    el.style='position:absolute;inset:0;margin:auto;width:min(100vw,177.777vh);height:min(56.25vw,100vh)'
  }
  const tools=[1,2,3,44],fixed=q.has('t')
  let s,data,clock=0,index=0,last=0,rate=1,enabled=false
  function reset(){
    bus.clear()
    clock=0
    s=driver.setup({seats:[1]})
    driver.reduce(s,{seat:1,action:{type:'join',map:0,kit:{...fresh().kit,tool:tools[index],vest:true,pack:true}}})
    s.people[0].x=0;s.people[0].z=12.8
    s.enemies=[enemy(5.55,9.1,2,0,1,0),enemy(-5,8.2,1,0,1,1)]
    s.enemies[0].guard=815
    s.enemies[0].cool=155
    s.enemies[1].cool=1690
    s.crates=s.crates.filter(b=>b.idx>0)
    s.crates.forEach((b,i)=>b.idx=i)
    data=driver.project(s,1)
  }
  function step(){
    const p=s.people[0],t=s.time
    const target=t<310?{x:5.6,z:11}:s.enemies[0]
    const a=target?Math.atan2(target.x-p.x,target.z-p.z):p.a
    const fire=(t<175||t>345&&t<3950)&&!!target
    const action={type:'move',seq:p.seq+1,op:t===4050?'refill':t===5200?'heal':'',x:0,z:0,a,fire,run:false,index:0,target:0,rev:0}
    driver.frame(s,{now:1000+t,inputs:[{action,received:1000+t,seat:1}]})
    data=driver.project(s,1)
    bus.receive(data,1,t)
    bus.frame(t,data)
  }
  function render(now){
    if(fixed)clock=Math.max(0,Math.min(5900,Number(q.get('t'))||0))
    else clock+=last?Math.min(80,now-last)*rate:0
    last=now
    if(clock>6050){index=(index+1)%tools.length;reset()}
    while(s.time<=clock)step()
    const p=data.people[0],fx=bus.frame(clock,data)
    const P=draw({base:false,data,focus:p,localSeat:1,time:clock/1000,width:W,height:H,zoom:1.33,fx})
    c.clearRect(0,0,W,H)
    paintEffects(c,data,P,fx,W,H)
    const [x,y]=P.screen(p.x+Math.sin(p.a)*6.86,p.z+Math.cos(p.a)*6.86,.72)
    reticle(c,{x,y},p,data.me,fx)
    if(!q.has('clean')){
      c.fillStyle='#122826e6';c.beginPath();c.roundRect(26,H-73,W-52,49,11);c.fill()
      c.fillStyle='#ffcf75';c.font='bold 17px system-ui';c.fillText('青芦港  /  交战预览      '+items[p.tool][0]+'    '+(data.me.refill?'装填中':data.me.charge+' / '+data.me.ammo),46,H-42)
      c.fillStyle='#fff9df';c.font='15px system-ui';c.textAlign='right'
      c.fillText('点击'+(enabled?'静音':'开启声音')+'      空格 '+(rate===1?'慢放':'原速')+'      → 切换      Esc 返回试玩',W-47,H-43)
      c.textAlign='left'
    }
    if(!fixed)requestAnimationFrame(render)
  }
  hud.onclick=()=>{sound.unlock();if(hud.started)sound.mute();hud.started=true;enabled=!enabled}
  window.onkeydown=e=>{
    if(e.code==='ArrowRight'){index=(index+1)%tools.length;reset()}
    if(e.code==='Space')rate=rate===1?.3:1
    if(e.code==='Escape')location.assign('/?lobby')
  }
  if(q.has('mix')){
    void renderMix(i=>{index=i;reset()},()=>{step();return data})
    return
  }
  reset();requestAnimationFrame(render)
}
