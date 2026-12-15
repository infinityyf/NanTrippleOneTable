// Independent render checks, using the exact production meshes. No SDK session or live data.
import {showcase} from './combat-preview.js'
import {scene} from '../scene.js'
import {fresh} from '../kit.js'
import {region} from '../world.js'
import {enemy,leaders} from '../crews.js'
const canvas=document.querySelector('canvas'),draw=scene(canvas)
const views=[[-11,14],[95,24],[201,20],[-16,-108],[120,-94],[252,-77],[-5,14.65],[-12,9.24],[-12,5.85],[-12,7.74]]
let time=3.65
function render(i,dt=.3,position){
  const base=i<0
  const b=q.has('boss')?leaders[Number(q.get('boss'))]:null
  const map=b?b.crew:i>=0&&i<6?i:0
  const {boxes,risk,spawn}=region(map)
  const [x,z]=b?[b.x,b.z+2.6]:q.has('spawn')?spawn[0]:position||views[i]||[0,14]
  const kit={...fresh().kit,pack:true,vest:true}
  const me={...kit,x,z,a:.65,mode:'live',seat:1,dash:0}
  const enemies=b?[{...enemy(b.x,b.z,2,map,1,0,b.id),a:.4},enemy(b.x-1.85,b.z+.48,1,map,1,1),enemy(b.x+2,b.z,0,map,1,2)]:[]
  const data={map,people:[me],enemies,crates:boxes.map(([x,z],idx)=>({x,z,idx,open:false,tier:risk(x,z)>=0?1:0})).filter(a=>Math.hypot(a.x-x,a.z-z)<14),shots:[],fx:[]}
  draw({base,kit,data,focus:me,localSeat:1,time:time+=dt,width:canvas.width,height:canvas.height,rotation:.46,zoom:b?1.8:1,anchor:{x:canvas.width*.5,y:canvas.height*.48}})
}
const q=new URLSearchParams(location.search)
const idx=Number(q.get('id')??(q.has('boss')?0:-1))
canvas.width=idx<0?900:1000;canvas.height=idx<0?540:620
if(q.has('fx'))showcase(canvas,draw,q)
else if(q.has('walk')){
  let previous=0,elapsed=0
  const walk=now=>{
    const dt=previous?Math.min(.083,(now-previous)/1000):0
    previous=now;elapsed+=dt
    render(7,dt,[-12,8.51+3.6*Math.cos(elapsed*1.09)])
    requestAnimationFrame(walk)
  }
  requestAnimationFrame(walk)
}else render(idx)
if(!q.has('fx'))canvas.onclick=()=>{
  render(idx)
  const a=document.createElement('a');a.href=canvas.toDataURL('image/webp',.92);a.download='cover.webp';a.click()
}
