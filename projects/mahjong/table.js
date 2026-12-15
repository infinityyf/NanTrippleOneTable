import { faces } from './art.js'
import { range } from './tiles.js'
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
 float shade=smoothstep(-.32,.30,z);
 vec3 bone=mix(vec3(.73,.66,.55),vec3(.963,.942,.886),.34+.66*shade);
 bone+=.027*(.6-uv.y)-.045*smoothstep(.15,.77,uv.x)*uv.y;
 bone-=vec3(.055,.052,.043)*(1.-smoothstep(.018,.125,edge));
 vec3 jade=mix(vec3(.016,.215,.205),vec3(.016,.375,.352),shade);
 jade+=vec3(.04,.142,.151)*(.93-uv.y);
 vec3 base=mix(bone,jade,seam);
 base=mix(base,vec3(.98,.78,.39),trim*.85);
 if(back&&z>.24){
   vec2 q=pt-vec2(.39,.565);
   float rim=length(max(q,0.))+min(max(q.x,q.y),0.)-.048;
   base*=1.-.32*band(rim,.0,.014);
   base+=vec3(.18,.24,.20)*band(rim,-.016,.008);
   base+=vec3(.035,.08,.072)*(1.-smoothstep(-.24,.37,uv.x+.48*uv.y-.60));
 }
 float sheen=smoothstep(.135,.21,view)*(1.-smoothstep(.39,.62,view));
 float front=smoothstep(.21,.32,z);
 vec3 tinted=base*(.695+.267*light+.042*view);
 tinted*=.88+.12*smoothstep(-.32,-.08,z);
 tinted+=.025*vec3(.43,.9,.85)*(1.-front);
 // Two broad studio panels, a narrower rim and a soft edge reflection.
 float key=pow(max(0.,dot(N,normalize(vec3(-.31,.045,.95)))),33.);
 float fill=pow(max(0.,dot(N,normalize(vec3(.68,-.13,.75)))),19.);
 float top=pow(max(0.,dot(N,normalize(vec3(.0,-.39,.93)))),31.);
 vec3 reflections=vec3(1.,.982,.896)*(.31*key+.23*top+.16*fill+.06*sheen);
 reflections+=vec3(.078,.094,.097)*pow(1.-view,3.);
 if(!back){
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
      for (let i = 0; i < 7; i++)
        for (let j = 0; j < 7; j++) {
          const a = at(i, j),
            b = at(i + 1, j),
            c = at(i + 1, j + 1),
            d = at(i, j + 1)
          mesh.push(...a, ...b, ...c, ...a, ...c, ...d)
        }
    }
  return new Float32Array(mesh)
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
  const mesh = geometry()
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
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  return (data, w, h) => {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.uniform2f(gl.getUniformLocation(prog, 'size'), w, h)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW)
    gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.length / 6, data.length / 8)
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

