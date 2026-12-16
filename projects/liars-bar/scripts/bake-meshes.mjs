// Pure-Node glTF 2.0 (.glb) baker v2 -> deflate-raw compressed SoA quantized smooth-normal + UV + 12-bone skinning bundle.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'

const MODELS_DIR = 'assets/models'
const OUT_FILE = 'baked-meshes.js'

const COMP_TYPE = { 5120: [1, 127], 5121: [1, 255], 5122: [2, 32767], 5123: [2, 65535], 5125: [4, 1], 5126: [4, 1] }
const NUM_COMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }

function mat4Identity() { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] }
function mat4Mul(a, b) {
  const o = new Array(16)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3]
  return o
}
function mat4FromTRS(t = [0,0,0], q = [0,0,0,1], s = [1,1,1]) {
  const [x,y,z,w] = q
  const x2=x+x, y2=y+y, z2=z+z
  const xx=x*x2, xy=x*y2, xz=x*z2, yy=y*y2, yz=y*z2, zz=z*z2, wx=w*x2, wy=w*y2, wz=w*z2
  const [sx,sy,sz] = s
  return [(1-(yy+zz))*sx,(xy+wz)*sx,(xz-wy)*sx,0, (xy-wz)*sy,(1-(xx+zz))*sy,(yz+wx)*sy,0, (xz+wy)*sz,(yz-wx)*sz,(1-(xx+yy))*sz,0, t[0],t[1],t[2],1]
}
function xfPt(m, x, y, z) { return [m[0]*x+m[4]*y+m[8]*z+m[12], m[1]*x+m[5]*y+m[9]*z+m[13], m[2]*x+m[6]*y+m[10]*z+m[14]] }
function xfNorm(m, x, y, z) {
  const nx=m[0]*x+m[4]*y+m[8]*z, ny=m[1]*x+m[5]*y+m[9]*z, nz=m[2]*x+m[6]*y+m[10]*z
  const l = Math.hypot(nx, ny, nz) || 1
  return [nx/l, ny/l, nz/l]
}
function readAccessor(gltf, bin, index) {
  const acc = gltf.accessors[index]
  const bv = gltf.bufferViews[acc.bufferView]
  const [bpc, normScale] = COMP_TYPE[acc.componentType]
  const n = NUM_COMP[acc.type]
  const stride = bv.byteStride || n * bpc
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0)
  const out = new Float32Array(acc.count * n)
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength)
  for (let i = 0; i < acc.count; i++) {
    const off = base + i * stride
    for (let k = 0; k < n; k++) {
      const o = off + k * bpc
      let v
      if (acc.componentType === 5126) v = dv.getFloat32(o, true)
      else if (acc.componentType === 5125) v = dv.getUint32(o, true)
      else if (acc.componentType === 5123) v = dv.getUint16(o, true)
      else if (acc.componentType === 5122) v = dv.getInt16(o, true)
      else if (acc.componentType === 5121) v = dv.getUint8(o)
      else v = dv.getInt8(o)
      out[i * n + k] = acc.normalized ? Math.max(-1, v / normScale) : v
    }
  }
  return { data: out, count: acc.count, n }
}
function lin2srgb(v) {
  const c = Math.max(0, Math.min(1, v))
  const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, Math.round(s * 255)))
}
function octEncode(nx, ny, nz) {
  const invL1 = 1 / (Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1)
  let ox = nx * invL1, oy = ny * invL1
  if (nz < 0) {
    const tx = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1)
    const ty = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1)
    ox = tx; oy = ty
  }
  const qx = Math.max(0, Math.min(31, Math.round((ox * 0.5 + 0.5) * 31)))
  const qy = Math.max(0, Math.min(31, Math.round((oy * 0.5 + 0.5) * 31)))
  return [Math.round((qx * 255) / 31), Math.round((qy * 255) / 31)]
}

