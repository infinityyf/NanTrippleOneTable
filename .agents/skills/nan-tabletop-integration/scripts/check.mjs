import { lstatSync, readFileSync, readdirSync, realpathSync, existsSync } from 'node:fs'
import { join, relative, resolve, isAbsolute, dirname, sep } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { coverPolicy, inspectCover } from '../assets/starter/sdk/cover.mjs'
const [dir, id, mode = 'release', ...options] = process.argv.slice(2)
assert(
  dir && id && /^[a-z][a-z0-9-]{1,39}$/.test(id) && ['release', 'external', 'static'].includes(mode),
  'check.mjs <root> <assignedId> <release|external|static>',
)
assert(options.every((o) => mode === 'release' && ['--require-compatibility', '--require-cover'].includes(o)), '未知检查选项')
assert(!lstatSync(resolve(dir)).isSymbolicLink(), '禁止使用链接工程')
const root = realpathSync(dir)
assert(!existsSync(join(root, '.gitmodules')), '禁止在游戏工程内引用子模块')
function inside(path) {
  const name = relative(root, path)
  return !(name === '..' || name.startsWith('..' + sep) || isAbsolute(name))
}
const read = (name) => {
  const p = join(root, name)
  assert(inside(realpathSync(p)) && !lstatSync(p).isSymbolicLink(), '跨工程文件 ' + name)
  return readFileSync(p, 'utf8')
}
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, e.name)
    assert(!e.isSymbolicLink(), '禁止链接 ' + file)
    if (['.git', 'node_modules', 'dist', 'coverage', '.agents'].includes(e.name)) continue
    if (e.isDirectory()) {
      walk(file)
      continue
    }
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue
    const content = readFileSync(file, 'utf8')
    for (const [, spec] of content.matchAll(/(?:\bfrom\s*|\b(?:require|import)\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      if (spec.startsWith('.')) assert(inside(resolve(dirname(file), spec)), '跨工程 import ' + spec)
      else if (isAbsolute(spec) || /^(file|[a-z]):/i.test(spec))
        assert(['/config.js', '/sdk/client.js', '/sdk/resources.js', '/sdk/log.js'].includes(spec), '跨工程路径 ' + spec)
    }
  }
}
walk(root)
if (existsSync(join(root, 'package.json'))) {
  const pkg = JSON.parse(read('package.json'))
  assert(!pkg.workspaces, '游戏须独立构建')
  for (const ref of Object.values({
    ...pkg.dependencies,
    ...pkg.devDependencies,
    ...pkg.optionalDependencies,
  }))
    assert(!/^(workspace:|file:|link:|\.\.?[/\\]|[/\\]|[A-Za-z]:)/i.test(ref), '本地依赖 ' + ref)
  if (existsSync(join(root, 'package-lock.json'))) {
    const lock = JSON.parse(read('package-lock.json'))
    if (mode === 'release' && pkg.version) {
      assert.equal(lock.version, pkg.version, '锁文件版本与工程不一致')
      if (lock.packages?.['']) assert.equal(lock.packages[''].version, pkg.version, '锁文件根包版本与工程不一致')
    }
    for (const [path, p] of Object.entries(lock.packages ?? {}))
      assert(!p.link && inside(resolve(root, path)) && !/^file:/.test(p.resolved ?? ''), '锁文件包含外部工程')
  }
}
const m = JSON.parse(read('game.json'))
if (mode === 'release' && existsSync(join(root, 'package.json'))) {
  const version = JSON.parse(read('package.json')).version
  if (version) assert.equal(version, m.version, '工程版本与游戏清单不一致')
}
assert.equal(m.id, id, '游戏 ID 与分配不一致')
assert.equal(m.sdk, 1)
assert(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(m.version))
assert(/^[a-z][a-z0-9-]{1,39}$/.test(m.driver))
for (const [k, n] of Object.entries({ name: 24, description: 140, genre: 12 }))
  assert(typeof m[k] === 'string' && m[k].trim() && m[k].length <= n, '清单字段 ' + k)
