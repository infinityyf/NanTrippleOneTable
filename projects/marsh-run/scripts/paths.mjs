import {region,zones} from '../world.js'
export function audit(map=0){
  const {blocked,spawn,guards,radio,boxes,exits,bridges,landmarks,visible,huts,annexes,bosses}=region(map)
  const width=721,height=481,cells=new Int32Array(width*height).fill(-1)
  const todo=[(spawn[0][1]+180)*2*width+(spawn[0][0]+60)*2]
  cells[todo[0]]=0
  for(let t=0;t<todo.length;t++){
    const i=todo[t]
    for(const j of [i-1,i+1,i-width,i+width]){
      if(cells[j]!==-1)continue
      const x=(j%width)/2-60,z=Math.floor(j/width)/2-180
      if(blocked(x,z)){cells[j]=-2;continue}
      cells[j]=cells[i]+1;todo.push(j)
    }
  }
  const failures=[]
  function check(type,list,r){
    for(const [a,b] of list){
      let ok=false
      for(let x=Math.floor(a*2)/2-r;x<=a+r&&!ok;x+=.5)
        for(let z=Math.floor(b*2)/2-r;z<=b+r&&!ok;z+=.5)
          if(Math.hypot(a-x,b-z)<=r&&cells[(z+180)*2*width+(x+60)*2]>=0&&visible({x,z},{x:a,z:b}))ok=true
      if(!ok)failures.push([type,a,b])
    }
  }
  check('spawn',spawn,.5);check('guard',guards,1);check('station',[radio],1.5);check('cache',boxes,1.5);check('exit',exits,1);check('bridge',bridges,1);check('annex',annexes,.5);check('interior',huts.map(([x,z])=>[x,z+1]),1)
  check('boss',bosses.map(b=>[b.x,b.z]),1)
  // Weighted eight-way walk over the same half-metre samples. Diagonals
  // require both adjacent cardinal cells to be clear, including at doorways.
  const first=todo[0],cost=new Float64Array(cells.length).fill(Infinity)
  const previous=new Int32Array(cells.length).fill(-1),queue=[[first]]
  cost[first]=0
  for(let bucket=0;bucket<queue.length;bucket++){
    if(!queue[bucket])continue
    for(const i of queue[bucket]){
      if(Math.floor(cost[i])!==bucket)continue
      for(const dz of [-width,0,width])for(const dx of [-1,0,1]){
        const j=i+dx+dz
        if(j===i||cells[j]<0||cells[i+dx]<0||cells[i+dz]<0)continue
        const next=cost[i]+(dx&&dz?Math.SQRT2:1)
        if(next>=cost[j])continue
        cost[j]=next;previous[j]=i
        ;(queue[Math.floor(next)]??=[]).push(j)
      }
    }
    queue[bucket]=null
  }
  const routes=exits.map(([a,b,name])=>{
    const last=Math.round((b+180)*2)*width+Math.round((a+60)*2)
    const path=[]
    for(let i=last;i>=0;i=previous[i])path.push([i%width/2-60,Math.floor(i/width)/2-180])
    const crossings=bridges.filter(([x,z,w,d])=>path.some(([u,v])=>Math.abs(u-x)<=w/2&&Math.abs(v-z)<=d/2)).length
    const minimum=Math.min(...spawn.map(([x,z])=>Math.hypot(a-x,b-z)))
    return {name,minimum:Math.floor(minimum),walk:Math.round(cost[last]/2),crossings}
  })
  return {map,routes,points:todo.length,landmarks:landmarks.length,huts:huts.length,annexes:annexes.length,boxes:boxes.length,exits:exits.length,guards:guards.length,bridges:bridges.length,failures}
}
if(import.meta.main)for(const i of zones.keys())console.log(JSON.stringify(audit(i)))