const matPalette = []
const matMap = new Map()
function registerMat(mat) {
  const pbr = mat?.pbrMetallicRoughness ?? {}
  const bc = pbr.baseColorFactor ?? [0.85, 0.85, 0.85, 1]
  const r = lin2srgb(bc[0]), g = lin2srgb(bc[1]), b = lin2srgb(bc[2])
  const rough = Math.max(0, Math.min(255, Math.round((pbr.roughnessFactor ?? 0.72) * 255)))
  const metal = Math.max(0, Math.min(255, Math.round((pbr.metallicFactor ?? 0.0) * 255)))
  const name = mat?.name ?? ''
  const tMatch = name.match(/__T(\d+)/)
  const eMatch = name.match(/__E(\d+)/)
  const texTag = tMatch ? Number(tMatch[1]) : 0
  let emissive = eMatch ? Math.min(255, Math.round((Number(eMatch[1]) / 100) * 255)) : 0
  if (!emissive && mat?.emissiveFactor) {
    emissive = Math.min(255, Math.round(Math.max(...mat.emissiveFactor) * 255))
  }
  const key = `${r},${g},${b},${rough},${metal},${emissive},${texTag}`
  if (matMap.has(key)) return matMap.get(key)
  const idx = matPalette.length
  matMap.set(key, idx)
  matPalette.push([r, g, b, rough, metal, emissive, texTag])
  return idx
}

function parseGlb(buffer, isSkinned) {
  const dv = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  if (dv.getUint32(0, true) !== 0x46546c67) throw Error('Invalid GLB header')
  let off = 12, gltf = null, bin = null
  while (off < buffer.byteLength) {
    const len = dv.getUint32(off, true)
    const type = dv.getUint32(off + 4, true)
    const slice = buffer.subarray(off + 8, off + 8 + len)
    if (type === 0x4e4f534a) gltf = JSON.parse(slice.toString('utf8'))
    else if (type === 0x004e4942) bin = slice
    off += 8 + len
  }
  const verts = []
  const indices = []
  const scene = gltf.scenes?.[gltf.scene ?? 0]
  const roots = scene?.nodes ?? gltf.nodes?.map((_, i) => i) ?? []

  function visit(nodeIdx, parentM) {
    const node = gltf.nodes[nodeIdx]
    const localM = node.matrix ? node.matrix : mat4FromTRS(node.translation, node.rotation, node.scale)
    const worldM = mat4Mul(parentM, localM)
    if (node.mesh !== undefined) {
      const mesh = gltf.meshes[node.mesh]
      for (const prim of mesh.primitives) {
        if ((prim.mode ?? 4) !== 4) continue
        const pos = readAccessor(gltf, bin, prim.attributes.POSITION)
        const norm = prim.attributes.NORMAL !== undefined ? readAccessor(gltf, bin, prim.attributes.NORMAL) : null
        const uv = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(gltf, bin, prim.attributes.TEXCOORD_0) : null
        const col = isSkinned && prim.attributes.COLOR_0 !== undefined ? readAccessor(gltf, bin, prim.attributes.COLOR_0) : null
        const mat = prim.material !== undefined ? gltf.materials?.[prim.material] : null
        const mIdx = registerMat(mat)
        const idx = prim.indices !== undefined ? readAccessor(gltf, bin, prim.indices).data : null
        const baseV = verts.length
        for (let i = 0; i < pos.count; i++) {
          const p = xfPt(worldM, pos.data[i*3], pos.data[i*3+1], pos.data[i*3+2])
          const n = norm ? xfNorm(worldM, norm.data[i*3], norm.data[i*3+1], norm.data[i*3+2]) : [0, 1, 0]
          const u = uv ? uv.data[i*2] : 0
          const v = uv ? uv.data[i*2+1] : 0
          let b0 = 0, b1 = 0, w0 = 255
          if (col) {
            b0 = Math.min(11, lin2srgb(col.data[i*col.n + 0]))
            b1 = Math.min(11, lin2srgb(col.data[i*col.n + 1]))
            w0 = lin2srgb(col.data[i*col.n + 2])
          }
          verts.push({ p, n, uv: [u, v], m: mIdx, b0, b1, w0 })
        }
        const count = idx ? idx.length : pos.count
        for (let i = 0; i + 2 < count; i += 3) {
          indices.push(baseV + (idx ? idx[i] : i), baseV + (idx ? idx[i+1] : i+1), baseV + (idx ? idx[i+2] : i+2))
        }
      }
    }
    for (const child of node.children ?? []) visit(child, worldM)
  }
  for (const r of roots) visit(r, mat4Identity())
  return { verts, indices }
}

