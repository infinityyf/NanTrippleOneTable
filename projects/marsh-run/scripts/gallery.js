// Independent render checks, using the exact production meshes. No SDK session or live data.
import {scene} from '../scene.js'
import {fresh} from '../kit.js'
import {boxes} from '../world.js'
const canvas=document.querySelector('canvas'),draw=scene(canvas)
const views=[[-11,14],[95,24],[201,20],[-16,-108],[120,-94],[252,-77],[-5,14.65],[-12,9.24],[-12,5.85],[-12,7.74]]
let time=3.65
function render(i,dt=.3,position){
  const base=i<0
  const [x,z]=position||views[i]||[0,14]
  const kit={...fresh().kit,pack:true,vest:true}
  const me={...kit,x,z,a:.65,mode:'live',seat:1,dash:0}
  const data={people:[me],enemies:[],crates:boxes.map(([x,z],idx)=>({x,z,idx,open:false})).filter(a=>Math.hypot(a.x-x,a.z-z)<14),shots:[],fx:[]}
  draw({base,kit,data,focus:me,localSeat:1,time:time+=dt,width:canvas.width,height:canvas.height,rotation:.46,zoom:1,anchor:{x:canvas.width*.5,y:canvas.height*.48}})
}
const q=new URLSearchParams(location.search)
const idx=Number(q.get('id')??-1)
canvas.width=idx<0?900:1000;canvas.height=idx<0?540:620
if(q.has('walk')){
  let previous=0,elapsed=0
  const walk=now=>{
    const dt=previous?Math.min(.083,(now-previous)/1000):0
    previous=now;elapsed+=dt
    render(7,dt,[-12,8.51+3.6*Math.cos(elapsed*1.09)])
    requestAnimationFrame(walk)
  }
  requestAnimationFrame(walk)
}else render(idx)
canvas.onclick=()=>{
  render(idx)
  const a=document.createElement('a');a.href=canvas.toDataURL('image/webp',.92);a.download='cover.webp';a.click()
}
