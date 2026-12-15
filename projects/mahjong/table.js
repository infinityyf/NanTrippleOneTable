import { atlas } from './art.js'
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
 uv=point.xy/vec2(.89,1.19)+.5;face=pose.z;lit=pose.w;z=point.z;
}`
const frag = `#version 300 es
precision highp float;
in vec3 n;
in vec2 uv;
flat in float face;
flat in float lit;
in float z;
uniform sampler2D art;
out vec4 color;
void main(){
 vec3 dir=normalize(vec3(-.45,-.32,.86)),normal=normalize(n);
 float light=.78+.24*dot(dir,normal)+.07*normal.z;
 float shine=pow(max(0.,dot(normal,normalize(vec3(-.35,.29,.96)))),18.);
 vec3 ivory=mix(vec3(1.,.99,.945),vec3(.93,.91,.85),uv.y);
 vec3 base=ivory;
 bool back=face<0.;
 vec3 enamel=face< -1.5?vec3(.98,.59,.17):vec3(.045,.37,.34);
 float top=back?z:-z;
 if(top>.062)base=enamel+vec3(.08,.09,.09)*(1.-uv.y);
 if(abs(top-.062)<.014)base=vec3(.99,.77,.32);
 if(z>.26&&!back){
   vec2 at=vec2(mod(face,8.),floor(face/8.));
   vec4 paint=texture(art,(at+clamp(uv,.009,.991))/vec2(8.,6.));
   base=mix(base,paint.rgb,paint.a);
 }
 if(z>.27&&back){
   float rim=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y)*1.34);
   base+=vec3(.15,.16,.12)*(1.-smoothstep(.0,.03,abs(rim-.058)))+.095*(1.-uv.y);
 }
 if(lit>0.)base=mix(base,vec3(1.,.74,.23),lit*.48);
 color=vec4(base*light+shine*.20+lit*.065,1.);
}`
// Six rounded faces, shared by every tile. The bevel has its own normals.
function geometry() {
  const mesh = [],
    limits = [0.5, 0.67, 0.305],
    radius = 0.077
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
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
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
export const side = (v, i) => {
  const seats = v.data.seats,
    n = seats.length
  const offset = (seats.indexOf(i) - Math.max(0, seats.indexOf(v.me.seat)) + n) % n
  return n === 2 ? 2 * offset : n === 3 && offset === 2 ? 3 : offset
}
export function table(canvas, bg, shadow, hits, choose) {
  const art = atlas(),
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
    const time = Math.min(1, Math.max(0, (now - started) / 265))
    function tile(x, y, a, t, rot = 0, tilt = 0, lift = 0, light = 0) {
      const z = 0.31 * a + lift,
        worldY = (y - cy + 0.57236 * z) / 0.82
      data.push(x - cx, worldY, z, a, rot, tilt, t, light)
      const g = shade
      g.save()
      g.translate(x + a * 0.06, y + a * 0.16 + lift * 0.35)
      g.rotate(rot)
      g.shadowColor = light ? '#fdbc55' : '#020914'
      g.shadowBlur = density * a * 0.24
      g.fillStyle = '#031521b8'
      g.beginPath()
      g.roundRect(-a * 0.48, -a * 0.5, a * 0.98, a * 1.18, a * 0.1)
      g.fill()
      g.restore()
      if (!ctx) return
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(rot)
      ctx.scale(a, a)
      for (const [d, color] of [
        [0.18, '#052c38'],
        [0.11, '#b1a996'],
        [0, t < 0 ? '#228289' : light ? '#ffdc86' : '#fffbed'],
      ]) {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.roundRect(-0.49, d - 0.62, 0.98, 1.24, 0.09)
        ctx.fill()
      }
      if (t >= 0)
        ctx.drawImage(art, (t % 8) * 144, Math.floor(t / 8) * 192, 144, 192, -0.49, -0.62, 0.98, 1.24)
      ctx.restore()
    }
    const last = q.events.findLast((e) => e.kind === '出牌')
    // Shared physical tile dimensions for the walls, racks, calls and rivers.
    // Only the interactive hand at the bottom is enlarged for pointing.
    const pitch = unit * 0.036,
      step = pitch * 1.04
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
        const y = vertical ? cy + off * 0.82 : cy + sign * unit * 0.302
        tile(x, y, pitch, -1, (-j * Math.PI) / 2)
        if ((u * 4 + j) * 2 + 1 < q.left)
          tile(x, y - pitch * 0.335, pitch, -1, (-j * Math.PI) / 2, 0, pitch * 0.61)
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
      const dist = j % 2 ? rackDistance : unit * (j === 2 && w <= 1.6 * h ? 0.439 : 0.462)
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
      const a = Math.min(avail / (n * 1.06 + 0.36), width / (14 * 1.06 + 0.36), h * 0.102)
      const offset = span ? (step * (span + 0.62)) / 2 : 0
      const y = h - Math.max(h * 0.106, a * 0.84)
      let left = cx - offset + ((n * 1.06 + 0.36) * a) / 2 + step
      for (const g of melds) {
        for (const t of g.tiles.length ? g.tiles : [-1, -1, -1, -1]) {
          tile(left, y, pitch, t)
          left += step
        }
        left += step * 0.35
      }
      const gap = q.drawn !== null ? 0.28 : 0
      for (const [k, t] of q.hand.entries()) {
        const x = cx - offset + ((k - (n - 1) / 2) * 1.059 + (k === n - 1 ? gap : 0) - gap / 2) * a
        const up = selected.includes(k)
        const f =
          q.drawn !== null && k === n - 1 && event === q.events.findLast((e) => e.kind === '摸牌')?.id
            ? 1 - time
            : 0
        const dy = up ? a * 0.21 : 0
        tile(x + f * a * 0.37, y - dy - f * a * 0.29, a, t, 0, 0.54, dy + f * a * 0.24, up ? 0.72 : 0)
        targets.push({ x: x - a * 0.51, y: y - a * 0.75 - dy, w: a * 1.02, h: a * 1.55 + dy, k, t })
      }
    }
    renderer?.(data, w, h)
    if (time < 1) animation = requestAnimationFrame(paint)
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
      b.onclick = () => choose(r.k)
      hits.append(b)
    }
  }
  addEventListener('resize', refresh)
  return (v, selection) => {
    const previous = current?.data.events.at(-1)?.id
    current = v
    selected = selection
    const recent =
      v.data.events.findLast((e) => e.kind === '出牌' && e.id > previous) ||
      v.data.events.findLast((e) => e.kind === '摸牌' && e.id > previous)
    if (recent && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      event = recent.id
      started = performance.now()
    }
    refresh()
  }
}