const limits = { 'index.html': 65536, 'client.js': 200000, 'game.css': 60000 }
let body, files
if (mode === 'external') {
  const entry = new URL(m.entry)
  assert(entry.protocol === 'https:' && !entry.username && !entry.password && !entry.search && !entry.hash)
  body = read('game.json')
} else {
  assert(!Object.hasOwn(m, 'entry'))
  if (mode === 'release') {
    body = read('dist/release.json')
    assert(Buffer.byteLength(body) <= 2097152)
    const p = JSON.parse(body)
    if (options.includes('--require-compatibility')) assert(p.compatibility, '新游戏和新版本须声明 compatibility')
    if (Object.hasOwn(p, 'compatibility')) {
      const c = p.compatibility
      assert(c && Object.keys(c).every((k) => ['reads', 'saveSchema', 'notes'].includes(k)))
      assert(
        Number.isSafeInteger(c.saveSchema) &&
          c.saveSchema > 0 &&
          Array.isArray(c.reads) &&
          c.reads.length <= 32 &&
          c.reads.every((x) => Number.isSafeInteger(x) && x > 0) &&
          c.reads.includes(c.saveSchema),
        '存档兼容版本不合法',
      )
      assert(c.notes === undefined || (typeof c.notes === 'string' && c.notes.length <= 500))
      if (existsSync(join(root, 'compatibility.json')))
        assert.deepEqual(c, JSON.parse(read('compatibility.json')))
    } else assert(!existsSync(join(root, 'compatibility.json')), '缺少已声明的 compatibility')
    const fields = ['contract', 'files', 'format', 'manifest', 'worker']
    if (Object.hasOwn(p, 'resources')) {
      fields.push('resources')
      const pack = p.resources
      assert.deepEqual(Object.keys(pack).sort(), ['entries', 'format'])
      assert(
        pack.format === 1 &&
          Array.isArray(pack.entries) &&
          pack.entries.length > 0 &&
          pack.entries.length <= 2048,
      )
      const keys = new Set()
      let total = 0,
        boot = 0,
        initial = 0
      for (const e of pack.entries) {
        assert.deepEqual(Object.keys(e).sort(), ['bytes', 'path', 'sha256'])
        assert(
          typeof e.path === 'string' &&
            e.path.length <= 144 &&
            /^(boot|play|detail|original)\/(?:[a-z0-9][a-z0-9_-]*\/)*[a-z0-9][a-z0-9_-]*\.(?:webp|jpg|png|avif|ogg|mp3|woff2)$/.test(
              e.path,
            ) &&
            !keys.has(e.path),
          '资源路径或重复 ' + e.path,
        )
        assert(
          typeof e.sha256 === 'string' &&
            /^[a-f0-9]{64}$/.test(e.sha256) &&
            Number.isSafeInteger(e.bytes) &&
            e.bytes > 0 &&
            e.bytes <= 16777216,
        )
        if (e.path.startsWith('boot/')) {
          assert(!/\.(mp3|ogg)$/.test(e.path))
          boot += e.bytes
          initial++
        }
        total += e.bytes
        assert(initial <= 32 && boot <= 2097152 && total <= 268435456, '超出资源预算')
        keys.add(e.path)
        const path = join(root, 'dist', 'resources', e.sha256 + '.' + e.path.split('.').at(-1))
        const st = lstatSync(path)
        assert(
          inside(realpathSync(path)) &&
            realpathSync(path) === path &&
            st.isFile() &&
            st.nlink === 1 &&
            st.size === e.bytes,
          '资源缺失、越界或长度错误 ' + e.path,
        )
        assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), e.sha256, e.path)
      }
      for (const text of [p.files['index.html'], p.files['game.css'] ?? ''])
        for (const [, name] of text.matchAll(/nan-asset:([a-z0-9_./-]+)/g))
          assert(keys.has(name), '未声明资源 ' + name)
      console.log('resources', keys.size, 'boot', boot, 'total', total)
    }
    const source = join(root, 'resources', coverPolicy.path)
    const cover = p.resources?.entries.find((e) => e.path === coverPolicy.path)
    if (options.includes('--require-cover') || existsSync(source) || cover) {
      assert(cover && existsSync(source), '封面须提交 resources/boot/cover.webp 并包含在构建产物中')
      const stat = lstatSync(source)
      assert(stat.isFile() && stat.nlink === 1 && stat.size === cover.bytes && realpathSync(source) === source, '封面来源或大小错误')
      assert(cover.bytes <= coverPolicy.maxBytes, '封面超过 512 KiB')
      const bytes = readFileSync(source)
      assert.equal(createHash('sha256').update(bytes).digest('hex'), cover.sha256, '原图与发布包封面不一致')
      const { width, height } = inspectCover(bytes)
      console.log('cover', width, height, cover.bytes, cover.sha256)
    }
    if (p.compatibility) fields.push('compatibility')
    assert.deepEqual(Object.keys(p).sort(), fields.sort())
    assert.equal(p.format, 1)
    const { theme, ...base } = p.manifest
    assert.deepEqual(base, Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'theme')))
    assert(!m.theme || m.theme === theme)
    assert(!theme || ['cards', 'stones', 'cubes'].includes(theme))
    assert(!Object.hasOwn(p.contract, 'realtime') || p.contract.realtime === 1, '不支持的实时协议')
    assert(!Object.hasOwn(p.contract, 'voice') || p.contract.voice === 1, '不支持的语音协议')
    const { min, max, view, action } = p.contract
    assert(!Object.hasOwn(p.contract, 'bot') || p.contract.bot === 1, '不支持的机器人协议')
    assert(
      Number.isInteger(min) && Number.isInteger(max) && min >= 1 && max <= 12 && min <= max && view && action,
    )
    for (const schema of [view, action])
      assert(typeof schema === 'object' && !Array.isArray(schema) && Object.keys(schema).length, '动作和视图须提供明确的 Schema')
    assert(typeof p.worker === 'string' && p.worker.length > 0 && p.worker.length <= 1048576)
    files = p.files
  } else {
    files = Object.fromEntries(
      Object.keys(limits)
        .filter((f) => existsSync(join(root, f)))
        .map((f) => [f, read(f)]),
    )
    body = JSON.stringify({ manifest: m, files })
    assert(Buffer.byteLength(body) <= 524288)
  }
  assert(files['index.html'] && files['client.js'])
  for (const [name, s] of Object.entries(files))
    assert(
      Object.hasOwn(limits, name) && typeof s === 'string' && s.length <= limits[name],
      '不允许的资源或长度 ' + name,
    )
}
assert(!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(body), '产物包含私钥')
console.log(id, m.version, mode, 'sha256', createHash('sha256').update(body).digest('hex'))
