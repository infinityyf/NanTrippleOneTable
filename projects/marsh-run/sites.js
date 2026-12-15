const steel='#424944',rust='#904d32',wood='#89603c',light='#f3ce77'
export function decoration(g,b,i){
  const {type:t,x,z,w,d,h}=b
  if(!['truck','tank','container','cliff','tower','local','partition','fence','tent'].includes(t))return false
  const {box,local,pouch,tube,gem,cone}=g
  local(x,0,z,0,1,()=>{
    if(t==='local'){
      const ice='#dce6de',yellow='#d99d39',paint=['#427478','#a64c2b','#c28128','#774830','#66998b','#725158'][i]
      if(i===1||i===0){
        // Striped market awning, slatted bins and fruit or coiled lines.
        for(const s of [-1,1])for(const a of [-1,1])box(1.62*s,1.2,a*.68,.11,2.4,.11,wood)
        box(0,.72,0,3.78,.17,1.74,wood)
        for(let j=0;j<10;j++){
          local(-1.81+j*.4,2.48,0,0,1,()=>box(0,0,0,.398,.115,2.12,j%2?'#f8dc9c':paint),.184)
          box(-1.81+j*.4,2.16,1.001,.397,.27,.065,j%2?'#f8dc9c':paint)
        }
        for(let n=-1;n<=1;n++){
          for(const s of [-1,1])box(n*1.085,.903,s*.579,1.03,.233,.076,'#bd8854')
          if(i)for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)
            gem(n*1.085+a*.289,1.015+.06*(a*b),b*.314,.312,.331,.341,n===1?'#8eaf51':n===0?'#dc6930':'#edb344')
          else for(let j=0;j<4;j++)g.ring(n*1.085,.838+j*.108,0,.882,2.28,.847,n?yellow:ice)
        }
      }else if(i===3){
        // Spruce logs with pale end grain, strap bands and snow caps.
        for(const s of [-1,1])box(s*1.1,.134,0,.258,.263,1.842,wood)
        for(let row=0;row<3;row++)for(let j=0;j<4-row;j++){
          local(0,.487+row*.388,(j-(3-row)*.5)*.448,0,1,()=>{
            tube(0,0,0,.464,3.635,.451,j%2?wood:'#6b4636')
            for(const a of [-1,1]){
              tube(0,1.828*a,0,.391,.027,.396,'#d1a075')
              tube(0,1.202*a,0,.476,.085,.477,steel)
            }
          },0,1.571)
          if(row===2)g.pouch(0,1.475,(j-.5)*.45,3.66,.187,.536,ice)
        }
        for(const a of [-1,1])local(-1.3+a*.241,1.33,.799,0,1,()=>{
          g.pouch(0,0,0,.186,2.667,.137,a===1?rust:yellow);box(0,.076,.081,.207,.44,.125,steel)
          box(0,1.023,.071,.179,.167,.044,ice)
        },0,.18)
      }else if(i===2){
        // Oversize cable reels, paired uprights and hazard stripes.
        for(let a=-1;a<=1;a++)local(a*1.196,.731,0,0,1,()=>{
          tube(0,0,0,1.054,.859,1.054,steel)
          for(let j=-4;j<=4;j++)tube(0,j*.091,0,1.093,.047,1.093,paint)
          for(const s of [-1,1]){tube(0,s*.503,0,1.439,.136,1.439,wood);tube(0,s*.593,0,.357,.109,.357,steel)}
        },0,1.571)
        for(let k=-4;k<=4;k++)box(k*.41,.19,.805,.405,.358,.162,k%2?yellow:steel)
      }else if(i===4){
        for(const s of [-1,1])local(s*.855,0,0,0,1,()=>{
          tube(0,1.037,0,1.553,2.063,1.553,paint)
          for(const j of [.16,1.39,2.06])tube(0,j,0,1.605,.122,1.605,ice)
          cone(0,2.199,0,1.61,.292,1.609,steel)
          tube(0,2.448,0,.362,.291,.363,ice)
          local(0,.869,.771,0,1,()=>{tube(0,.012,0,.379,.375,.379,steel);g.ring(0,.236,0,.562,2.22,.562,rust)},1.571)
        })
        local(0,2.543,0,0,1,()=>tube(0,0,0,.188,1.82,.188,steel),0,1.571)
      }else{
        box(0,.146,0,3.76,.294,1.713,'#928873')
        for(let j=-1;j<=1;j++){
          g.pouch(j*1.172,1.16,0,1.105,1.938,1.46,paint)
          for(let k=0;k<7;k++)box(j*1.172,.619+k*.112,.728,.813,.033,.072,steel)
          box(j*1.172,1.665,.718,.605,.231,.06,yellow)
          for(const s of [-1,1])for(let k=0;k<4;k++)tube(j*1.172+s*.288,2.158+k*.092,0,.36-k*.036,.079,.36-k*.036,ice)
        }
      }
    }else if(t==='truck'){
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
