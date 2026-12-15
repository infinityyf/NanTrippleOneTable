const steel='#424944',rust='#904d32',wood='#89603c',light='#f3ce77'
export function decoration(g,b,i){
  const {type:t,x,z,w,d,h}=b
  if(!['truck','tank','container','cliff','tower','partition','fence','tent'].includes(t))return false
  const {box,local,pouch,tube,gem,cone}=g
  local(x,0,z,0,1,()=>{
    if(t==='truck'){
      const paint=i===0?'#577774':i===3?'#99a9a3':'#817748'
      box(0,.55,0,w,.42,d,steel);pouch(-1.46,1.06,0,1.76,.95,d,paint)
      pouch(-1.23,1.67,0,1.33,.811,d-.066,'#344c4e');box(-1.184,2.056,0,1.471,.13,d,paint)
      box(.844,.849,0,2.912,.214,d,wood)
      for(const s of [-1,1]){
        box(.857,1.148,s*1.01,2.87,.64,.103,paint)
        for(let j=0;j<5;j++)box(-.4+j*.616,1.17,s*1.074,.065,.644,.042,steel)
        box(-1.185,1.572,s*1.062,.067,.96,.058,paint)
        box(-2.339,.928,s*.721,.065,.229,.266,light)
        for(const a of [-1.53,1.51])local(a,.396,s*1.05,0,1,()=>{
          tube(0,0,0,.791,.37,.791,'#26272a')
          tube(0,.194*s,0,.418,.048,.418,'#818578')
          tube(0,.23*s,0,.23,.067,.23,steel)
        },Math.PI/2)
      }
      box(1.232,1.288,.235,1.29,.682,1.036,wood);box(1.25,1.422,.233,.12,.437,1.068,steel)
    }else if(t==='tank'){
      tube(0,1.89,0,3.41,3.78,3.41,i===3?'#c2d2c8':'#9fa293')
      for(let j=0;j<5;j++)tube(0,.22+j*.814,0,3.46,.116,3.46,j===3?rust:steel)
      cone(0,4.028,0,3.508,.628,3.508,'#798179');tube(0,4.443,0,.563,.239,.563,steel)
      for(const s of [-1,1])tube(s*.266,2.142,1.737,.079,4.284,.079,steel)
      for(let j=0;j<13;j++)box(0,j*.321+.214,1.754,.56,.071,.082,steel)
    }else if(t==='tower'){
      for(const a of [-1,1])for(const s of [-1,1]){
        tube(a*.908,2.392,s*.907,.174,4.784,.174,steel)
        local(0,1.91,s*.906,0,1,()=>box(0,0,0,.12,3.88,.15,wood),0,a*.495)
      }
      box(0,3.674,0,2.41,.218,2.413,wood);box(0,4.045,0,2.214,.539,2.214,i===0?rust:steel)
      box(0,5.027,0,2.775,.152,2.775,steel)
      tube(.52,5.744,-.332,.086,1.37,.086,steel)
      gem(.52,6.434,-.332,.218,.227,.218,'#ff592f',1)
    }else if(t==='container'){
      const paint=[rust,'#3f6769','#a28338','#6c796c'][Math.abs(Math.floor(x+z))%4]
      box(0,h*.5,0,w,h,d,paint)
      for(let j=0;j<16;j++)box(-2.727+j*.361,h*.5,0,.104,h+.087,d+.088,paint)
      for(const s of [-1,1]){
        box(0,h*.5,s*1.278,1.328,.563,.042,'#c8bea1')
        for(const a of [-.87,-.366,.366,.87])box(s*2.938,h*.5,a,.085,h+.04,.072,steel)
      }
    }else if(t==='partition'){
      box(0,1,0,w,2,d,i===4?'#94afaa':'#9c7f54',3);box(0,2.02,0,w+.07,.18,d+.074,steel,3)
    }else if(t==='tent'){
      for(const a of [-1,1])local(a*1.104,1,0,0,1,()=>{
        box(0,0,0,3.087,.123,3.62,i===3?'#b47242':'#636b42',3)
        for(const s of [-1,1])box(0,.069,s*1.36,3.11,.073,.115,wood,3)
      },0,-a*.743)
      box(0,2.112,0,.132,.114,3.863,wood)
      box(0,.255,0,3.55,.47,3.16,'#665331')
    }else if(t==='fence'){
      local(0,0,0,w>d?0:1.571,1,()=>{
        const l=Math.max(w,d)
        for(const s of [-1,0,1])box(s*(l-.19)/2,.576,0,.186,1.152,.21,wood)
        for(const y of [.34,.87])box(0,y,0,l,.19,.143,'#b28957')
      })
    }else{
      gem(0,h*.46,0,w*1.48,h*1.33,d*1.37,i===5?'#766350':'#76796b',3)
      gem(.33,h*.68,.11,w*.976,h*.881,d*.926,i===3?'#e6ebe2':'#938671',3)
    }
  })
  return true
}
