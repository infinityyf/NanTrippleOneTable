// Tiny instanced WebGL2 renderer. Frames use x right, y up, z toward the camera.
const vertex=`#version 300 es
layout(location=0) in vec3 p;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 u;
layout(location=3) in vec4 v;
layout(location=4) in vec4 w;
layout(location=5) in vec4 ink;
uniform vec3 eye;
uniform vec4 lens;
uniform vec3 sun;
uniform float radius;
uniform bool depthPass;
uniform float rooms[48];
uniform float clock;
flat out float reveal;
out vec3 world,N,L;
flat out vec4 tint;
void main(){
  mat3 M=mat3(u.xyz,v.xyz,w.xyz);
  world=M*p+vec3(u.w,v.w,w.w);
  if(ink.a==5.){
    float gust=sin(world.z*.56+clock*1.18)+.4*sin(2.38*clock+world.x*.82);
    world.x+=.021*gust*max(0.,world.y-1.2);
  }
  int room=clamp(int(ink.a)-10,0,47);
  reveal=ink.a>=10.?rooms[room]:0.;
  N=normalize(M*(normal/vec3(dot(u.xyz,u.xyz),dot(v.xyz,v.xyz),dot(w.xyz,w.xyz))));
  tint=ink;
  vec3 light=normalize(vec3(-.55,1.,.46));
  vec3 east=normalize(cross(vec3(0,1,0),light));
  vec3 north=cross(light,east);
  vec2 grid=round(vec2(dot(sun,east),dot(sun,north))*768./radius);
  L=vec3(vec2(dot(world,east),dot(world,north))/radius-grid/768.,-dot(world-sun,light)/66.);
  vec3 q=world-eye;
  vec3 pixel=vec3(q.x*lens.x,(q.y*lens.w-q.z*lens.z)*lens.y,-(q.y*lens.z+q.z*lens.w)/90.);
  gl_Position=vec4(depthPass?L:pixel,1.);
  if(!depthPass&&reveal>.999)gl_Position=vec4(2.,2.,2.,1.);
}`
const fragment=`#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 world,N,L;
flat in vec4 tint;
flat in float reveal;
uniform vec4 lens;
uniform vec2 size;
uniform bool maskOnly;
uniform int feetCount;
uniform vec3 feet[12];
uniform sampler2DShadow shadowMap;
uniform sampler2D terrainMap;
uniform highp sampler2D sceneDepth;
uniform vec3 doorway;
uniform int lightCount;
uniform vec4 flare[4];
uniform vec3 eye;
uniform bool cabin;
uniform float clock;
out vec4 color;
float hash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 u=fract(p);u=u*u*(3.-2.*u);
  vec2 i=floor(p);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
}
// World-locked pigment and moving, shallow wave fronts share the same noise field.
vec3 river(vec3 pigment,vec2 p,float bank){
  float t=clock*.43;
  float swell=noise(p*.54+vec2(t,-.31*t));
  vec2 drift=vec2(p.x*.71,p.y*3.9+swell*2.2);
  float small=noise(drift+vec2(-.71*t,t));
  float wave=noise(drift*vec2(1.8,1.63)+vec2(t,t*1.24)+small*.78);
  float glint=smoothstep(.73,.91,small*.46+wave*.54);
  float foam=bank*smoothstep(.41,.79,wave+.13*swell);
  vec3 deep=mix(vec3(.135,.382,.42),vec3(.235,.585,.563),swell);
  vec3 base=mix(deep,pigment,bank*.72+.13);
  return base+vec3(.08,.12,.13)*(small-.36)+vec3(.49,.61,.56)*(.79*glint+.235*foam);
}
float shade(float nl){
  if(max(abs(L.x),abs(L.y))>.993||nl<=0.)return 1.;
  vec3 st=L*.5+.5;
  st.z-=.00019+.00043*(1.-nl);
  float s=texture(shadowMap,st)*2.;
  // Eight outer samples, linear depth comparison, with a tighter centre.
  for(int i=0;i<8;i++){
    float a=float(i)*2.39996;
    vec2 shift=vec2(cos(a),sin(a))*(.76+float(i)*.228)/1536.;
    s+=texture(shadowMap,st+vec3(shift,0.));
  }
  return s*.1;
}
// In an orthographic camera the Z difference is linear. Project a small
// world-space disk onto the view and weight only neighbours above the surface.
float ambientOcclusion(vec3 n,vec3 view){
  vec2 uv=gl_FragCoord.xy/size;
  vec3 normal=vec3(n.x,n.y*lens.w-n.z*lens.z,dot(n,view));
  float radius=cabin?.285:.55;
  float sum=0.;
  vec2 ray=vec2(.7071,.7071);
  for(int i=0;i<10;i++){
    vec2 offset=ray*radius*(.14+float(i)*.088);
    float z=texture(sceneDepth,uv+offset*lens.xy*.5).r;
    vec3 delta=vec3(offset,180.*(gl_FragCoord.z-z));
    float d=length(delta);
    float cosine=(dot(normal,delta)-.014)/max(.001,d);
    sum+=max(0.,cosine)*(1.-smoothstep(radius*.39,radius*1.42,d));
    ray=mat2(-.73737,.67549,-.67549,-.73737)*ray;
  }
  return clamp(1.-sum*.148,.61,1.);
}
void main(){
  if(maskOnly){color=vec4(0.);return;}
  vec3 n=normalize(N);
  vec3 light=normalize(vec3(-.55,1.,.46));
  vec3 view=vec3(0.,lens.z,lens.w);
  float nl=dot(n,light),sky=n.y*.5+.5;
  float vis=shade(nl);
  vec2 uv=world.xz+world.yx*vec2(.72,.2)+world.y*.53;
  float grain=noise(uv*20.)-.5;
  vec3 albedo=tint.rgb*(.99+grain*.047);
  bool ground=tint.a==4.;
  bool wet=tint.a==2.;
  if(ground){
    vec3 ink=texture(terrainMap,(world.xz+vec2(60.,180.))/vec2(360.,240.)).rgb;
    float patchy=noise(uv*.67)*.61+noise(uv*4.8)*.39;
    albedo=ink*(.884+patchy*.137+grain*.058);
    wet=ink.b>ink.r+.104&&ink.g>ink.r+.092;
    if(wet)albedo=river(ink,world.xz,smoothstep(.235,.38,ink.r));
  }else if(wet)albedo=river(albedo,world.xz,.0);
  float cloud=cabin?1.:.86+.17*smoothstep(.16,.76,noise(world.xz*.061+vec2(clock*.022,.0)));
  vec3 ambient=mix(vec3(.50,.391,.335),vec3(.635,.717,.829),sky);
  float wrap=smoothstep(-.27,.44,nl);
  vec3 lit=albedo*(ambient+vis*cloud*(.36*max(nl,0.)+.149*wrap)*vec3(1.16,.966,.705));
  lit+=vec3(.036,.055,.075)*(1.-vis)*sky;
  if(!ground&&!wet){
    float rim=pow(1.-clamp(dot(n,view),0.,1.),3.);
    float spec=max(dot(n,normalize(light+view)),0.);
    float polish=smoothstep(.06,.64,albedo.b-albedo.r+.21);
    float gloss=mix(.054,.185,polish)*pow(spec,14.+50.*polish);
    lit+=vec3(1.,.924,.757)*vis*(gloss+rim*wrap*(cabin?.154:.087));
    lit+=vec3(.048,.07,.08)*rim*(1.-wrap);
    if(tint.a==5.)lit+=vec3(.122,.103,.018)*sky*sky;
    if(tint.a==3.||tint.a==5.)lit*=.745+.255*smoothstep(.0,1.26,world.y);
  }
  if(world.y<.26&&n.y>.65){
    float contact=0.;
    for(int j=0;j<12;j++){
      if(j>=feetCount)break;
      vec2 v=(world.xz-feet[j].xy)*feet[j].z;
      contact=max(contact,max(0.,1.-dot(v,v)));
    }
    lit*=1.-contact*contact*.37;
  }
  if(!wet&&tint.a<10.)lit*=ambientOcclusion(n,view);
  if(cabin){
    vec3 delta=(world-vec3(0.,2.59,-2.79))*vec3(.56,1.,1.);
    lit+=vec3(.49,.311,.112)/(1.+dot(delta,delta)*1.83);
    float fog=smoothstep(2.,26.,eye.z-world.z);
    lit*=1.-smoothstep(1.,4.25,abs(world.x)+abs(world.z)*.69)*.38;
    lit=mix(lit,vec3(.99,.817,.596),fog*.7);
  }else{
    if(doorway.z>.0){
      vec2 v=(world.xz-doorway.xy)*vec2(.36,.22);
      lit+=doorway.z*vec3(.132,.091,.041)/(1.+dot(v,v));
      float nearPlayer=1.-smoothstep(.14,1.63,length(world.xz-eye.x));
      lit+=doorway.z*nearPlayer*albedo*(.14+.11*sky);
    }
    float farEdge=smoothstep(7.8,26.,length(world-eye));
    lit=mix(lit,vec3(.73,.815,.78),farEdge*.38);
  }
  for(int i=0;i<4;i++){
    if(i>=lightCount)break;
    vec3 delta=flare[i].xyz-world;
    float d=dot(delta,delta);
    float falloff=max(0.,1.-.185*d);
    float face=.35+.65*max(0.,dot(n,delta)*inversesqrt(.02+d));
    vec3 warm=flare[i].w>0.?vec3(1.,.53,.132):vec3(1.,.256,.103);
    lit+=warm*(.43+.57*albedo)*falloff*falloff*face*abs(flare[i].w);
  }
  if(tint.a>=6.&&tint.a<8.)lit=mix(lit,vec3(1.,.94,.78),(tint.a-6.)*.8);
  if(tint.a==1.)lit=albedo;
  vec2 screen=gl_FragCoord.xy/size-.5;
  lit*=1.-.109*smoothstep(.097,.51,dot(screen,screen));
  lit=(lit-.4)*1.038+.4;
  float opacity=1.;
  if(!cabin&&(tint.a==3.||tint.a==5.||tint.a>=10.)){
    // Signed distance from the line of sight. Fade only in front of the
    // subject and leave the curb readable where it meets the ground.
    vec3 r=world-vec3(eye.x,.98,eye.z);
    float d=length(vec2(r.x,(r.z*lens.z-r.y*lens.w)*.87));
    float front=smoothstep(-.32,.53,dot(r,view))*smoothstep(.15,.68,world.y);
    float clear=1.-smoothstep(.58,2.39,d);
    opacity=1.-.974*front*clear;
    if(tint.a>=10.){
      // A soft opening moves from the entrance across the ridge as we enter.
      float travel=clamp(length(r.xz)*.047+.052*(noise(world.xz*1.2)-.5),0.,.61);
      opacity*=1.-smoothstep(travel,travel+.39,reveal);
    }
  }
  color=vec4(lit,opacity);
}`
const TAU=Math.PI*2
// Radius profiles lofted around the vertical axis. Each row is height, width, depth and forward offset.
const profiles={
  head:[[-.49,.13,.16,.01],[-.43,.35,.33,.03],[-.29,.46,.45,.04],[-.12,.51,.49,.02],[.12,.49,.48,-.02],[.30,.425,.42,-.04],[.44,.30,.32,-.04],[.505,.14,.15,-.05],[.52,0,0,-.05]],
  bib:[[-.5,.1,.15,-.02],[-.42,.32,.32,-.01],[-.28,.45,.46,0],[-.06,.51,.5,.01],[.17,.47,.45,.035],[.34,.37,.35,.04],[.5,.29,.3,.025]],
  bill:[[-.45,.21,.19,.025],[-.32,.41,.44,.025],[-.12,.49,.5,0],[.16,.5,.47,-.04],[.25,.41,.4,-.1],[.44,.32,.28,-.22],[.5,.15,.16,-.23]],
  plume:[[-.55,0,0,-.3],[-.32,.29,.22,-.22],[-.04,.45,.4,-.04],[.22,.5,.47,.04],[.4,.35,.32,.07],[.51,0,0,.09]],
  hat:[[-.5,.46,.45,0],[-.37,.5,.5,0],[.06,.46,.46,-.025],[.34,.4,.4,-.045],[.43,.35,.35,-.045],[.5,.05,.05,-.04]],
  jar:[[-.5,.3,.3,0],[-.43,.47,.47,0],[.19,.5,.5,0],[.32,.46,.46,0],[.41,.26,.26,0],[.5,.26,.26,0]],
  pouch:[[-.49,.33,.34,0],[-.41,.47,.47,0],[.22,.5,.5,.01],[.4,.46,.45,0],[.49,.28,.3,0]]
}
function geometry(type){
  const profile=profiles[type]
  const rows=[],ring=type==='ring',cube=type==='box',ball=type==='ball'||type==='gem'
  const sides=profile?26:cube?4:type==='gem'?7:type==='ball'?14:ring?28:10
  const steps=profile?profile.length-1:ball?(type==='gem'?4:10):ring?6:1
  function point(i,j){
    const a=i/sides*TAU+(cube?Math.PI/4:0),b=j/steps
    if(profile){
      const [y,w,d,o]=profile[j]
      const edge=type==='pouch'||type==='bill'
      const bend=a=>edge?Math.sign(a)*Math.pow(Math.abs(a),type==='bill'?.74:.43):a
      return [w*bend(Math.sin(a)),y,d*bend(Math.cos(a))+o]
    }
    const h=ball?-Math.cos(b*Math.PI)*.5:ring?Math.sin(b*TAU)*.024:b-.5
    const r=cube?Math.SQRT1_2:ball?Math.sin(b*Math.PI)*.5:ring?.477+Math.cos(b*TAU)*.023:type==='cone'?.5-.455*b:.5
    return [r*Math.sin(a),h,r*Math.cos(a)]
  }
  function tri(a,b,c){
    const [x,y,z]=b.map((v,i)=>v-a[i]),[u,v,w]=c.map((v,i)=>v-a[i])
    const flat=[y*w-z*v,z*u-x*w,x*v-y*u]
    for(const p of [a,b,c]){
      let normal=type==='ball'?p:flat
      if(profile){
        const j=profile.findIndex(r=>r[0]===p[1])
        const lo=profile[Math.max(j-1,0)],hi=profile[Math.min(j+1,steps)]
        const nz=p[2]-profile[j][3],nx=p[0],len=Math.hypot(nz,nx)||1
        const steep=(lo[1]-hi[1])/(hi[0]-lo[0])
        normal=[nx/len,steep,nz/len]
      }
      rows.push(...p,...normal)
    }
  }
  for(let i=0;i<sides;i++){
    for(let j=0;j<steps;j++){
      const a=point(i,j),b=point(i+1,j),c=point(i+1,j+1),d=point(i,j+1)
      if(!ball||j)tri(a,b,c)
      if(!ball||j<steps-1)tri(a,c,d)
    }
    if(!ball&&!ring&&!profile){
      tri([0,.5,0],point(i,1),point(i+1,1))
      tri([0,-.5,0],point(i+1,0),point(i,0))
    }
  }
  if(profile){
    for(const j of [0,steps])for(let i=0;i<sides;i++){
      const [,w,d,o]=profile[j]
      if(!w||!d)continue
      for(const p of [[0,profile[j][0],o],point(i,j),point(i+1,j)])rows.push(...p,0,j?1:-1,0)
    }
  }
  return new Float32Array(rows)
}
const rgb=new Map()
export function batch(build){
  const groups=new Map()
  let M=[1,0,0,0,1,0,0,0,1,0,0,0]
  const vec=(x,y,z)=>[M[0]*x+M[3]*y+M[6]*z,M[1]*x+M[4]*y+M[7]*z,M[2]*x+M[5]*y+M[8]*z]
  function local(x,y,z,yaw,scale,fn,pitch=0,roll=0){
    const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch),e=Math.cos(roll),f=Math.sin(roll)
    const old=M,t=vec(x,y,z)
    M=[...vec(a*e+b*d*f,c*f,-b*e+a*d*f),...vec(-a*f+b*d*e,c*e,b*f+a*d*e),...vec(b*c,-d,a*c)].map(v=>v*scale)
    M.push(old[9]+t[0],old[10]+t[1],old[11]+t[2])
    fn();M=old
  }
  function draw(type,x,y,z,w,h,d,color,flag=0){
    if(!rgb.has(color)){
      const n=parseInt(color.slice(1),16);rgb.set(color,[(n>>16)/255,(n>>8&255)/255,(n&255)/255])
    }
    flag=flag||api.layer
    if(flag>=10)type='^'+type
    else if(flag===3||flag===5)type='@'+type
    if(!groups.has(type))groups.set(type,[])
    const t=vec(x,y,z)
    groups.get(type).push(M[0]*w,M[1]*w,M[2]*w,M[9]+t[0],M[3]*h,M[4]*h,M[5]*h,M[10]+t[1],M[6]*d,M[7]*d,M[8]*d,M[11]+t[2],...rgb.get(color),flag)
  }
  const api={local,layer:0}
  for(const type of ['box','ball','gem','cone','tube','ring',...Object.keys(profiles)])api[type]=(...args)=>draw(type,...args)
  build(api)
  return groups
}
export function renderer(canvas,terrain){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,powerPreference:'high-performance'})
  if(!gl)throw Error('需要 WebGL 2。请打开浏览器硬件加速后重试。')
  function shader(type,source){
    const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
    return s
  }
  function program(fs){
    const prog=gl.createProgram()
    gl.attachShader(prog,shader(gl.VERTEX_SHADER,vertex));gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(prog)
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog))
    return prog
  }
  const normal=program(fragment),depth=program('#version 300 es\nprecision highp float;void main(){}')
  const T=gl.TEXTURE_2D,F=gl.FRAMEBUFFER,B=gl.ARRAY_BUFFER
  const shadow=gl.createTexture(),fbo=gl.createFramebuffer()
  gl.bindTexture(T,shadow);gl.texStorage2D(T,1,gl.DEPTH_COMPONENT24,1536,1536)
  for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(T,param,gl.LINEAR)
  for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(T,param,gl.CLAMP_TO_EDGE)
  gl.texParameteri(T,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
  gl.bindFramebuffer(F,fbo);gl.framebufferTexture2D(F,gl.DEPTH_ATTACHMENT,T,shadow,0)
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE)
  gl.enable(gl.DEPTH_TEST)
  const contactDepth=gl.createTexture(),contactBuffer=gl.createFramebuffer()
  gl.activeTexture(gl.TEXTURE2);gl.bindTexture(T,contactDepth)
  for(const param of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(T,param,gl.NEAREST)
  for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(T,param,gl.CLAMP_TO_EDGE)
  gl.bindFramebuffer(F,contactBuffer);gl.framebufferTexture2D(F,gl.DEPTH_ATTACHMENT,T,contactDepth,0)
  gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE)
  let cw=0,ch=0
  const shapes=new Map()
  function upload(groups,cache=[]){
    let idx=0
    for(const [name,data] of groups){
      const layer=name.startsWith('^')?2:name.startsWith('@')?1:0
      const type=layer?name.slice(1):name
      if(!shapes.has(type)){
        const v=geometry(type),buffer=gl.createBuffer()
        gl.bindBuffer(B,buffer);gl.bufferData(B,v,gl.STATIC_DRAW)
        shapes.set(type,{buffer,count:v.length/6})
      }
      const g=shapes.get(type)
      const part=cache[idx]??={vao:gl.createVertexArray(),buffer:gl.createBuffer()}
      gl.bindVertexArray(part.vao)
      gl.bindBuffer(B,g.buffer)
      for(let i=0;i<2;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12)}
      gl.bindBuffer(B,part.buffer);gl.bufferData(B,new Float32Array(data),gl.DYNAMIC_DRAW)
      for(let i=2;i<6;i++){
        gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,64,(i-2)*16);gl.vertexAttribDivisor(i,1)
      }
      part.layer=layer;part.count=g.count;part.instances=data.length/16;idx++
    }
    return cache.slice(0,idx)
  }
  const floor=gl.createTexture()
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(T,floor)
  let activeMap=-1
  gl.texImage2D(T,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]))
  function useTerrain(id){
    if(activeMap===id)return
    gl.activeTexture(gl.TEXTURE1)
    gl.texImage2D(T,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,terrain(id))
    gl.generateMipmap(T);gl.activeTexture(gl.TEXTURE0);activeMap=id
  }
  for(const param of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(T,param,gl.CLAMP_TO_EDGE)
  gl.activeTexture(gl.TEXTURE0)
  const dynamic=[]
  const paint=(staticScene,actors,cam,time)=>{
    const moving=upload(actors,dynamic)
    const parts=[...staticScene,...moving]
    function draw(layer){
      for(const part of parts)if(layer===undefined||part.layer===layer){
        gl.bindVertexArray(part.vao);gl.drawArraysInstanced(gl.TRIANGLES,0,part.count,part.instances)
      }
    }
    if(cw!==canvas.width||ch!==canvas.height){
      cw=canvas.width;ch=canvas.height
      gl.activeTexture(gl.TEXTURE2);gl.bindFramebuffer(F,contactBuffer)
      gl.texImage2D(T,0,gl.DEPTH_COMPONENT24,cw,ch,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null)
      if(gl.checkFramebufferStatus(F)!==gl.FRAMEBUFFER_COMPLETE)throw Error('深度缓冲不可用')
      gl.activeTexture(gl.TEXTURE0)
    }
    for(const pass of [2,1,0]){
      const p=pass?depth:normal
      gl.useProgram(p)
      const loc=name=>gl.getUniformLocation(p,name)
      gl.bindFramebuffer(F,pass===2?fbo:pass?contactBuffer:null)
      gl.bindTexture(T,pass?null:shadow)
      gl.viewport(0,0,pass===2?1536:cw,pass===2?1536:ch)
      gl.clearColor(.99,.82,.6,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.uniform3f(loc('sun'),cam.base?0:cam.x,0,cam.base?0:cam.z)
      gl.uniform1f(loc('radius'),cam.base?5:17)
      gl.uniform1i(loc('depthPass'),+(pass===2))
      gl.uniform3f(loc('eye'),cam.x,cam.y,cam.z)
      gl.uniform4f(loc('lens'),2*cam.unit/cam.width,2*cam.unit/cam.height,cam.s,cam.c)
      gl.uniform1i(loc('cabin'),+cam.base)
      gl.uniform1i(loc('terrainMap'),1);gl.uniform1f(loc('clock'),time)
      if(pass===2){draw();continue}
      // Excluding roofs prevents an opening roof from darkening the interior.
      if(pass===1){draw(0);draw(1);continue}
      gl.uniform1i(loc('sceneDepth'),2)
      gl.uniform1i(loc('lightCount'),cam.lights.length/4)
      if(cam.lights.length)gl.uniform4fv(loc('flare[0]'),cam.lights)
      gl.uniform3fv(loc('doorway'),cam.doorway)
      gl.uniform2f(loc('size'),canvas.width,canvas.height)
      gl.uniform1fv(loc('rooms[0]'),cam.rooms)
      gl.uniform1i(loc('feetCount'),cam.feet.length/3)
      if(cam.feet.length)gl.uniform3fv(loc('feet[0]'),cam.feet)
      const mask=loc('maskOnly')
      gl.uniform1i(mask,0)
      draw(0)
      if(cam.base)continue
      // Resolve the nearest surface in each layer before blending. Overlapping
      // leaves, roof seams and their back faces must not multiply opacity.
      for(const layer of [1,2]){
        gl.colorMask(false,false,false,false);gl.uniform1i(mask,1)
        draw(layer)
        gl.colorMask(true,true,true,true);gl.uniform1i(mask,0)
        gl.depthFunc(gl.EQUAL);gl.depthMask(false)
        gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
        draw(layer)
        gl.disable(gl.BLEND);gl.depthMask(true);gl.depthFunc(gl.LESS)
      }
    }
  }
  return {upload,paint,useTerrain}
}
