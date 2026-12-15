import {colors,powers} from './kit.js'
const midnight='#243438',warm='#f7ebcd',gold='#ffb337',brown='#744533',rim='#442f2a'
export function courier(g,kit,time,stride=0,kick=0,loading=0){
  const {local,box,ball,gem,tube,ring,head,bib,bill,plume,hat,jar,pouch}=g
  const skin=kit.skin||0,base=colors[skin],feather=['#17665f','#f1debd','#bd5325','#365b80'][skin]
  const jacket=kit.vest?'#465d56':['#cd7130','#426786','#40867b','#ac523a'][skin]
  const cloth=['#f0aa36','#ce4c3c','#36acaa','#f3b649'][skin]
  const idle=Math.sin(time*2.6),walk=Math.sin(time*15)*stride
  for(const side of [-1,1]){
    local(side*.174,.125+Math.max(0,walk*side)*.14,side*walk*.19,side*.12,1,()=>{
      tube(0,.075,0,.119,.208,.116,'#d97721')
      bill(0,-.042,.047,.238,.125,.385,gold)
      for(let i=-1;i<=1;i++)ball(i*.067,-.048,.166,.078,.081,.164,gold)
    },-walk*side*.28)
  }
  local(0,Math.abs(walk)*.06,-.06*kick,0,1,()=>{
    // Tail plume, down coat and contrast front placket.
    for(let i=-1;i<=1;i++)local(i*.12,.46,-.41,i*.16,1,()=>plume(0,0,0,.23,.48,.22,feather),-.81)
    bib(0,.57,0,.875,.88,.74,jacket)
    bib(0,.68,.072,.58,.634,.64,warm)
    pouch(0,.402,.025,.87,.14,.764,brown)
    pouch(0,.402,.425,.19,.105,.036,gold)
    box(0,.402,.447,.115,.059,.018,rim)
    for(const s of [-1,1]){
      local(s*.255,.629,.272,-s*-.48,1,()=>{
        pouch(0,0,0,.107,.516,.06,'#3b4033')
        pouch(0,.01,.029,.067,.49,.029,'#927040')
        box(0,-.02,.04,.105,.066,.039,'#cfa76b')
        for(let i=0;i<4;i++)box(-.024,.135-i*.043,.05,.009,.02,.008,warm)
      },-.11,s*.08)
    }
    if(kit.vest){
      pouch(0,.6,.386,.42,.28,.1,'#344944')
      for(const i of [-1,0,1])pouch(i*.126,.59,.45,.106,.21,.056,'#687b60')
    }
    // Backpack with bellows, leather flap, straps, bedroll and an enamel charm.
    local(0,.645,-.405,Math.PI,kit.pack?1.12:.87,()=>{
      pouch(0,0,0,.74,.75,.36,'#49382d')
      pouch(0,0,.018,.714,.708,.364,'#ac6536')
      pouch(0,-.11,.188,.553,.316,.147,'#693b29')
      pouch(0,-.09,.21,.516,.253,.14,'#c77f3b')
      pouch(0,.152,.164,.692,.26,.11,'#d58e43')
      for(const s of [-1,1]){
        box(s*.212,.045,.24,.076,.36,.04,brown)
        box(s*.212,.018,.267,.1,.08,.02,gold)
        box(s*.212,.018,.278,.056,.045,.01,rim)
        jar(s*.357,-.038,.022,.14,.32,.14,'#53827b')
        tube(s*.357,.13,.022,.089,.065,.089,gold)
      }
      local(0,.35,0,0,1,()=>{
        tube(0,0,0,.21,.835,.21,'#617451')
        for(const s of [-1,1]){
          tube(0,s*.23,0,.222,.066,.222,brown)
          tube(0,s*.424,0,.151,.02,.151,'#b9b46d')
        }
      },0,Math.PI/2)
      ball(0,-.081,.29,.09,.09,.025,base)
    })
    for(const s of [-1,1]){
      local(.391*s,.62,.068,0,1,()=>{
        plume(0,0,0,.28,.523,.29,feather)
        for(let i=0;i<3;i++)plume(s*.091,-.135-i*.046,-.076+i*.089,.139,.293,.13,i===2?warm:base)
        pouch(0,.08,.005,.29,.22,.32,jacket)
        tube(0,.011,.005,.294,.04,.306,cloth)
      },s===1?-1-kick*.21+loading*.64:-.31,0)
    }
    local(-.29,.86,.185,-.36,1,()=>plume(0,-.135,.216,.152,.38,.071,cloth),.22,-.31)
    tube(0,.907,0,.756,.136,.674,cloth)
    tube(0,.883,0,.759,.034,.684,'#f9cb77')
    // Independent head turn, two-part bill, eye rims, blinking lids and crest.
    local(0,1.29,.025,Math.sin(time*.81)*.09,1,()=>{
      head(0,0,0,1.104,.99,1.03,feather)
      head(0,-.128,.059,1.086,.732,.99,warm)
      for(const s of [-1,1]){
        local(s*.29,.063,.417,.46*s,1,()=>{
          ball(.008*s,.005,-.036,.33,.317,.113,feather)
          ball(0,.008,.008,.17,.2,.054,skin===1?brown:'#104342')
          const blink=time%4.4>4.29?.12:1
          ball(0,.008,.04,.129,.169*blink,.062,'#141c20')
          if(blink===1){
            ball(-.019,.047,.068,.041,.043,.018,'#ffffff',1)
            ball(.026,-.024,.067,.016,.018,.011,'#91c4bc',1)
          }
          ball(s*.022,-.121,.001,.14,.055,.036,'#f5ae74')
        },-.08,s*-.105)
      }
      bill(0,-.189,.525,.48,.108,.351,'#df7721')
      bill(0,-.153,.534,.505,.043,.391,'#873f22')
      bill(0,-.118,.529,.535,.139,.398,gold)
      for(const s of [-1,1])ball(s*.09,-.067,.583,.035,.018,.048,'#b66420')
      local(0,.391,-.035,-.13,1,()=>{
        hat(0,.021,0,1.023,.404,.925,skin===2?'#31484b':'#536456')
        hat(0,.066,0,1.012,.393,.931,skin===2?'#3d5655':'#78805a')
        tube(0,-.07,0,1.045,.084,.969,brown)
        tube(0,-.106,0,1.064,.02,.991,'#422c20')
        hat(0,-.132,.037,1.242,.072,1.213,'#4a563c')
        hat(0,-.117,.041,1.216,.07,1.198,'#9c9b64')
        for(let i=0;i<30;i++){
          const a=i*Math.PI/15
          local(.51*Math.sin(a),-.047,.476*Math.cos(a),a,1,()=>box(0,0,0,.04,.009,.01,'#d6ba7e'))
        }
        local(0,.027,.461,0,1,()=>{
          tube(0,0,0,.224,.055,.224,brown)
          tube(0,.029,0,.19,.024,.19,gold)
          tube(0,.043,0,.139,.018,.139,feather)
          box(0,.057,0,.025,.02,.117,warm)
          box(0,.06,0,.096,.02,.026,warm)
        },1.37)
        if(kit.helmet){
          hat(0,.008,0,1.13,.584,1.044,kit.helmet===129?'#424d49':'#666c51')
          tube(0,-.189,0,1.151,.075,1.032,midnight)
          for(const s of [-1,1])pouch(.506*s,-.235,.01,.124,.166,.311,midnight)
        }
      },.05,-.08)
      if(kit.headset)for(const s of [-1,1]){
        pouch(.537*s,.071,0,.196,.349,.237,midnight)
        pouch(.595*s,.071,0,.117,.297,.211,'#637060')
      }
      if(kit.visor){
        for(const s of [-1,1])local(.268*s,.084,.475,s*.476,1,()=>{
          pouch(0,0,0,.419,.249,.088,midnight);pouch(0,0,.041,.372,.214,.066,'#47605d')
          box(-.062,.052,.078,.124,.014,.015,'#a1c3c0')
        })
        box(0,.098,.545,.24,.044,.042,midnight)
      }
    },.028*idle-kick*.079+loading*.13)
    // Stylised inventory prop. Visual variants have a distinct length, finish and outline.
    local(.348,.633-.059*loading,.515-.134*kick,-.206-.52*loading,.94,()=>{
      const t=kit.tool,paint=['#4a5351','#58604c','#936137','#363e3f'][t%4],len=t===0?.341:.556+(t%4)*.061
      pouch(0,0,0,.201,.193,len,midnight)
      pouch(0,.031,.014,.21,.1,len*.91,paint)
      box(0,-.116,-.08,.097,.17,.14,brown)
      box(0,.122,.093,.093,.064,.176,midnight)
      if(t)box(0,-.141,.127,.126,.207,.12,paint)
      local(0,0,len*.59,0,1,()=>{
        tube(0,0,0,.113,t?.431:.202,.113,midnight)
        tube(0,.06,0,.124,.076,.124,paint)
      },Math.PI/2)
      for(let i=0;i<4;i++)box(.103,.041,.031+i*.044,.012,.041,.016,midnight)
    },-.06-.23*kick+.46*loading,loading*.42)
  })
}
import {crews} from './crews.js'
export function sentry(g,e,t){
  const {local,tube,plume,ball,box,hat,ring,head,bill,bib,pouch}=g
  const {coat,trim}=crews[e.crew],boss=e.boss>=0,chief=boss&&e.boss%2===1
  const color=boss?['#213e51','#97522d','#414c52','#536880','#34605f','#41384a'][e.crew]:coat
  const fur=['#967e63','#986736','#84624d','#c4bbb1','#828d76','#745b5e'][e.crew]
  const w=Math.sin(t*(e.rush?21:12)+e.idx)*(e.wind?.008:.12)
  for(const s of [-1,1]){
    bill(.144*s,.109,.067+w*s,.235,.159,.351,'#ba6922')
    tube(s*.153,.198,0,.11,.196,.109,brown)
  }
  bib(0,.541,0,.804,.757,.706,color)
  pouch(0,.49,.031,.747,.362,.772,'#343d38')
  for(let i=-1;i<=1;i++)pouch(i*.157,.537,.406,.135,.24,.111,color)
  for(const s of [-1,1])plume(.345*s,.579,.084,.239,.469,.337,'#624939')
  head(0,1.134,.006,1.028,.891,.932,fur)
  head(0,1.012,.067,.996,.593,.903,'#ceb487')
  bill(0,.962,.513,.411,.161,.304,'#db862b')
  for(const s of [-1,1]){
    ball(s*.245,1.188,.421,.106,.155,.069,midnight)
    local(.246*s,1.267,.439,0,1,()=>box(0,0,0,.194,.049,.06,midnight),0,s*.41)
  }
  const cap=e.crew===2?'#d48622':e.crew===1?'#b98f4b':e.crew===4?'#dbdace':color
  hat(0,1.478,-.037,1.063,.46,1.024,cap)
  tube(0,1.395,-.035,1.096,.106,1.029,trim)
  for(const s of [-1,1])pouch(.406*s,.651,.104,.198,.113,.309,trim)
  if(e.kind===2||boss){
    tube(0,.823,0,.819,.12,.762,trim)
    for(const s of [-1,1])pouch(.405*s,.74,.047,.234,.14,.324,boss?gold:color)
  }
  if(e.crew===0){
    bill(0,1.395,.407,.761,.106,.61,midnight)
    if(boss){hat(0,1.637,-.025,1.198,.36,1.083,chief?'#f1e9d3':color);tube(0,1.526,0,1.134,.038,1.048,gold)}
  }else if(e.crew===1){
    tube(0,1.351,-.04,boss?1.625:1.297,.064,boss?1.54:1.22,cap)
    if(boss)for(let i=-2;i<3;i++)plume(.385+i*.047,1.518+.067*Math.abs(i),.293,.087,.28,.11,chief?'#d5b344':'#efe2bc')
  }else if(e.crew===2){
    for(const x of [-.18,0,.18])pouch(x,1.696,-.042,.079,.12,.665,trim)
    bill(0,1.39,.403,.918,.104,.62,cap)
    if(boss)pouch(0,1.635,.461,.47,.206,.122,chief?'#417078':'#ffdda0')
  }else if(e.crew===3){
    for(const s of [-1,1])pouch(.46*s,1.278,-.014,.221,.484,.407,'#c3b297')
    tube(0,1.371,-.043,1.176,.186,1.13,'#e1d5ba')
    if(boss)ball(0,1.716,-.1,.32,.31,.32,chief?gold:'#b34b36')
  }else if(e.crew===4){
    pouch(0,.731,-.372,.57,.645,.29,'#eee9cf')
    box(0,1.54,.463,.246,.072,.045,color);box(0,1.54,.464,.078,.237,.044,color)
    if(boss)for(const s of [-1,1])plume(.292*s,.72,.278,.196,.368,.194,'#edebdb')
  }else{
    for(const s of [-1,1])pouch(s*.49,1.229,0,.17,.311,.34,midnight)
    tube(-.47,1.602,0,.034,.739,.034,midnight)
    if(boss)for(let i=-1;i<=1;i++)box(i*.151,1.686,-.01,.055,.072,.471,gold)
  }
  if(boss){
    for(let i=0;i<(chief?3:2);i++)box(-.203+i*.072,.668,.369,.054,.094,.045,i===0?'#b84c38':gold)
    local(0,1.505,.51,0,1,()=>{tube(0,0,0,.159,.035,.159,gold);tube(0,.027,0,.087,.035,.087,color)},Math.PI/2)
    if(chief||e.crew===3||e.crew===4){
      for(const s of [-1,1]){
        ball(s*.234,1.185,.447,.354,.261,.119,midnight)
        ball(s*.234,1.191,.491,.274,.19,.086,e.crew===3?'#c77833':'#427074')
        ball(s*.234-.052,1.235,.531,.072,.034,.02,'#fff6ce')
      }
      box(0,1.215,.472,.188,.039,.042,midnight)
    }
    if(e.phase===2)for(const s of [-1,1])plume(s*.33,.668,-.415,.174,.548,.097,'#ae4530')
  }
  pouch(.321,.666,.44,.155,.142,.564,midnight)
  if(e.wind)ring(0,.049,0,1.512,.5,1.512,'#ff8054',1)
}
export function chest(g,open,rich,tier=0){
  const {local,box,pouch,tube}=g
  const c=tier===3?'#6c3545':tier===2?'#374c59':rich?'#bf7236':'#607559'
  if(tier>=2)for(const s of [-1,1])pouch(.47*s,.343,.396,.115,.51,.077,gold)
  pouch(0,.335,0,1.18,.665,.815,'#363d30');pouch(0,.349,0,1.154,.584,.84,c)
  for(const s of [-1,1])box(s*.395,.36,0,.116,.65,.865,'#494431')
  local(0,.676,-.389,0,1,()=>{
    pouch(0,.043,.386,1.23,.209,.874,'#323d33')
    pouch(0,.084,.386,1.21,.172,.85,c)
    for(const s of [-1,1])box(s*.395,.116,.389,.119,.129,.868,'#544e37')
    box(0,.168,.389,.33,.021,.28,open?'#949d7e':gold)
  },open?-1.37:0)
  box(0,.491,.44,.18,.185,.04,open?'#665947':gold)
  box(0,.49,.466,.068,.074,.012,'#493f2d')
}
