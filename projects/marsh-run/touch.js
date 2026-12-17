import {slope} from './feedback.js'
import {items} from './kit.js'

// Distances are fractions of the pad radius. Keep the integer axes required by
// the realtime contract, with a little hysteresis on each run / walk boundary.
export function walkVector(x,y,previous={}){
  const r=Math.hypot(x,y)
  if(r<.18)return {x:0,z:0,run:false}
  const angle=Math.round(Math.atan2(y,x)*4/Math.PI)*Math.PI/4
  return {x:Math.round(Math.cos(angle))||0,z:Math.round(Math.sin(angle))||0,run:r>=(previous.run?.62:.77)}
}

// One owner for each thumb. A direct press on the scene shares the trigger
// with the right stick. Unrelated fingers must never steer or release it.
export function pointers({turn,point,trigger,move}){
  let left,right,delay,vector=null
  function update(id,x,y){
    if(id===left){
      const m=walkVector(x,y,vector||{})
      if(m.x===vector?.x&&m.z===vector.z&&m.run===vector.run)return
      vector=m
      if(!right&&(m.x||m.z))turn(Math.atan2(m.x,m.z))
      move()
    }else if(id===right?.id){
      if(right.direct)point(x,y)
      else if(Math.hypot(x,y)>=.22){
        turn(Math.atan2(x,y/slope))
        fire()
      }
    }
  }
  function fire(){
    if(!right||right.firing)return
    clearTimeout(delay)
    right.firing=true
    trigger(true)
  }
  return {
    get movement(){return vector},
    get aiming(){return !!right},
    role(id){return id===left?'walk':id===right?.id?right.direct?'scene':'shoot':null},
    start(id,role,x,y){
      if(role==='walk'){
        if(left!=null)return false
        left=id
      }else{
        if(right)return false
        right={id,direct:role==='scene'}
      }
      update(id,x,y)
      if(role==='scene')fire()
      // Give a drag from the centre time to choose a direction before firing.
      if(role==='shoot'&&!right.firing)delay=setTimeout(fire,110)
      return true
    },
    update,
    end(id,cancelled){
      if(id===left){left=undefined;vector=null;move()}
      if(id!==right?.id)return
      clearTimeout(delay)
      if(!cancelled)fire()
      const fired=right.firing
      right=null
      if(fired)trigger(false)
    },
    reset(){
      clearTimeout(delay)
      left=right=undefined
      vector=null
    },
  }
}

export function touchPanel(root){
  const button=name=>root.querySelector('[data-action="'+name+'"]')
  const use=button('interact'),dash=button('dash'),reload=button('refill')
  const slots=[button('primary'),button('secondary')]
  const supplies=['heal','cell','gel'].map(button)
  const pads={walk:root.querySelector('#walk'),shoot:root.querySelector('#shoot')}
  const centers={}
  const set=(el,key,value)=>{if(el[key]!==value)el[key]=value}
  const label=(el,value)=>set(el,'textContent',value)
  function release(role){
    const pad=pads[role]
    if(!pad)return
    delete centers[role]
    pad.classList.remove('held','sprinting')
    pad.firstElementChild.style.transform=''
    if(role==='walk')label(pad.firstElementChild,'移动')
  }
  return {
    coords(role,x,y){
      const pad=pads[role]
      if(!pad)return [x,y]
      const r=centers[role]??=pad.getBoundingClientRect()
      return [(x-r.left)*2/r.width-1,(y-r.top)*2/r.height-1]
    },
    tilt(role,x,y,run){
      const pad=pads[role]
      if(!pad)return
      const scale=72/Math.max(1,Math.hypot(x,y))
      pad.classList.add('held')
      pad.firstElementChild.style.transform='translate('+x*scale+'%,'+y*scale+'%)'
      if(role==='walk'){
        pad.classList.toggle('sprinting',run)
        label(pad.firstElementChild,run?'奔跑':'移动')
      }
    },
    release,
    reset(){release('walk');release('shoot')},
    show(me,info,action){
      set(root,'hidden',!me)
      if(!me)return
      const {kit,cd,stamina,charge,ammo,refill}=info
      const prompt=me.escape?'撤离中 '+(me.escape/1000).toFixed(1):action?.label
      set(use,'hidden',!prompt)
      set(use,'disabled',!!me.escape)
      if(prompt)label(use,prompt)
      label(reload.firstElementChild,items[me.tool][0])
      label(reload.lastElementChild,charge+' / '+ammo+(refill?'  装填中':'  装填'))
      for(const [i,slot] of slots.entries()){
        const tool=i?kit.second:kit.tool
        slot.classList.toggle('on',me.tool===tool&&kit.tool!==kit.second)
        const name=(i?'副武器':'主武器')+' · '+items[tool][0]
        if(slot.getAttribute('aria-label')!==name)slot.setAttribute('aria-label',name)
      }
      for(const [i,b] of supplies.entries()){
        const count=kit.bag.filter(n=>n===i+6).length
        label(b.firstElementChild,String(count))
        set(b,'disabled',!count)
      }
      set(dash,'disabled',cd>0||stamina<22)
      label(dash,cd>0?(cd/1000).toFixed(1)+'s':stamina<22?'乏力':'闪避')
    },
  }
}
