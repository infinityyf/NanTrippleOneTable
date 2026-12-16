import {journey} from './atlas.js'
import {night,premium} from './maps.js'
import {landscape,animateMap} from './scenery.js'
import {advanceHop,pawnTile} from './playback.js'
import {roads,roadEvent,mapOf,player,living,money,activeSeat} from './table.js'
import {selectedRole,paints} from './characters.js'
import {doll} from './dolls.js'
import {renderer,batch} from './render.js'
import {inlays,tiles,houses} from './city.js'
import {effects} from './effects.js'
import {patrolCar,patrolRoute} from './patrol.js'
import {drawThrow,throwPath,throwFrame,throwPose} from './throws.js'
import {icon} from './icons.js'
import {reduce,cue} from './motion.js'
import {make,button,$} from './ui.js'
const {sin,cos,PI}=Math
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
const atPoint=([x,z])=>[x,0,z]
export function scene(panel,portraits){
  const canvas=$('#world'),fx=$('#sparkle'),stage=$('#board'),markers=$('#markers')
  const particle=effects(fx)
  let map=mapOf({}),{board,positions}=map,atlas=inlays(map),season=0,dark=false
  let gl=renderer(canvas,atlas),environment=landscape(map,{}),path=tiles(map),lots=batch(),moving=batch()
  let v,overview=false,pan=null,drag,ignore=false,trip=null,frame=0,last=0,lastHero=0
  let mood='',emotionEnd=0,hello=0,heroPerson,heroCanvas,lastMap=''
  const greetings=new Map()
  function greet(seat){
    greetings.set(seat,performance.now()+1740)
    if(heroPerson.seat===seat)setMood('hello')
  }
  const c={scale:0,y:0},pawns=new Map(),spaces=[]
  let shot
  const base=()=>player(v.data,v.data.turn).at
  const paint=p=>paints[v.players.indexOf(p)]
  const person=s=>v.players.find(p=>p.seat===s)
  const role=p=>selectedRole(v,p)
  function degraded(){
    stage.classList.toggle('flat',!gl)
    $('#camera').hidden=!gl
    if(!gl)for(const el of spaces)el.hidden=false
    lastMap=''
    if(v)sync(v)
  }
  canvas.onwebglcontextlost=e=>{e.preventDefault();gl=null;degraded()}
  canvas.onwebglcontextrestored=()=>{
    gl=renderer(canvas,atlas)
    environment=landscape(map,v?.data??{});path=tiles(map);lots=batch();moving=batch()
    degraded()
  }
  function labels(){
    for(const el of spaces)el.remove()
    spaces.length=0
    for(const [i,b]of board.entries()){
      const el=button('',()=>{if(!ignore&&v)panel.deed(i)},'space')
      el.dataset.index=i
      const value=b.price??b.amount
      el.setAttribute('aria-label',b.name+(value?' '+money(value):'')+' 第'+(i+1)+'格')
      el.append(make('b','',b.name),make('small','',value?money(value):b.kind==='start'?'+'+money(map.salary):''))
      stage.append(el)
      spaces.push(el)
    }
  }
  labels()
  degraded()
  function sync(next){
    const s=next.data
    const changed=map!==mapOf(s)
    const colorCycle=s.map==='farm'?(s.round-1)%4:0
    if(changed||dark!==night(s)||season!==colorCycle){
      season=colorCycle
      map=mapOf(s);board=map.board;positions=map.positions;dark=night(s)
      if(changed){atlas=inlays(map);labels()}
      gl?.replaceAtlas(atlas,[...environment,path])
      environment=landscape(map,s);path=tiles(map)
      c.scale=0;pan=null;lastMap=''
      stage.setAttribute('aria-label',map.name+'棋盘')
    }
    if(s.phase==='mode'&&changed){overview=true;focus()}
    if(s.phase!=='mode'&&v?.data.phase==='mode'&&overview)focus(true)
    const {roadOf}=map
    if(v?.matchId!==next.matchId){
      c.scale=0;trip=null;pan=null;emotionEnd=hello=0;greetings.clear();lastMap=''
    }
    if(v?.data.turn!==next.data.turn||v?.data.auction?.at!==next.data.auction?.at)focus()
    v=next
    houses(lots,v)
    const at=player(s,s.turn).at
    const direct=s.phase==='route'&&journey(map,s,at,s.steps).to
    const link=s.phase==='route'&&journey(map,s,at,s.steps,true).to
    spaces.forEach((el,i)=>{
      const l=s.lands[i]
      const event=board[i].price&&roadEvent(s,i)
      const boost=board[i].kind==='lot'?premium(s,roadOf[i]):1
      el.classList.toggle('direct',direct===i)
      el.classList.toggle('linked',link===i)
      el.classList.toggle('bonus',boost>1&&!event)
      el.classList.toggle('feature',board[i].kind==='feature')
      el.classList.toggle('seal',event?.kind==='seal')
      el.classList.toggle('boom',event?.kind==='boom')
      const title=event?roads[roadOf[i]]+'区 · '+(event.kind==='seal'?'停租':'双租')+'至第 '+event.until+' 回合':''
      el.setAttribute('aria-description',title||(boost>1?'地租 ×'+boost:''))
      if(board[i].price)el.querySelector('small').textContent=event?(event.kind==='seal'?'停租':'双租'):money(board[i].price)+(boost>1?' ×'+boost:'')
      el.classList.toggle('owned',!!l.owner)
      el.classList.toggle('mortgage',l.mortgaged)
      el.querySelector('i')?.remove()
      if(l.owner){
        const owner=make('i','',l.owner+'席'+(l.mortgaged?' · 抵押':l.level===5?' · 酒店':l.level?' · '+l.level+'栋':''))
        owner.style.backgroundColor=paint(person(l.owner))
        el.prepend(owner)
      }
    })
    markers.replaceChildren()
    for(const item of stage.querySelectorAll('.space .pawn'))item.remove()
    pawns.clear()
    for(const stat of living(s)){
      const p=person(stat.seat),el=button('',()=>{if(!ignore){greet(p.seat);panel.deed(pawnTile(stat,trip))}},'pawn')
      el.dataset.role=role(p).id
      el.style.setProperty('--paint',paint(p))
      el.setAttribute('aria-label',p.name+'的棋子 · '+role(p).name+' · 第'+p.seat+'席，查看脚下地块')
      el.append(make('span','',String(p.seat)))
      if(!gl){
        const parent=spaces[stat.at]
        parent.hidden=false
        const id=make('span','flatBadge',p.seat+' · '+role(p).name)
        id.classList.add('pawn')
        id.dataset.seat=stat.seat
        id.style.backgroundColor=paint(p)
        parent.append(id)
        continue
      }
      markers.append(el)
      pawns.set(p.seat,el)
    }
    heroPerson=person(activeSeat(s))
    const hero=$('#hero')
    hero.dataset.role=role(heroPerson).id
    heroCanvas=portraits.figure(heroPerson,role(heroPerson),paint(heroPerson))
    hero.replaceChildren(heroCanvas)
    hero.setAttribute('aria-label',heroPerson.name+' · '+role(heroPerson).name+'，查看玩家')
    hero.onclick=()=>panel.book(heroPerson.seat)
    lastHero=0
    if(!frame)frame=requestAnimationFrame(draw)
  }
  function project(x,y,z){
    const a=x-c.x,b=z-c.z
    return [c.cx+c.scale*(a*c.cos-b*c.sin),c.cy+c.scale*((a*c.sin+b*c.cos)*sin(c.tilt)-y*cos(c.tilt))]
  }
  function focus(reset=false){
    pan=null
    if(reset)overview=false
    $('#camera').setAttribute('aria-pressed',String(overview))
    $('#cameraText').textContent=overview?'跟随':'全图'
    $('#recenter').hidden=true
  }
  $('#recenter').onclick=()=>focus(true)
  $('#camera').onclick=()=>{overview=!overview;focus()}
  stage.onpointerdown=e=>{
    if(!gl||!v||e.button!==0||overview||trip||shot)return
    ignore=false
    drag={x:e.clientX,y:e.clientY,a:c.x,b:c.z,id:e.pointerId}
  }
  stage.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(Math.hypot(dx,dy)<7&&!ignore)return
    stage.setPointerCapture(e.pointerId)
    ignore=true
    const h=dy/sin(c.tilt)
    pan=[clamp(drag.a-(dx*c.cos+h*c.sin)/c.scale,-7.6,7.6),clamp(drag.b-(-dx*c.sin+h*c.cos)/c.scale,-4.6,4.6)]
    $('#recenter').hidden=false
  }
  stage.onpointercancel=stage.onpointerup=()=>{drag=null;setTimeout(()=>ignore=false,100)}
  function move(steps,seat,begin,done,backlog){
    focus()
    flatStep(seat,steps[0])
    trip={steps,seat,begin,done,backlog,time:begin,progress:0,last:-1}
    if(steps.length>1&&steps.at(-1)===map.JAIL&&player(v.data,seat).jail===0){
      trip.patrol=patrolRoute(map,steps.at(-2))
      trip.ms=0
    }
  }
  function toss(event,done){
    const path=throwPath(event,map)
    shot={path,done,ms:0,time:performance.now()}
    stage.dataset.throw=event.item
    drag=null
    if(!gl){
      const badge=seat=>stage.querySelector('.flatBadge[data-seat="'+seat+'"]')
      shot.source=badge(event.from)
      shot.target=badge(event.to)
      shot.prop=icon(event.item)
      shot.prop.classList.add('flatProp')
      shot.source?.append(shot.prop)
    }
  }
  function clearThrow(){
    shot?.prop?.remove()
    shot?.target?.classList.remove('hit')
    delete stage.dataset.throw
    delete stage.dataset.throwPhase
    shot=null
  }
  function throwing(now){
    if(!shot)return
    const {path,done,source,target,prop}=shot
    const quiet=reduce()
    shot.ms+=Math.max(0,Math.min(85,now-shot.time))
    shot.time=now
    if(shot.ms>=(quiet?850:path.duration)){
      clearThrow()
      done()
      return
    }
    const frame=throwFrame(path,quiet?path.duration-700:shot.ms)
    shot.frame=frame
    if(frame.phase!==stage.dataset.throwPhase){
      stage.dataset.throwPhase=frame.phase
      if(frame.phase==='flight')cue('throw')
      if(frame.phase==='hit')cue(path.item)
    }
    if(!gl&&source&&target){
      const a=source.getBoundingClientRect(),b=target.getBoundingClientRect()
      const {f,hit}=frame
      prop.style.transform='translate('+((b.left-a.left)*f)+'px,'+((b.top-a.top)*f-98*f*(1-f))+'px) rotate('+(f*720)+'deg)'
      target.classList.toggle('hit',hit>0)
    }
  }
  function setMood(kind,duration=1650){
    if(kind==='hello')hello=performance.now()+duration
    mood=kind==='hello'?'happy':kind
    emotionEnd=performance.now()+duration
  }
  function burst(index,type){particle.burst(atPoint(positions[index]),type)}
  function flatStep(seat,index){
    if(gl)return
    const badge=stage.querySelector('.flatBadge[data-seat="'+seat+'"]')
    if(!badge)return
    stage.querySelector('.space.here')?.classList.remove('here')
    spaces[index].classList.add('here')
    spaces[index].append(badge)
  }
  const cruiser=icon('patrol')
  cruiser.classList.add('cruiser')
  function clearRide(){
    cruiser.remove()
    delete stage.dataset.patrol
  }
  function escort(now,dt,quiet){
    const {patrol,seat}=trip
    trip.ms+=Math.min(85,dt)*(quiet?4:trip.backlog()?1.55:1)
    if(trip.ms>=patrol.duration)return
    // Reduced motion shows two stationary stops instead of a fast camera sweep.
    const progress=quiet?(trip.ms<patrol.duration/2?740:patrol.duration-640):trip.ms
    const r=patrol.sample(progress,c.yaw??0)
    if(stage.dataset.patrol!==r.phase){
      stage.dataset.patrol=r.phase
      document.body.classList.remove('rolling')
      $('#skipMove').hidden=false
      $('#decision').textContent=person(seat).name+' · 警车押送'
      $('#points').textContent='入狱'
      $('#message').textContent={
        approach:'警车赶来接人',board:'上车，准备出发',drive:'警车正在驶往监狱',exit:'到达监狱，准备下车',leave:'已送达监狱'
      }[r.phase]
      if(r.phase==='board'||r.phase==='exit'||quiet&&r.phase==='leave')cue('door')
      if(quiet&&r.phase==='board')cue('siren')
      if(r.phase==='drive')cue('engine')
    }
    if((r.phase==='approach'||r.phase==='drive')&&now>=(trip.siren??0)){
      cue('siren')
      trip.siren=now+530
    }
    trip.current=r.index
    if(!gl){
      flatStep(seat,r.index)
      spaces[r.index].prepend(cruiser)
    }
    return {...r,seat,ride:r,jump:r.hop,lean:0,squash:0}
  }
  function movement(now){
    if(!trip)return
    const {steps,begin,seat,done}=trip,n=steps.length-1
    if(!trip.skip&&now<begin&&!n)return
    const quiet=reduce()
    const dt=Math.max(0,now-trip.time)
    if(now>=begin){
      trip.progress=advanceHop(trip.progress,dt,trip.backlog(),quiet)
      trip.time=now
    }
    // Replace only the final forced jump. The walk to an arrest square
    // still plays in full. Cards and triple doubles start at the pawn.
    if(trip.patrol&&(trip.skip||now>=begin&&trip.progress>=n-1)){
      if(!trip.skip){
        const ride=escort(now,dt,quiet)
        if(ride)return ride
      }
      clearRide()
      trip.patrol=null
      trip.current=map.JAIL
      trip.progress=n
    }
    const elapsed=trip.skip?n:Math.min(n,trip.progress),k=Math.floor(elapsed),f=elapsed-k
    if(k>trip.last&&(now>=begin||trip.skip)){
      flatStep(seat,steps[k])
      if(k>0&&k<n){burst(steps[k],'step');cue('step')}
      if(k<n){
        document.body.classList.remove('rolling')
        $('#skipMove').hidden=false
        $('#decision').textContent=person(seat).name+' 出发啦'
        const dice=v.data.dice
        if(dice)$('#points').textContent='合计 '+(dice[0]+dice[1])+' 点'
        $('#message').textContent='第 '+(k+1)+' / '+(trip.patrol?n-1:n)+' 步　'+board[steps[k+1]].name
        cue('hop',k)
      }else if(n){
        $('#skipMove').hidden=true
        $('#message').textContent='到达'+board[steps[n]].name
        burst(steps[n],'land');cue('land')
        trip.landed=now
      }
      trip.last=k
    }
    if(k===n){
      // Give the last landing a visible frame before focusing the next turn.
      if(n&&!trip.skip&&now-trip.landed<200)return
      trip=null
      done()
      // Finishing can synchronously start another queued roll. Draw that
      // pawn at its origin, never a single frame at the new destination.
      return movement(now)
    }
    const from=positions[steps[k]],to=positions[steps[k+1]]
    const h=quiet?0:clamp((f-.1)/.78,0,1),mix=h*h*(3-2*h),arc=4*h*(1-h)
    const [dx,dz]=to.map((a,i)=>a-from[i])
    return {seat,index:steps[k],x:from[0]+dx*mix,z:from[1]+dz*mix,
      jump:arc,lift:arc*(Math.hypot(dx,dz)>1.5?1.29:.52),lean:Math.sign(dx*c.cos-dz*c.sin)*arc,
      squash:quiet?0:f<.1?sin(f*10*PI):f>.88?sin((1-f)*PI/.12):0,
      aim:quiet?from:[from[0]+dx*f,from[1]+dz*f]}
  }
  const promptBox=$('.prompt')
  let barHeight=0
  new ResizeObserver(([entry])=>barHeight=entry.target.offsetHeight).observe(promptBox)
  function camera(m,dt){
    const w=innerWidth,h=innerHeight,portrait=w<=680&&h>=w,short=h<=540||w<=850&&w>h
    const right=portrait?0:short?130:clamp(w*.18,175,255)
    const top=portrait?143:short?41:62,bottom=portrait?214:short?76:122
    const width=w-right,height=Math.max(80,h-Math.max(bottom,barHeight+18)-top)
    const yaw=overview?(portrait?PI/2:0):-.53
    const targetTilt=overview ? .95 : shot ? .91 : .692
    const tilt=reduce()||!c.scale?targetTilt:c.tilt+(targetTilt-c.tilt)*(1-Math.exp(-dt/106))
    const spanX=Math.max(...positions.map(([x])=>Math.abs(x)))*2+1.32
    const spanZ=Math.max(...positions.map(([,z])=>Math.abs(z)))*2+1.32
    let u=Math.max(12,overview?(portrait?Math.min((width-20)/spanZ,(height-20)/(spanX*.873)):Math.min((width-24)/spanX,(height-37)/(spanZ*.894))):
      Math.min(width/(portrait?3.82:7.85),height/(portrait?3.66:3.67)))
    const aim=m?.aim??positions[v.data.auction?.at??base()]
    let [x,z]=overview?[0,0]:pan??[aim[0]*(portrait?.93:.853),aim[1]*(aim[1]<0?.976:portrait?.868:.735)]
    let cy=top+height*(overview&&!portrait?.51:.535)
    if(shot){
      const path=shot.path
      x=path.x;z=path.z
      const across=Math.abs(path.dx*cos(yaw)-path.dz*sin(yaw))
      const depth=Math.abs(path.dx*sin(yaw)+path.dz*cos(yaw))*sin(tilt)
      const high=Math.max(depth*.5+1.84,(path.height+1.1)*cos(tilt)+depth*.25+.62)
      const low=depth*.5+1.05
      u=Math.min(width/(across+3.5),height/(high+low),width/(portrait?3.9:6.5))
      cy=top+height*.5+(high-low)*u*.5
    }
    const f=reduce()||!c.scale||pan&&!shot||trip?.skip?1:1-Math.exp(-dt/(shot?96:m?.ride?38:m?61:158))
    Object.assign(c,{w,h,cx:width*.51,cy:(c.cy??cy)*(1-f)+cy*f,yaw,tilt,cos:cos(yaw),sin:sin(yaw),
      x:(c.x??x)*(1-f)+x*f,z:(c.z??z)*(1-f)+z*f,scale:c.scale*(1-f)+u*f})
    const dpr=Math.min(devicePixelRatio,portrait?1.8:1.35,Math.sqrt(2300000/(w*h)))
    const cw=Math.round(w*dpr),ch=Math.round(h*dpr)
    if(canvas.width!==cw||canvas.height!==ch){
      fx.width=canvas.width=cw;fx.height=canvas.height=ch
    }
    const token=[w,h,height,c.x.toFixed(4),c.z.toFixed(4),c.scale.toFixed(3),c.tilt.toFixed(4),c.cy.toFixed(2),overview,m?.index??v.data.auction?.at??base()].join()
    if(token===lastMap)return
    lastMap=token
    stage.classList.toggle('wide',overview)
    stage.style.setProperty('--unit',Math.round(c.scale)+'px')
    for(let i=0;i<spaces.length;i++){
      const [a,b]=project(...atPoint(positions[i])),el=spaces[i]
      const visible=a>-c.scale&&b>-c.scale&&a<w+c.scale&&b<h+c.scale
      el.hidden=!visible
      if(visible){
        el.style.transform='translate('+Math.round(a)+'px,'+Math.round(b)+'px) translate(-50%,-50%)'
        el.classList.toggle('here',i===(m?.index??v.data.auction?.at??base()))
      }
    }
  }
  function actors(m,t,now){
    const s=v.data,add=moving.group()
    const path=shot?.path
    const atOf=p=>p.seat===path?.from?path.fromAt:p.seat===path?.to?path.toAt:p.at
    let origin,destination
    if(m?.ride)patrolCar(moving,m.ride,t,reduce())
    const group=new Map()
    for(const p of living(s)){
      const at=atOf(p)
      if(!group.has(at))group.set(at,[])
      if(p.seat!==m?.seat)group.get(at).push(p.seat)
    }
    const current=m?.seat??activeSeat(s)
    const side=path&&(Math.sign(path.dx*c.cos-path.dz*c.sin)||
      Math.sign(group.get(path.toAt)?.indexOf(path.to)-group.get(path.fromAt)?.indexOf(path.from))||1)
    for(const [seat,marker]of pawns){
      const p=person(seat),self=current===seat,at=atOf(player(s,seat)),all=group.get(at),n=all.length,idx=all.indexOf(seat)
      const movingNow=m?.seat===seat
      const scale=movingNow||n===1?(overview&&!shot ? .69 : .99):n===2?.76:n===3?.577:n>=5?.51:.57
      const back=n>=4&&idx<Math.floor(n/2),count=n<4?n:back?Math.floor(n/2):Math.ceil(n/2)
      const dx=movingNow?0:(idx-(n>=4&&!back?Math.floor(n/2):0)-(count-1)*.5)*scale*.91
      const dz=movingNow?0:(n>=4?(back?-.49:.39):s.lands[at].level?.22:0)
      const x=movingNow?m.x:positions[at][0]+dx*c.cos+dz*c.sin,z=movingNow?m.z:positions[at][1]-dx*c.sin+dz*c.cos
      const pose=path?throwPose(path,shot.frame,seat,side):null
      const y=movingNow?m.lift:pose?.jump*.29||0
      const [px,py]=project(x,y,z)
      marker.hidden=px<-c.scale||px>c.w+c.scale||py<0||py>c.h+c.scale
      if(marker.hidden)continue
      const aboard=movingNow&&m.ride?m.aboard:0
      const size=scale*(self?1.06:1)*(1-.34*aboard)
      if(seat===path?.from)origin={x,y,z,size}
      if(seat===path?.to)destination={x,y,z,size}
      const waving=greetings.get(seat)>now&&!movingNow
      const activeMood=movingNow&&m.ride?'sad':waving?'happy':self&&emotionEnd>now?mood:''
      if(aboard<.45){
        add('shade','#051845',x,.012,z,.51*size,1,.41*size,0,0,0,-5.69+y*.35)
        add('tube',paint(p),x,.042,z,.337*size,.043,.337*size)
        add('hoop',self?'#fff894':'#fffaff',x,.085,z,.34*size,.024,.34*size,0,0,0,1)
        if(self)add('hoop','#ffcf28',x,.032,z,.473*size+.031*sin(t*5),.018,.473*size+.031*sin(t*5),0,0,0,1)
      }
      doll(moving,p,role(p),paint(p),{x,y:y+.09,z,size,yaw:c.yaw,look:c.tilt*.81,t,
        mood:activeMood,wave:waving&&!reduce()?1:0,...movingNow?{jump:m.jump,squash:m.squash,lean:m.lean}:pose})
      marker.classList.toggle('acting',self)
      marker.classList.toggle('back',back&&!movingNow)
      marker.classList.toggle('crowd',n>=4&&!movingNow)
      marker.style.transform='translate('+Math.round(px)+'px,'+Math.round(py)+'px) translate(-50%,-100%)'
      marker.style.height=Math.round(c.scale*size*1.22)+'px'
      marker.style.width=Math.round(c.scale*size*.76)+'px'
    }
    if(origin&&destination)drawThrow(moving,path,shot.frame,c,origin,destination)
  }
  function draw(now){
    frame=requestAnimationFrame(draw)
    const dt=now-last
    if(!v||document.hidden||dt<(trip||drag||shot?12:reduce()?75:24))return
    last=now
    const t=reduce()?0:now*.001
    throwing(now)
    const m=movement(now)
    // Finishing a queued trip can start a throw synchronously.
    if(shot&&!shot.frame)throwing(now)
    if(gl){
      camera(m,dt)
      moving.reset()
      animateMap(moving,t,c,map,v.data)
      actors(m,t,now)
      gl.draw(c,t,[...environment,path,lots,moving])
      particle.render(c,project,t,now,m?.ride)
    }
    if((!lastHero||!reduce()&&now-lastHero>77)&&heroCanvas instanceof HTMLCanvasElement){
      portraits.draw(heroCanvas,heroPerson,role(heroPerson),paint(heroPerson),false,t,emotionEnd>now?mood:'',hello>now&&!reduce()?1:0)
      lastHero=now
    }
  }
  return {spaces,sync,move,toss,burst,setMood,greet,focus,skip:()=>{if(trip)trip.skip=true},cancel:()=>{trip=null;clearRide();clearThrow()}}
}
