import { buildResources, resourceView } from './sdk/resource-pack.mjs'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import { realpathSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'
import { z } from 'zod'
import driver from './rules.js'

const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const manifest = JSON.parse(read('game.json'))
if (manifest.version !== JSON.parse(read('package.json')).version) throw Error('请同步工程版本和游戏清单')

const bundle = async (file, platform) => {
  const result = await build({
    entryPoints: [file],
    platform,
    format: 'esm',
    bundle: true,
    metafile: true,
    write: false,
    minify: true,
    target: 'es2022',
    external: ['/config.js'],
  })
  const root = realpathSync('.')
  for (const name of Object.keys(result.metafile.inputs)) {
    const p = relative(root, realpathSync(resolve(name)))
    if (p === '..' || p.startsWith('..' + sep) || isAbsolute(p)) throw Error('跨工程依赖 ' + name)
  }
  for (const out of Object.values(result.metafile.outputs)) {
    for (const item of out.imports) {
      if (item.external && !(platform === 'browser' ? ['/config.js'] : ['node:crypto']).includes(item.path)) {
        throw Error('未授权外部依赖 ' + item.path)
      }
    }
  }
  return result.outputFiles[0].text
}

const files = {
  'index.html': read('index.html'),
  'game.css': read('game.css'),
  'client.js': await bundle('client.js', 'browser'),
}

const { theme } = JSON.parse(read('preview.json'))
const resources = buildResources()
const media = resourceView(manifest.id, resources)
media.html(files['index.html'])
media.expand(files['game.css'])

const worker = await bundle('worker.js', 'node')

const packet = {
  compatibility: JSON.parse(read('compatibility.json')),
  resources,
  format: 1,
  manifest: { ...manifest, theme },
  files,
  worker,
  contract: {
    min: driver.min,
    ...(driver.voice ? { voice: 1 } : {}),
    ...(driver.bot ? { bot: 1 } : {}),
    max: driver.max,
    action: z.toJSONSchema(driver.action),
    view: z.toJSONSchema(driver.view),
  },
}

const json = JSON.stringify(packet)
mkdirSync('dist', { recursive: true })
writeFileSync('dist/release.json', json)

const bootEntries = resources.entries.filter((e) => e.path.startsWith('boot/'))
const bootBytes = bootEntries.reduce((s, e) => s + e.bytes, 0)
const totalResBytes = resources.entries.reduce((s, e) => s + e.bytes, 0)

console.log(
  manifest.id,
  manifest.version,
  'dist/release.json',
  `(${(Buffer.byteLength(json) / 1024).toFixed(1)} KB / 2048 KB)`,
)
console.log(
  `  index.html: ${files['index.html'].length}/65536 | game.css: ${files['game.css'].length}/60000 | client.js: ${files['client.js'].length}/200000 | worker: ${worker.length}/1048576`,
)
console.log(
  `  resources: ${resources.entries.length}/2048 (${(totalResBytes / 1024 / 1024).toFixed(2)} MiB) | boot: ${bootEntries.length}/32 (${(bootBytes / 1024).toFixed(1)} KiB)`,
)