function packMesh(parsed, rig) {
  const { verts, indices } = parsed
  const isSkinned = Boolean(rig)
  let minX=1e9, minY=1e9, minZ=1e9, maxX=-1e9, maxY=-1e9, maxZ=-1e9
  let minU=1e9, minV=1e9, maxU=-1e9, maxV=-1e9
  for (const v of verts) {
    if (v.p[0]<minX) minX=v.p[0]; if (v.p[0]>maxX) maxX=v.p[0]
    if (v.p[1]<minY) minY=v.p[1]; if (v.p[1]>maxY) maxY=v.p[1]
    if (v.p[2]<minZ) minZ=v.p[2]; if (v.p[2]>maxZ) maxZ=v.p[2]
    if (v.uv[0]<minU) minU=v.uv[0]; if (v.uv[0]>maxU) maxU=v.uv[0]
    if (v.uv[1]<minV) minV=v.uv[1]; if (v.uv[1]>maxV) maxV=v.uv[1]
  }
  const sx = Math.max(1e-5, maxX - minX), sy = Math.max(1e-5, maxY - minY), sz = Math.max(1e-5, maxZ - minZ)
  const su = Math.max(1e-5, maxU - minU), sv = Math.max(1e-5, maxV - minV)

  const qVerts = []
  const weld = new Map()
  const outIdx = []
  const boneHist = new Array(12).fill(0)

  const qv = (v) => {
    const px = Math.max(0, Math.min(255, Math.round(((v.p[0] - minX) / sx) * 255)))
    const py = Math.max(0, Math.min(255, Math.round(((v.p[1] - minY) / sy) * 255)))
    const pz = Math.max(0, Math.min(255, Math.round(((v.p[2] - minZ) / sz) * 255)))
    const [onx, ony] = octEncode(v.n[0], v.n[1], v.n[2])
    const qu = Math.max(0, Math.min(255, Math.round(((v.uv[0] - minU) / su) * 255)))
    const qv2 = Math.max(0, Math.min(255, Math.round(((v.uv[1] - minV) / sv) * 255)))
    // Quantize skinning weight to 16 steps for high compression without visible loss
    const wq = isSkinned ? Math.round(v.w0 / 17) * 17 : 255
    const key = isSkinned
      ? `${px},${py},${pz},${onx},${ony},${qu},${qv2},${v.m},${v.b0},${v.b1},${wq}`
      : `${px},${py},${pz},${onx},${ony},${qu},${qv2},${v.m}`
    let idx = weld.get(key)
    if (idx === undefined) {
      idx = qVerts.length
      weld.set(key, idx)
      qVerts.push([px, py, pz, onx, ony, qu, qv2, v.m, v.b0, v.b1, wq])
      if (isSkinned) boneHist[v.b0]++
    }
    return idx
  }
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = qv(verts[indices[i]]), b = qv(verts[indices[i+1]]), c = qv(verts[indices[i+2]])
    if (a === b || b === c || a === c) continue
    outIdx.push(a, b, c)
  }

  const vc = qVerts.length
  const tc = outIdx.length / 3
  const idxBytes = []
  let prev = 0
  for (const idx of outIdx) {
    const d = idx - prev; prev = idx
    let zz = d >= 0 ? d * 2 : -d * 2 - 1
    while (zz >= 128) { idxBytes.push((zz & 127) | 128); zz >>>= 7 }
    idxBytes.push(zz)
  }

  // Binary format per mesh:
  // uint8 flags (bit0 = isSkinned) + 10 float32 bounds + uint16 vc + uint16 tc = 45 bytes
  // if isSkinned: 12 * 3 float32 joint bind positions (144 bytes)
  // 8 (or 11 if skinned) SoA uint8 channels of length vc
  // zigzag delta varint index bytes
  const channels = isSkinned ? 11 : 8
  const rigBytes = isSkinned ? 12 * 3 * 4 : 0
  const buf = Buffer.alloc(45 + rigBytes + vc * channels + idxBytes.length)
  let o = 0
  buf[o++] = isSkinned ? 1 : 0
  for (const f of [minX, minY, minZ, sx, sy, sz, minU, minV, su, sv]) { buf.writeFloatLE(f, o); o += 4 }
  buf.writeUInt16LE(vc, o); o += 2
  buf.writeUInt16LE(tc, o); o += 2
  if (isSkinned) {
    for (let j = 0; j < 12; j++) {
      for (let k = 0; k < 3; k++) { buf.writeFloatLE(rig.joints[j][k], o); o += 4 }
    }
  }
  for (let ch = 0; ch < channels; ch++) {
    let p = 0
    for (let i = 0; i < vc; i++) {
      const v = qVerts[i][ch]
      buf[o++] = ch < 7 ? (v - p) & 255 : v
      p = v
    }
  }
  for (let i = 0; i < idxBytes.length; i++) buf[o++] = idxBytes[i]
  return { buf, vc, tc, boneHist }
}

