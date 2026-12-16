// Instanced, orthographic WebGL2 renderer. All units are board spaces.
// The same model and lighting also draw the transparent portraits.
const {sin,cos,PI}=Math, tau=2*PI
function shape(){
  const v=[],i=[]
  function surface(cols,rows,point){
    const base=v.length/6
    for(let row=0;row<=rows;row++)for(let col=0;col<=cols;col++){
      v.push(...point(col/cols,row/rows,col,row))
      if(row&&col){
        const k=base+row*(cols+1)+col
        i.push(k-cols-2,k-cols-1,k,k-cols-2,k,k-1)
      }
    }
  }
  return {v,i,surface}
}
function lathe(n,profile){
  const m=shape()
  m.surface(n,profile.length-1,(u,v,j,i)=>{
    const [r,y,nr,ny]=profile[i],a=u*tau
    return [r*cos(a),y,r*sin(a),nr*cos(a),ny,nr*sin(a)]
  })
  return m
}
const sphere=(n,m)=>lathe(n,Array.from({length:m+1},(_,i)=>{
  const a=(i/m-.5)*PI
  return [cos(a),sin(a),cos(a),sin(a)]
}))
function slab(radius){
  const m=shape(),cuts=5,n=cuts+1
  const profile=[[0,-1,0,-1],[.92,-1,0,-1],[1,-.52,1,0],[1,.42,1,0],[.96,.88,.72,.69],[.92,1,0,1],[0,1,0,1]]
  m.surface(n*4,6,(_,v,j,i)=>{
    const a=Math.floor(j/n)*PI/2,b=a+j%n*PI/(2*cuts)
    const [r,y,nr,ny]=profile[i],c=(1-radius)*r
    return [c*Math.sign(cos(a+.7))+radius*r*cos(b),y,c*Math.sign(sin(a+.7))+radius*r*sin(b),cos(b)*nr,ny,sin(b)*nr]
  })
  return m
}
function cube(){
  const m=shape()
  for(let axis=0;axis<3;axis++)for(const side of [1,-1]){
    m.surface(1,1,(u,v)=>{
      const p=[0,0,0],n=[0,0,0]
      p[axis]=n[axis]=side
      p[(axis+1)%3]=u*2-1
      p[(axis+2)%3]=v*2-1
      return [...p,...n]
    })
  }
  return m
}
function meshes(){
  const plane=shape()
  plane.surface(1,1,(u,v)=>[u*2-1,0,v*2-1,0,1,0])
  return {block:cube(),ball:sphere(16,12),pearl:sphere(32,22),bud:sphere(9,6),slab:slab(.21),box:slab(.065),
    tube:lathe(20,[[0,-1,0,-1],[1,-1,0,-1],[1,-1,1,0],[1,1,1,0],[1,1,0,1],[0,1,0,1]]),
    cone:lathe(20,[[0,-1,0,-1],[1,-1,0,-1],[1,-1,1,.48],[.07,1,1,.48]]),
    hoop:lathe(30,Array.from({length:9},(_,i)=>[.91+.09*cos(i*PI/4),sin(i*PI/4),cos(i*PI/4),sin(i*PI/4)])),
    plane,ground:plane,shade:plane}
}
function basis(yaw,pitch,roll){
  const a=cos(yaw),b=sin(yaw),c=cos(pitch),d=sin(pitch),e=cos(roll),f=sin(roll)
  return [a*e+b*d*f,c*f,a*d*f-b*e,b*d*e-a*f,c*e,b*f+a*d*e,b*c,-d,a*c]
}
const colors=new Map()
const rgb=c=>{
  if(!colors.has(c)){
    const v=parseInt(c.slice(1),16)
    colors.set(c,[(v>>16)/255,(v>>8&255)/255,(v&255)/255])
  }
  return colors.get(c)
}
export function batch(){
  const data={}
  function reset(){for(const key in data)data[key].count=0}
  function group(x=0,y=0,z=0,size=1,yaw=0,pitch=0,roll=0){
    const a=basis(yaw,pitch,roll).map(k=>k*size)
    return function add(kind,color,ox,oy,oz,w,h,d,rz=0,rx=0,ry=0,material=0){
      const dest=data[kind]??={count:0,buffer:new Float32Array(16*32)}
      let out=dest.buffer,k=dest.count++*16
      if(k>=out.length){
        dest.buffer=new Float32Array(k*2)
        dest.buffer.set(out)
        out=dest.buffer
      }
      const b=basis(ry,rx,rz)
      for(let j=0;j<3;j++){
        for(let i=0;i<3;i++){
          const s=i*3
          out[k+i*4+j]=(a[j]*b[s]+a[j+3]*b[s+1]+a[j+6]*b[s+2])*(i===0?w:i===1?h:d)
        }
        out[k+3+j*4]=a[j]*ox+a[j+3]*oy+a[j+6]*oz+(j===0?x:j===1?y:z)
      }
      out.set(rgb(color),k+12)
      out[k+15]=material
    }
  }
  return {group,reset,data}
}
const vertex=`#version 300 es
layout(location=0) in vec3 vertex;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 ax;
layout(location=3) in vec4 ay;
layout(location=4) in vec4 az;
layout(location=5) in vec4 ink;
uniform vec3 rightV,upV,look,center;
uniform vec4 projection;
uniform bool shadowPass;
uniform float cutaway;
uniform float time;
out vec3 N,P;
out vec2 uv;
flat out vec4 pigment;
void main(){
  mat3 axes=mat3(ax.xyz,ay.xyz,az.xyz);
  P=axes*vertex+vec3(ax.w,ay.w,az.w);
  if(cutaway>0.)
    P.y=mix(P.y,(P.y+.2)*.36-.2,cutaway);
  vec3 rel=P-center;
  vec2 xy=vec2(dot(rightV,rel),dot(upV,rel));
  gl_Position=vec4(xy*projection.xy+projection.zw,-dot(rel,look)*.018,1.);
  if(shadowPass)gl_Position=vec4((P.xz+vec2(.7,-.37)*P.y)/12.,-P.y*.115,1.);
  N=axes*(normal/vec3(dot(ax.xyz,ax.xyz),dot(ay.xyz,ay.xyz),dot(az.xyz,az.xyz)));
  pigment=ink;
  uv=vertex.xz*.5+.5;
  if(ink.a>=10.&&rightV.z<-.99)uv=vec2(1.-uv.y,uv.x);
}`
const fragment=`#version 300 es
precision highp float;
in vec3 P,N;
in vec2 uv;
flat in vec4 pigment;
uniform vec3 look;
uniform float time;
uniform sampler2D atlas;
uniform highp sampler2DShadow sun;
uniform bool shadowPass,litCity;
uniform vec2 resolution;
out vec4 pixel;
float sunlight(){
  if(!litCity)return 1.;
  vec3 coords=vec3((P.xz+vec2(.7,-.37)*P.y)/24.+.5,.5-P.y*.0575-.0019);
  float sum=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)
    sum+=texture(sun,coords+vec3(float(x),float(y),0.)*.00066);
  return sum/9.;
}
void main(){
  float m=pigment.a;
  vec3 color=pigment.rgb;
  if(shadowPass){pixel=vec4(1.);return;}
  vec3 daylight=mix(vec3(.55,.63,.81),vec3(1.,.994,.978),sunlight());
  if(m==-2.){
    vec2 p=P.xz;
    float swell=sin(p.y*4.+time*1.4+sin(p.x*2.))+sin(p.x*2.3+p.y*5.-time);
    float ripple=smoothstep(1.74,1.95,swell);
    pixel=vec4((color+vec3(.05,.052,.03)*swell+vec3(.52,.46,.24)*ripple)*daylight,1.);return;
  }
  if(m==-3.){
    vec2 st=fract(P.xz);
    float line=step(.974,max(st.x,st.y));
    float pulse=smoothstep(.8,1.,sin((P.z+P.x)*.8+time*1.7));
    pixel=vec4((color+vec3(.05,.36,.52)*line*(.4+pulse))*daylight,1.);return;
  }
  if(m==-1.){
    vec2 st=gl_FragCoord.xy/resolution;
    vec2 grid=abs(fract(P.xz*1.72)-.5);
    float cracks=smoothstep(.48,.494,max(grid.x,grid.y));
    float grain=fract(sin(dot(gl_FragCoord.xy,vec2(13.34,74.32)))*43758.54);
    pixel=vec4((color-.043*cracks+.021*grain)*daylight,1.);return;
  }
  if(m< -4.){
    float d=length(uv*2.-1.);
    pixel=vec4(color,(1.-smoothstep(.08,1.,d))*(-m-5.));return;
  }
  if(m>=10.){
    float n=m-10.;
    vec2 coord=(vec2(mod(n,8.),floor(n/8.))+.006+.988*uv)/8.;
    pixel=texture(atlas,coord);
    if(pixel.a<.5)discard;
    pixel.rgb*=mix(daylight,vec3(1.),.33);
    return;
  }
  vec3 n=normalize(N),l=normalize(vec3(-.58,1.,.32));
  float diffuse=dot(n,l),facing=clamp(dot(n,look),0.,1.);
  float gloss=clamp(dot(n,normalize(l+look)),0.,1.);
  vec3 lit=color*(vec3(.72,.68,.8)+vec3(.42,.45,.36)*diffuse);
  if(litCity)lit*=.91;
  lit+=vec3(.09,.045,.16)*max(0.,-n.y)+.045*color;
  lit+=vec3(.2,.53,.65)*pow(1.-facing,3.)*(.35+.65*max(0.,n.y));
  lit+=vec3(.24,.23,.19)*pow(gloss,36.)+.08*pow(gloss,8.);
  if(m==1.)lit=color*1.08+.08*pow(gloss,9.);
  if(m==2.){
    // Blue glass catches diagonal strips of sky between the mullions.
    float glint=fract(dot(P,vec3(.57,.47,.51)));
    lit=mix(color*vec3(.75,.85,1.),vec3(.79,.965,1.),.14+.16*sin(P.y*2.)+.23*step(.7,glint));
    lit*=.8+.18*abs(n.z);
  }
  if(m==4.)lit=color*(.8+.23*dot(n,l));
  if(m!=1.)lit*=daylight;
  if(litCity){
    vec2 screen=gl_FragCoord.xy/resolution-.5;
    lit=mix(lit,vec3(.72,.87,1.),.28*smoothstep(.23,.7,screen.y)+.07*dot(screen,screen));
  }
  if(m==3.)lit+=.46*pow(gloss,64.);
  pixel=vec4(lit,1.);
}`
export function renderer(canvas,atlas){
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true})
  if(!gl)return null
  const program=gl.createProgram()
  for(const [code,kind] of [[vertex,gl.VERTEX_SHADER],[fragment,gl.FRAGMENT_SHADER]]){
    const shader=gl.createShader(kind)
    gl.shaderSource(shader,code)
    gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const u={}
  for(const key of ['cutaway','shadowPass','litCity','sun','look','rightV','upV','center','projection','time','resolution'])u[key]=gl.getUniformLocation(program,key)
  gl.enable(gl.DEPTH_TEST)
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
  const geometry=meshes()
  function upload(target,values){
    gl.bindBuffer(target,gl.createBuffer())
    gl.bufferData(target,values,gl.STATIC_DRAW)
  }
  for(const mesh of Object.values(geometry)){
    mesh.vao=gl.createVertexArray()
    gl.bindVertexArray(mesh.vao)
    upload(gl.ARRAY_BUFFER,new Float32Array(mesh.v))
    upload(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(mesh.i))
    for(let j=0;j<2;j++){
      gl.enableVertexAttribArray(j)
      gl.vertexAttribPointer(j,3,gl.FLOAT,false,24,j*12)
    }
  }
  const texture=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,texture)
  if(atlas)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas)
  else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  // A single cacheable orthographic depth map for the city blocks.
  // Moving characters and vehicles have contact shadows below their feet.
  const map=gl.createFramebuffer(),size=atlas?2048:1
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,size,size)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  gl.uniform1i(u.sun,1)
  gl.uniform1i(u.litCity,atlas?1:0)
  const depth=gl.getParameter(gl.TEXTURE_BINDING_2D)
  gl.bindFramebuffer(gl.FRAMEBUFFER,map)
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0)
  gl.drawBuffers([gl.NONE])
  gl.readBuffer(gl.NONE)
  gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  const blank=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,blank)
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,1,1)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
  gl.bindTexture(gl.TEXTURE_2D,depth)
  let cached=null
  function draw({w,h,scale,cx,cy,x,y,z,yaw,tilt},time,batches){
    gl.viewport(0,0,canvas.width,canvas.height)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    const c=cos(yaw),s=sin(yaw),k=cos(tilt),t=sin(tilt)
    gl.uniform3f(u.rightV,c,0,-s)
    gl.uniform3f(u.upV,-s*t,k,-c*t)
    gl.uniform3f(u.look,s*k,t,c*k)
    gl.uniform3f(u.center,x,y,z)
    gl.uniform4f(u.projection,2*scale/w,2*scale/h,2*cx/w-1,1-2*cy/h)
    gl.uniform1f(u.time,time)
    gl.uniform2f(u.resolution,canvas.width,canvas.height)
    function render(key,instances){
      if(!instances.count)return
      const geo=geometry[key]
      gl.bindVertexArray(geo.vao)
      gl.bindBuffer(gl.ARRAY_BUFFER,instances.vbo??=gl.createBuffer())
      if(!instances.fixed){
        gl.bufferData(gl.ARRAY_BUFFER,instances.buffer,gl.DYNAMIC_DRAW,0,instances.count*16)
        instances.fixed=instances.static
      }
      for(let j=0;j<4;j++){
        gl.enableVertexAttribArray(j+2)
        gl.vertexAttribPointer(j+2,4,gl.FLOAT,false,64,j*16)
        gl.vertexAttribDivisor(j+2,1)
      }
      gl.drawElementsInstanced(gl.TRIANGLES,geo.i.length,gl.UNSIGNED_SHORT,0,instances.count)
    }
    const lower=tilt>.85?.72:Math.max(0,Math.min(1,(-z-.35)*.94))
    const shadowHeight=lower>.5?1:0
    if(cached!==shadowHeight&&atlas){
      // Do not sample the depth attachment while writing it.
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D,blank)
      gl.bindFramebuffer(gl.FRAMEBUFFER,map)
      gl.viewport(0,0,size,size)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.uniform1i(u.shadowPass,1)
      for(const {data} of batches.slice(0,3)){
        gl.uniform1f(u.cutaway,data===batches[1].data?shadowHeight:0)
        for(const k in data)if(!['ground','shade','plane'].includes(k))render(k,data[k])
      }
      gl.uniform1i(u.shadowPass,0)
      gl.bindFramebuffer(gl.FRAMEBUFFER,null)
      gl.bindTexture(gl.TEXTURE_2D,depth)
      gl.viewport(0,0,canvas.width,canvas.height)
      cached=shadowHeight
    }
    for(const {data} of batches){
      // Lower the central skyline as the camera approaches the far pavement.
      gl.uniform1f(u.cutaway,atlas&&data===batches[1].data?lower:0)
      for(const k in data)if(k!=='shade'&&k!=='ground')render(k,data[k])
    }
    gl.uniform1f(u.cutaway,0)
    for(const {data} of batches)if(data.ground)render('ground',data.ground)
    gl.enable(gl.BLEND)
    gl.depthMask(false)
    for(const {data} of batches)if(data.shade)render('shade',data.shade)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
  }
  function replaceAtlas(canvas,retired){
    for(const batch of retired)for(const part of Object.values(batch.data))
      if(part.vbo)gl.deleteBuffer(part.vbo)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas)
    gl.generateMipmap(gl.TEXTURE_2D)
    cached=null
  }
  return {draw,replaceAtlas}
}