export const side = (v, i) => {
  const seats = v.data.seats,
    n = seats.length
  const offset = (seats.indexOf(i) - Math.max(0, seats.indexOf(v.me.seat)) + n) % n
  return n === 2 ? 2 * offset : n === 3 && offset === 2 ? 3 : offset
}
export function table(canvas, bg, shadow, hits, choose) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let hover = -1
  const rises = []
  const art = faces(),
    renderer = gpu(canvas, art),
    shade = shadow.getContext('2d')
  const ctx = renderer ? null : canvas.getContext('2d')
  let current,
    selected = [],
    animation = 0,
    width,
    height,
    density,
    targets = [],
    event = 0,
    started = -1
  canvas.dataset.renderer = renderer ? 'WebGL2' : 'Canvas2D'
  function size() {
    const w = innerWidth,
      h = innerHeight,
      d = Math.min(2, devicePixelRatio)
    if (width === w && height === h && density === d) return
    width = w
    height = h
    density = d
    for (const c of [bg, canvas, shadow]) {
      c.width = Math.round(w * d)
      c.height = Math.round(h * d)
    }

    shade.setTransform(d, 0, 0, d, 0, 0)
    ctx?.setTransform(d, 0, 0, d, 0, 0)
  }
  function paint(now) {
    if (!current) return
    size()
    const v = current,
      q = v.data,
      w = width,
      h = height,
      small = w < h * 1.14
    const cx = w / 2,
      cy = 0.455 * h,
      unit = Math.min(h, w * 0.985),
      data = []
    shade.clearRect(0, 0, w, h)
    ctx?.clearRect(0, 0, w, h)
    targets = []
    let moving = false
    const time = Math.min(1, Math.max(0, (now - started) / 265))
    function tile(x, y, a, t, rot = 0, tilt = 0, lift = 0, light = 0) {
      const z = 0.31 * a + lift,
        worldY = (y - cy + 0.57236 * z) / 0.82
      data.push(x - cx, worldY, z, a, rot, tilt, t, light)
      contact(shade, x, y, a, rot, tilt, lift, light, density)
      if (ctx) porcelain(ctx, x, y, a, t, rot, tilt, light)
    }
    const last = q.events.findLast((e) => e.kind === '出牌')
    // Shared physical tile dimensions for the walls, racks, calls and rivers.
    // Only the interactive hand at the bottom is enlarged for pointing.
    const pitch = unit * 0.039,
      step = pitch * 1.022
    const river = pitch * Math.min(1, 4 / Math.max(4, ...q.players.map((p) => Math.ceil(p.river.length / 6))))
    const rackDistance = Math.min(w * 0.423, unit * 0.565)
    const stacks = Math.ceil(q.left / 2)
    for (const j of range(4)) {
      const sign = j > 1 ? -1 : 1,
        vertical = j % 2
      const cells = Math.min(18, Math.ceil((stacks - j) / 4))
      for (let u = 0; u < cells; u++) {
        const off = (u - (cells - 1) / 2) * step
        const x = vertical ? cx + sign * Math.min(w * 0.337, unit * 0.414) : cx + off
        const y = vertical ? cy + off * 0.82 : cy + sign * unit * 0.297
        tile(x, y, pitch, -1, (-j * Math.PI) / 2)
        if ((u * 4 + j) * 2 + 1 < q.left)
          tile(x, y - pitch * 0.363, pitch, -1, (-j * Math.PI) / 2, 0, pitch * 0.64)
      }
    }
    for (const p of q.players) {
      const j = side(v, p.seat),
        angle = (-j * Math.PI) / 2,
        cos = Math.cos(angle),
        sin = Math.sin(angle)
      const orient = (dx, dy) => [cx + dx * cos - dy * sin, cy + (dy * cos + dx * sin) * 0.82]
      p.river.forEach((t, k) => {
        const ix = k % 6,
          iy = Math.floor(k / 6)
        const [x, y] = orient((ix - 2.5) * river * 1.042, unit * 0.142 + iy * river * 1.46)
        const recent = last?.seat === p.seat && last.tile === t && k === p.river.length - 1
        const f = recent && event === last.id ? 1 - time : 0
        tile(
          x + f * f * -sin * unit * 0.16,
          y + f * f * cos * unit * 0.135,
          river,
          t,
          angle,
          0,
          Math.sin(f * Math.PI) * river * 1.9,
          recent ? 0.85 : 0,
        )
      })
      const local = v.me.seat === p.seat
      const shown = p.melds.flatMap((g) => (g.tiles.length ? g.tiles : [-1, -1, -1, -1]))
      const rowLength = p.count + shown.length
      const dist = j % 2 ? rackDistance : unit * (j === 2 && w <= 1.6 * h ? 0.45 : 0.478)
      if (!local) {
        for (let k = 0; k < p.count; k++) {
          const dx = (k - (rowLength - 1) / 2) * step
          tile(...orient(dx, dist), pitch, -1, angle)
        }
      }
      for (const [k, t] of shown.entries()) {
        if (!local) tile(...orient((k + p.count - (rowLength - 1) / 2 + 0.45) * step, dist), pitch, t, angle)
      }
    }
    if (!v.me.seat) {
      // Public layout already contains four racks of backs.
    } else if (q.hand.length) {
      const n = q.hand.length
      const melds = q.players.find((p) => p.seat === v.me.seat).melds
      const span = melds.reduce((l, g) => l + (g.tiles.length || 4) + 0.35, 0)
      const width = w * (small ? 0.966 : 0.92)
      const avail = width - (span ? step * (span + 0.62) : 0)
      const a = Math.min(avail / (n * 1.025 + 0.36), width / (14 * 1.025 + 0.36), h * 0.112)
      const offset = span ? (step * (span + 0.62)) / 2 : 0
      const y = h - Math.max(h * 0.106, a * 0.93)
      let left = cx - offset + ((n * 1.025 + 0.36) * a) / 2 + step
      for (const g of melds) {
        for (const t of g.tiles.length ? g.tiles : [-1, -1, -1, -1]) {
          tile(left, y, pitch, t)
          left += step
        }
        left += step * 0.35
      }
      const gap = q.drawn !== null ? 0.28 : 0
      for (const [k, t] of q.hand.entries()) {
        const x = cx - offset + ((k - (n - 1) / 2) * 1.025 + (k === n - 1 ? gap : 0) - gap / 2) * a
        const up = selected.includes(k)
        const f =
          q.drawn !== null && k === n - 1 && event === q.events.findLast((e) => e.kind === '摸牌')?.id
            ? 1 - time
            : 0
        const target = up ? 0.228 : k === hover ? 0.097 : 0
        const was = rises[k] ?? 0
        const nowUp = (rises[k] =
          reduced.matches || Math.abs(target - was) < 0.003 ? target : was + 0.36 * (target - was))
        if (nowUp !== target) moving = true
        const dy = a * nowUp
        tile(
          x + f * a * 0.37,
          y - dy - f * a * 0.29,
          a,
          t,
          0,
          0.228,
          dy + f * a * 0.24,
          up ? 0.9 : k === hover ? 0.36 : 0,
        )
        const extra = up ? a * 0.228 : 0
        targets.push({ x: x - a * 0.51, y: y - a * 0.75 - extra, w: a * 1.02, h: a * 1.53 + extra, k, t })
      }
    }
    renderer?.(data, w, h)
    if (time < 1 || moving) animation = requestAnimationFrame(paint)
  }
  function refresh() {
    if (!current) return
    cancelAnimationFrame(animation)
    paint(performance.now())
    hits.replaceChildren()
    for (const r of targets) {
      const b = document.createElement('button')
      b.className = 'hit'
      b.ariaLabel = choose.nameOf(r.t)
      b.dataset.tile = r.t
      b.dataset.index = r.k
      b.ariaPressed = String(selected.includes(r.k))
      b.disabled =
        !current.canAct ||
        !current.data.actions.some((a) => a.type === 'swap' || (a.type === 'discard' && a.tile === r.t))
      Object.assign(b.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' })
      const focus = (i) => {
        if (b.disabled || i === hover) return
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
      b.onclick = () => choose(r.k)
      hits.append(b)
    }
  }
  addEventListener('resize', refresh)
  return (v, selection) => {
    const previous = current?.data.events.at(-1)?.id
    if (current?.data.hand.join() !== v.data.hand.join() || !v.canAct) {
      rises.length = 0
      hover = -1
    }
    current = v
    selected = selection
    const recent =
      v.data.events.findLast((e) => e.kind === '出牌' && e.id > previous) ||
      v.data.events.findLast((e) => e.kind === '摸牌' && e.id > previous)
    if (recent && !reduced.matches) {
      event = recent.id
      started = performance.now()
    }
    refresh()
  }
}