const files = readdirSync(MODELS_DIR).filter((f) => f.endsWith('.glb')).sort()
const chunks = []
const keys = []
let totalTris = 0, totalVerts = 0

for (const file of files) {
  const key = file.replace(/\.glb$/, '')
  const rigPath = join(MODELS_DIR, key + '.rig.json')
  const rig = existsSync(rigPath) ? JSON.parse(readFileSync(rigPath, 'utf8')) : null
  const parsed = parseGlb(readFileSync(join(MODELS_DIR, file)), Boolean(rig))
  const packed = packMesh(parsed, rig)
  keys.push(key)
  chunks.push(packed.buf)
  totalTris += packed.tc
  totalVerts += packed.vc
  const rigNote = rig ? ` SKINNED bones=[${packed.boneHist.join(',')}]` : ''
  console.log(`  baked ${key.padEnd(16)} verts=${String(packed.vc).padStart(4)} tris=${String(packed.tc).padStart(4)} raw=${packed.buf.length}B${rigNote}`)
}

const matBuf = Buffer.alloc(2 + matPalette.length * 7 + 2)
matBuf.writeUInt16LE(matPalette.length, 0)
let mo = 2
for (const m of matPalette) for (let k = 0; k < 7; k++) matBuf[mo++] = m[k]
matBuf.writeUInt16LE(chunks.length, mo)

const rawAll = Buffer.concat([matBuf, ...chunks])
const compressed = deflateRawSync(rawAll, { level: 9 })
const b64 = compressed.toString('base64')

writeFileSync(
  OUT_FILE,
  `// Auto-generated by scripts/bake-meshes.mjs v2 (Meshy 7.5 Mixamo-rigged chars + Hero Revolver + Blender v2 Tavern).
// ${keys.length} meshes, ${totalVerts} verts, ${totalTris} tris, ${matPalette.length} PBR materials.
export const MESH_KEYS = ${JSON.stringify(keys)}
export const MESH_DATA_B64 = ${JSON.stringify(b64)}
`,
)
console.log(
  `[BakeV2] Wrote ${OUT_FILE}: ${keys.length} meshes, ${totalTris} tris, ${matPalette.length} mats, raw=${rawAll.length}B -> deflate=${compressed.length}B (b64=${b64.length} chars)`,
)
