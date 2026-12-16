// Render-only journey. Never feed the patrol route into payroll or landing rules.
const {sin,cos,PI}=Math
const clip=t=>Math.max(0,Math.min(1,t))
const ease=t=>t*t*(3-2*t)
export function patrolRoute(map,from){
  const {positions,JAIL}=map,n=positions.length
  const forward=(JAIL-from+n)%n,dir=forward<=n/2?1:-1
  const distance=Math.min(forward,n-forward),travel=950+distance*80
  const tile=k=>(from+dir*k+n)%n
  function point(d){
    const i=Math.floor(d),u=d-i,a=positions[tile(i)],b=positions[tile(i+1)]
    return [a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u]
  }
  function sample(ms,yaw){
    const arrive=clip(ms/740),board=clip((ms-740)/480),drive=clip((ms-1220)/travel)
    const exit=clip((ms-1220-travel)/480),leave=clip((ms-1700-travel)/640)
    const phase=arrive<1?'approach':board<1?'board':drive<1?'drive':exit<1?'exit':'leave'
    const aboard=ease(board)-ease(exit)
    const d=-3.5*(1-arrive)**2+distance*ease(drive)+3.5*leave**2
    const [x,z]=point(d),[u,v]=point(d-.32),[a,b]=point(d+.32)
    const heading=Math.atan2(a-u,b-v)
    // Pull over alongside the pawn at either end and ease into corners.
    const offset=.91*(1-sin(PI*drive))*(arrive-leave)
    const carX=x*.72+(u+a)*.14-offset*cos(yaw)
    const carZ=z*.72+(v+b)*.14+offset*sin(yaw)
    const [px,pz]=positions[drive<.5?from:JAIL]
    const hop=sin(aboard*PI)
    const riderX=carX-.39*sin(heading),riderZ=carZ-.39*cos(heading)
    const index=tile(Math.round(clip(d/Math.max(1,distance))*distance))
    return {phase,index,aboard,drive,hop,heading,carX,carZ,d,
      x:px+(riderX-px)*aboard,z:pz+(riderZ-pz)*aboard,
      lift:.33*aboard+.52*hop,aim:[px+(carX-px)*aboard,pz+(carZ-pz)*aboard]}
  }
  return {sample,duration:2340+travel}
}

// A small open-back patrol car. The passenger is the player's actual pawn.
export function patrolCar(mesh,r,t,quiet){
  const navy='#15336b',rim='#a9ccea',white='#f6fbff',gold='#ffbf26'
  const add=mesh.group(r.carX,.026,r.carZ,1,r.heading)
  add('shade','#080a26',0,.01,0,.58,1,1,0,0,0,-5.7)
  add('slab',navy,0,.2,0,.37,.115,.734)
  add('slab',white,0,.327,0,.379,.117,.734)
  add('slab','#205bc3',0,.329,0,.383,.042,.742)
  add('box',navy,0,.44,-.36,.31,.035,.29)
  add('box',white,0,.509,-.675,.366,.099,.05)
  add('box',navy,0,.611,-.675,.37,.021,.055)
  add('slab','#15346b',0,.542,.182,.34,.16,.271)
  add('slab','#39a8df',0,.552,.19,.349,.106,.275,0,0,0,2)
  add('slab',white,0,.702,.182,.365,.044,.285)
  add('box',navy,0,.755,.148,.31,.035,.078)
  add('box',navy,0,.28,.74,.16,.064,.017)
  for(const side of [-1,1]){
    add('box',white,side*.335,.512,-.36,.04,.096,.305)
    add('box',navy,side*.335,.611,-.36,.043,.021,.306)
    const active=!quiet&&sin(t*16)*side>0
    const light=side>0?(active?'#6cffff':'#1463ed'):(active?'#ff7978':'#d71935')
    add('box',light,.16*side,.826,.15,.142,.062,.083,0,0,0,active?1:3)
    add('box',white,.35*side,.544,.11,.018,.149,.018)
    add('ball','#fff488',side*.262,.31,.732,.087,.066,.026,0,0,0,1)
    add('box','#ff4354',side*.255,.32,-.73,.081,.051,.028,0,0,0,1)
    add('tube',gold,.39*side,.325,0,.105,.016,.105,PI/2)
    add('box',white,.411*side,.33,0,.012,.054,.054,0,PI/4)
    for(const end of [-1,1]){
      add('tube','#18213a',side*.351,.159,end*.457,.162,.07,.162,PI/2)
      add('tube',rim,side*.429,.159,end*.457,.098,.014,.098,PI/2)
      add('box',navy,side*.445,.159,end*.457,.01,.022,.081,0,r.d/.162)
    }
  }
}
