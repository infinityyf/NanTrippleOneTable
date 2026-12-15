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
  return {map,points:todo.length,landmarks:landmarks.length,huts:huts.length,annexes:annexes.length,boxes:boxes.length,exits:exits.length,guards:guards.length,bridges:bridges.length,failures}
}
if(import.meta.main)for(const i of zones.keys())console.log(JSON.stringify(audit(i)))
