export function ramp(gradient,colors){
 colors.forEach((c,i)=>gradient.addColorStop(i/(colors.length-1),c))
 return gradient
}
export function linear(g,x,y,w,h,...colors){return ramp(g.createLinearGradient(x,y,x+w,y+h),colors)}
export function halo(g,x,y,r,...colors){return ramp(g.createRadialGradient(x,y,0,x,y,r),colors)}
export const brass=['#794119','#ffe8a3','#bf7937','#fbe4a2','#835125']
export function frame(g,x,y,w,h,r,fill,stroke=null,line=1){
 g.beginPath();g.roundRect(x,y,w,h,r)
 if(fill){g.fillStyle=fill;g.fill()}
 if(stroke){g.strokeStyle=stroke;g.lineWidth=line;g.stroke()}
}
export function disc(g,x,y,r,fill,stroke=null,line=1){
 g.beginPath();g.arc(x,y,r,0,Math.PI*2)
 if(fill){g.fillStyle=fill;g.fill()}
 if(stroke){g.strokeStyle=stroke;g.lineWidth=line;g.stroke()}
}
export function path(g,d,color,width=1){
 g.lineWidth=width;g.strokeStyle=color;g.stroke(new Path2D(d))
}
export function rand(seed=7345){
 return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}
export function corners(g,w,h,draw){
 for(const sx of [-1,1])for(const sy of [-1,1]){
  g.save();g.translate(sx<0?w:0,sy<0?h:0);g.scale(sx,sy)
  draw()
  g.restore()
 }
}
export function slab(g,w,h,pad,color){
 const gold=linear(g,0,0,w,h,...brass)
 const inset=(v,r,f,s,l)=>frame(g,v,v,w-v*2,h-v*2,r,f,s,l)
 inset(1,18,linear(g,0,0,0,h,'#ffe9b1',color,'#371b11',color,'#120908'))
 inset(4,16,linear(g,0,0,w,h,color,'#130e11',color,'#150e0f',color),gold,2)
 inset(8,12,null,'#030409',2)
 inset(11,10,null,gold,1.3)
 inset(pad-6,4,null,'#080608',5)
 inset(pad-3,3,null,gold,3.5)
}
