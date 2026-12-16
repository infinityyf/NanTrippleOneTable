import { faces } from './art.js'
import { arrange } from './layout.js'
import { opening, timing, turn } from './motion.js'
const vert = `#version 300 es
in vec3 point,normal;
in vec4 item;
in vec4 pose;
uniform vec2 size;
out vec3 n;
out vec2 uv;
flat out float face;
out float z;
flat out float lit;
void main(){
 vec2 cs=vec2(cos(pose.x),sin(pose.x));
 mat2 rot=mat2(cs.x,cs.y,-cs.y,cs.x);
 float c=cos(pose.y),s=sin(pose.y);
 mat2 tilt=mat2(c,-s,s,c);
 vec3 p=point*item.w;
 p.yz=tilt*p.yz; p.xy=rot*p.xy;
 p+=item.xyz;
 n=normal;n.yz=tilt*n.yz;n.xy=rot*n.xy;
 float dep=dot(p.yz,vec2(.57236,.82));
 float w=1.;
 gl_Position=vec4(2.*p.x/size.x, .09*w-2.*dot(p.yz,vec2(.82,-.57236))/size.y, -dep/size.y,w);
 uv=point.xy/vec2(1.,1.35)+.5;face=pose.z;lit=pose.w;z=point.z;
}`
const frag = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec3 n;
in vec2 uv;
flat in float face;
flat in float lit;
in float z;
uniform sampler2DArray art;
out vec4 color;
float band(float x,float center,float width){
 float aa=max(fwidth(x)*.58,.002);
 return 1.-smoothstep(width-aa,width+aa,abs(x-center));
}
void main(){
 vec3 N=normalize(n),V=vec3(0.,.57236,.82);
 float view=clamp(dot(N,V),0.,1.);
 vec3 L=normalize(vec3(-.48,-.25,.84));
 float light=clamp(dot(N,L),-.34,1.);
 bool back=face<0.;
 float height=back?z:-z;
 float seam=smoothstep(.014,.032,height);
 float trim=band(height,.023,.012);
 vec2 pt=abs(uv-.5)*vec2(1.,1.35);
 float edge=min(.5-pt.x,.675-pt.y);
 // Warm porcelain with a cooler reflected tint toward the table.
 float shade=smoothstep(-.32,.30,height>0.?abs(z):z);
 vec3 bone=mix(vec3(.73,.66,.55),vec3(.963,.942,.886),.34+.66*shade);
 bone+=.027*(.6-uv.y)-.045*smoothstep(.15,.77,uv.x)*uv.y;
 bone-=vec3(.055,.052,.043)*(1.-smoothstep(.018,.125,edge));
 vec3 jade=mix(vec3(.016,.215,.205),vec3(.016,.375,.352),shade);
 jade+=vec3(.04,.142,.151)*(.93-uv.y);
 vec3 base=mix(bone,jade,seam);
 base=mix(base,vec3(.98,.78,.39),trim*.85);
 if(height>.24){
   vec2 q=pt-vec2(.39,.565);
   float rim=length(max(q,0.))+min(max(q.x,q.y),0.)-.048;
   base*=1.-.32*band(rim,.0,.014);
   base+=vec3(.18,.24,.20)*band(rim,-.016,.008);
   base+=vec3(.035,.08,.072)*(1.-smoothstep(-.24,.37,uv.x+.48*uv.y-.60));
 }
 float sheen=smoothstep(.135,.21,view)*(1.-smoothstep(.39,.62,view));
 float front=smoothstep(.21,.32,abs(z));
 vec3 tinted=base*(.695+.267*light+.042*view);
 tinted*=.88+.12*smoothstep(-.32,-.08,height>0.?abs(z):z);
 tinted+=.025*vec3(.43,.9,.85)*(1.-front);
 // Two broad studio panels, a narrower rim and a soft edge reflection.
 float key=pow(max(0.,dot(N,normalize(vec3(-.31,.045,.95)))),33.);
 float fill=pow(max(0.,dot(N,normalize(vec3(.68,-.13,.75)))),19.);
 float top=pow(max(0.,dot(N,normalize(vec3(.0,-.39,.93)))),31.);
 vec3 reflections=vec3(1.,.982,.896)*(.31*key+.23*top+.16*fill+.06*sheen);
 reflections+=vec3(.078,.094,.097)*pow(1.-view,3.);
 if(!back&&z>.2){
  // Premultiplied pattern with a shadow inside the upper lip and a
  // polished lower lip. Mips are isolated per tile, including at distance.
  vec2 coord=uv;
  vec2 footprint=fwidth(coord);
  vec4 p=texture(art,vec3(coord,face));
  float cut=texture(art,vec3(coord-vec2(.007,.007),face)).a;
  float rim=texture(art,vec3(coord+vec2(.007,.007),face)).a;
  float relief=1.-smoothstep(.012,.037,footprint.y);
  float inset=smoothstep(.28,.32,z)*smoothstep(.035,.07,edge);
  vec3 pigment=p.rgb*(.98-.12*uv.y+.085*(1.-uv.x));
  pigment*=1.-.48*max(0.,p.a-cut)*relief;
  pigment+=vec3(.22,.18,.14)*max(0.,p.a-rim)*relief;
  float density=mix(1.37,1.,relief);
  float alpha=min(1.,p.a*density);
  tinted=tinted*(1.-alpha*inset)+pigment*inset*(alpha/max(.001,p.a));
  tinted+=max(0.,cut-p.a)*.12*relief*inset;
  reflections*=1.-.91*p.a*inset;
  float polish=exp(-pow(abs(uv.x+.53*uv.y-.32)*4.0,2.));
  reflections+=vec3(.052,.052,.051)*polish*front*(1.-p.a);
  reflections+=.063*band(edge,.047,.025)*front;
 }
 float border=1.-smoothstep(.036,.094,edge);
 tinted=mix(tinted,vec3(1.,.67,.18),lit*(.095+.64*border));
 color=vec4(tinted+reflections+vec3(.076,.044,.016)*lit,1.);
}`
// Six rounded faces, shared by every tile. The bevel has its own normals.
function geometry() {
  const mesh = [],
    indices = [],
    limits = [0.5, 0.675, 0.32],
    radius = 0.096
  const grid = limits.map((x) => [
    -x,
    -x + 0.012,
    -x + 0.038,
    -x + radius,
    x - radius,
    x - 0.038,
    x - 0.012,
    x,
  ])
  for (const axis of [0, 1, 2])
    for (const sign of [-1, 1]) {
      const at = (i, j) => {
        const p = [0, 0, 0],
          u = (axis + 1) % 3,
          v = (axis + 2) % 3
        p[axis] = limits[axis] * sign
        p[u] = grid[u][i]
        p[v] = grid[v][j]
        const core = p.map((x, k) => Math.sign(x) * Math.min(Math.abs(x), limits[k] - radius))
        const diff = p.map((x, k) => x - core[k]),
          len = Math.hypot(...diff)
        const n = diff.map((x) => x / len)
        return [...core.map((x, k) => x + radius * n[k]), ...n]
      }
      const base = mesh.length / 6
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) mesh.push(...at(i, j))
      for (let i = 0; i < 7; i++)
        for (let j = 0; j < 7; j++) {
          const a = base + i * 8 + j,
            b = a + 8,
            c = b + 1,
            d = a + 1
          if (sign === 1) indices.push(a, b, c, a, c, d)
          else indices.push(a, c, b, a, d, c)
        }
    }
  return { mesh: new Float32Array(mesh), indices: new Uint16Array(indices) }
}
function gpu(canvas, art) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true })
  if (!gl) return null
  const prog = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ]) {
    const sh = gl.createShader(type)
    gl.shaderSource(sh, source)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh))
    gl.attachShader(prog, sh)
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog))
  gl.useProgram(prog)
  const attr = (key, len, step, offset, div) => {
    const a = gl.getAttribLocation(prog, key)
    gl.enableVertexAttribArray(a)
    gl.vertexAttribPointer(a, len, gl.FLOAT, false, step, offset)
    gl.vertexAttribDivisor(a, div)
  }
  const { mesh, indices } = geometry()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
  attr('point', 3, 24, 0, 0)
  attr('normal', 3, 24, 12, 0)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  attr('item', 4, 32, 0, 1)
  attr('pose', 4, 32, 16, 1)
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture())
  const { width, height } = art[0]
  const target = gl.TEXTURE_2D_ARRAY
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texStorage3D(
    target,
    1 + Math.floor(Math.log2(Math.max(width, height))),
    gl.RGBA8,
    width,
    height,
    art.length,
  )
  art.forEach((tile, i) =>
    gl.texSubImage3D(target, 0, 0, 0, i, width, height, 1, gl.RGBA, gl.UNSIGNED_BYTE, tile),
  )
  gl.generateMipmap(target)
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(target, param, gl.CLAMP_TO_EDGE)
  gl.enable(gl.CULL_FACE)
  gl.frontFace(gl.CW)
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  return (data, w, h) => {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.uniform2f(gl.getUniformLocation(prog, 'size'), w, h)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW)
    gl.drawElementsInstanced(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0, data.length / 8)
  }
}

function contact(g, x, y, a, rot, tilt, lift, light, density) {
  g.save()
  g.translate(x + a * 0.047, y + a * (tilt ? 0.143 : 0.142) + lift * 0.27)
  g.rotate(rot)
  g.shadowColor = light ? '#ffb53a' : '#00100ddb'
  g.shadowBlur = density * a * (light ? 0.2 : 0.165 + Math.min(0.16, (lift / a) * 0.18))
  g.fillStyle = light ? '#b189398c' : '#03191159'
  g.beginPath()
  g.roundRect(-a * 0.487, -a * 0.595, a * 0.974, a * 1.205, a * 0.098)
  g.fill()
  g.restore()
}
// Same isolated ink layers in the software path and in action miniatures.
export function porcelain(ctx, x, y, a, t, rot = 0, tilt = 0.275, light = 0) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.scale(a, a)
  const h = tilt ? 1.275 : 1.107,
    depth = tilt ? 0.21 : 0.35,
    top = -h / 2 - depth / 2
  const gradient = (...colors) => {
    const fill = ctx.createLinearGradient(-0.5, 0, 0.5, 0)
    colors.forEach((c, i) => fill.addColorStop(i / (colors.length - 1), c))
    return fill
  }
  const slab = (inset, drop, fill) => {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.roundRect(-0.5 + inset, top + inset + drop, 1 - inset * 2, h - inset * 2, 0.092)
    ctx.fill()
  }
  const ivory = gradient('#857e6c', '#d4ccb6', '#dfd6bf', '#b2ab98', '#807865')
  const jade = gradient('#033837', '#137164', '#12645c', '#02423e', '#022623')
  slab(0, depth, t < 0 ? ivory : jade)
  slab(0, depth * (t < 0 ? 0.48 : 0.55), '#b99c55')
  slab(0, depth * (t < 0 ? 0.43 : 0.5), t < 0 ? jade : ivory)
  slab(0, 0, t < 0 ? '#51b4a2' : '#fffef4')
  const face = ctx.createLinearGradient(-0.21, top, 0.4, top + h)
  face.addColorStop(0, t < 0 ? '#249c91' : '#fffefb')
  face.addColorStop(0.72, t < 0 ? '#12756d' : light ? '#ffdf91' : '#f9f3e5')
  face.addColorStop(1, t < 0 ? '#105452' : '#d8cdb7')
  slab(0.027, 0.011, face)
  if (t >= 0) {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(faces()[t], -0.5, top, 1, h)
  }
  ctx.restore()
}

export { side } from './layout.js'
export function table(canvas, bg, shadow, hits, choose, knock = () => {}) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const renderer = gpu(canvas, faces())
  const shade = shadow.getContext('2d')
  const ctx = renderer ? null : canvas.getContext('2d')
  const skip = document.getElementById('skip-deal')
  const body = document.body
  const rises = []
  let current,
    layout,
    selected = [],
    hover = -1,
    animation = 0,
    density = 1
  let start = 0,
    queue = [],
    remembered = null,
    phase = 'idle',
    last = 0
  const shadows = new Map()
  canvas.dataset.renderer = renderer ? 'WebGL2' : 'Canvas2D'
  canvas.dataset.motion = phase
  function size() {
    const w = innerWidth,
      h = innerHeight,
      d = Math.min(2, devicePixelRatio)
    if (layout?.w === w && layout?.h === h && density === d) return
    density = d
    for (const c of [canvas, shadow]) {
      c.width = Math.round(w * d)
      c.height = Math.round(h * d)
    }
    shade.setTransform(d, 0, 0, d, 0, 0)
    ctx?.setTransform(d, 0, 0, d, 0, 0)
    shadows.clear()
  }
  function state(next) {
    if (phase === next) return
    phase = next
    canvas.dataset.motion = next
    const intro = ['wash', 'stack', 'deal', 'turn'].includes(next)
    if (intro) body.dataset.dealing = next
    else delete body.dataset.dealing
    if (skip) skip.hidden = !intro
    const actions = document.getElementById('actions')
    if (actions) actions.inert = intro
    hits.inert = next !== 'idle'
  }
  function stop() {
    queue = []
    state('idle')
    cancelAnimationFrame(animation)
  }
  function paint(now) {
    cancelAnimationFrame(animation)
    const dt = Math.max(0, Math.min(56, now - last))
    last = now
    while (queue.length && now - start >= queue[0].duration) {
      start += queue.shift().duration
    }
    const seq = queue[0],
      ms = Math.max(0, now - start)
    if (seq) {
      state(
        seq.intro
          ? ms < timing.wash
            ? 'wash'
            : ms < timing.deal
              ? 'stack'
              : ms < timing.turn
                ? 'deal'
                : 'turn'
          : seq.discard && ms < 350
            ? 'discard'
            : seq.draw && ms >= seq.delay
              ? 'draw'
              : 'move',
      )
      let hit = false
      while (seq.cues.length && seq.cues[0] <= ms) {
        const cue = seq.cues.shift()
        if (ms - cue < 90) hit = true
      }
      if (hit && !document.hidden) knock(phase)
    } else state('idle')
    const { w, h, cx, cy } = layout
    shade.clearRect(0, 0, w, h)
    ctx?.clearRect(0, 0, w, h)
    const items = seq ? seq.sample(ms) : layout.tiles
    const data = []
    let active = false
    if (ctx && seq) items.sort((a, b) => a.lift - b.lift || a.y - b.y)
    for (const p of items) {
      const { x, a, rot, tilt, t, k } = p
      let { y, lift, light } = p
      if (p.local && !seq) {
        const up = selected.includes(k)
        const target = up ? 0.228 : k === hover ? 0.097 : 0
        const prev = rises[k] || 0
        const rise = (rises[k] =
          reduced.matches || Math.abs(target - prev) < 0.002
            ? target
            : prev + (target - prev) * (1 - Math.exp(-dt / 39)))
        if (target !== rise) active = true
        lift += a * rise
        y -= a * rise
        light = up ? 0.9 : k === hover ? 0.36 : 0
      }
      const z = 0.32 * a + lift
      data.push(x - cx, (y - cy + 0.57236 * z) / 0.82, z, a, rot, tilt, t, light)
      // Reuse soft contact masks across frames. Airborne tiles cast a more
      // diffuse, offset shadow, with their contact tightening on landing.
      const key = (light ? 2 : 0) + (lift > a * 0.72 ? 1 : 0)
      if (!shadows.has(key)) {
        const sprite = document.createElement('canvas')
        sprite.width = sprite.height = 256
        contact(sprite.getContext('2d'), 128, 128, 80, 0, 0, (key % 2) * 72, light, 1)
        shadows.set(key, sprite)
      }
      shade.save()
      shade.translate(x, y + lift * 0.33)
      shade.rotate(rot)
      shade.globalAlpha = Math.max(0.31, 1 - (lift / a) * 0.22)
      shade.drawImage(shadows.get(key), -1.6 * a, -1.6 * a, 3.2 * a, 3.2 * a)
      shade.restore()
      if (ctx) {
        const flip = tilt < -0.06
        if (flip) {
          const angle = tilt - 0.609
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(rot)
          ctx.scale(1, 0.39 + 0.61 * Math.abs(Math.cos(angle)))
          porcelain(ctx, 0, 0, a, Math.cos(angle) < 0 ? -1 : t, 0, 0, light)
          ctx.restore()
        } else porcelain(ctx, x, y, a, t, rot, tilt, light)
      }
    }
    renderer?.(data, w, h)
    if (active || seq) animation = requestAnimationFrame(paint)
  }
  function controls() {
    hits.replaceChildren()
    const won = layout.wins.filter((p) => p.seat === current.me.seat)
    if (won.length && layout.targets.length) {
      const seal = document.createElement('span')
      seal.className = 'win-seal'
      seal.textContent = '胡'
      seal.setAttribute('role', 'img')
      seal.ariaLabel = '已胡 ' + won.map((p) => choose.nameOf(p.t)).join('、')
      const last = layout.targets.at(-1)
      const edge = won[0].x - won[0].a / 2
      const gap = edge - last.x - last.w
      Object.assign(seal.style, {
        left: edge - gap / 2 + 'px',
        top: won[0].y + 'px',
        fontSize: Math.min(gap * 0.56, last.w * 0.45) + 'px',
      })
      hits.append(seal)
    }
    for (const r of layout.targets) {
      const b = document.createElement('button')
      b.className = 'hit'
      b.ariaLabel = choose.nameOf(r.t)
      b.dataset.tile = r.t
      b.dataset.index = r.k
      const up = selected.includes(r.k)
      b.ariaPressed = String(up)
      const extra = up ? r.w * 0.224 : 0
      b.disabled =
        !current.canAct ||
        !current.data.actions.some((a) => a.type === 'swap' || (a.type === 'discard' && a.tile === r.t))
      Object.assign(b.style, {
        left: r.x + 'px',
        top: r.y - extra + 'px',
        width: r.w + 'px',
        height: r.h + extra + 'px',
      })
      const focus = (i) => {
        if (b.disabled || i === hover || queue.length) return
        hover = i
        cancelAnimationFrame(animation)
        animation = requestAnimationFrame(paint)
      }
      b.onpointerenter = (e) => {
        if (e.pointerType === 'mouse') focus(r.k)
      }
      b.onpointerleave = () => focus(-1)
      b.onfocus = () => {
        if (b.matches(':focus-visible')) focus(r.k)
      }
      b.onblur = () => focus(-1)
      b.onclick = () => {
        if (!queue.length) choose(r.k)
      }
      hits.append(b)
    }
  }
  function finish() {
    stop()
    if (current) paint(performance.now())
  }
  if (skip) skip.onclick = finish
  reduced.addEventListener('change', finish)
  document.addEventListener('visibilitychange', finish)
  addEventListener('resize', () => {
    if (!current) return
    if (layout.w === innerWidth && layout.h === innerHeight && density === Math.min(2, devicePixelRatio))
      return
    size()
    layout = arrange(current, innerWidth, innerHeight)
    // Re-project both endpoints at the current time. Orientation changes
    // must neither skip the last frames nor play the intro a second time.
    for (const m of queue) {
      const from = m.before && arrange(m.before, innerWidth, innerHeight)
      const to = arrange(m.after, innerWidth, innerHeight)
      const next = m.intro ? opening(m.after, to) : turn(from, to, m.events, m.chosen)
      m.sample = next.sample
    }
    controls()
    paint(performance.now())
  })
  return (v, selection, reset = false) => {
    const q = v.data,
      prev = current?.data
    const now = performance.now()
    size()
    const next = arrange(v, innerWidth, innerHeight)
    if (
      current !== v &&
      remembered &&
      (reset ||
        !prev ||
        v.matchId !== current.matchId ||
        v.me.seat !== current.me.seat ||
        prev.round !== q.round)
    )
      remembered = null
    const seen = prev?.events.at(-1)?.id ?? 0
    const incoming = q.events.filter((e) => e.id > seen)
    const openingEvent = incoming.find((e) => e.kind === '开局')
    if (
      reset ||
      !current ||
      current.matchId !== v.matchId ||
      current.me.seat !== v.me.seat ||
      current.me.id !== v.me.id ||
      reduced.matches ||
      document.hidden ||
      v.status !== 'active' ||
      ['choose', 'between', 'done'].includes(q.phase) ||
      (!v.canAct && current.canAct) ||
      (incoming.length && incoming[0].id !== seen + 1)
    ) {
      stop()
    } else if (
      openingEvent &&
      q.round !== prev.round &&
      q.players.every((p) => !p.river.length && !p.melds.length)
    ) {
      stop()
      queue.push({ ...opening(v, next), intro: true, after: v })
      start = performance.now()
    } else if (incoming.some((e) => e.kind !== '聊天')) {
      const discardCount = incoming.filter((e) => e.kind === '出牌').length
      // Several bots can move while the wall is being built. Preserve the
      // opening, bound the live backlog and always allow skipping to the current view.
      if (queue.length >= (queue[0]?.intro ? 7 : 3) || discardCount > 1 || q.round !== prev.round) stop()
      if (discardCount <= 1 && q.round === prev.round) {
        const plan = turn(layout, next, incoming, remembered ?? selected)
        if (plan.duration) {
          if (!queue.length) start = now
          else if (!queue[0].intro) start = Math.min(start, now - queue[0].duration + 115)
          queue.push({ ...plan, before: current, after: v, events: incoming, chosen: remembered ?? selected })
        }
      }
    }
    if (prev?.hand.join() !== q.hand.join() || !v.canAct || queue.length) {
      rises.length = 0
      hover = -1
    }
    if (reset || prev?.hand.join() !== q.hand.join() || !v.canAct || q.phase !== 'play') remembered = null
    else if (selection.length === 1) remembered = [...selection]
    current = v
    layout = next
    selected = [...selection]
    paint(performance.now())
    controls()
  }
}
