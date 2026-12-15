import { buildResources, resourceView } from './sdk/resource-pack.mjs'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import { realpathSync } from 'node:fs'
import { build } from 'esbuild'
import { z } from 'zod'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
    const path = relative(root, realpathSync(resolve(name)))
    if (path === '..' || path.startsWith('..' + sep) || isAbsolute(path)) throw Error('跨工程依赖 ' + name)
  }
  for (const out of Object.values(result.metafile.outputs))
    for (const item of out.imports) {
      if (item.external && !(platform === 'browser' ? ['/config.js'] : ['node:crypto']).includes(item.path))
        throw Error('未授权外部依赖 ' + item.path)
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

const packet = {
  compatibility: JSON.parse(read('compatibility.json')),
  ...(resources ? { resources } : {}),
  format: 1,
  manifest: { ...manifest, theme },
  files,
  worker: await bundle('worker.js', 'node'),
  contract: {
    min: driver.min,
    max: driver.max,
    realtime: 1,
    action: z.toJSONSchema(driver.action),
    view: z.toJSONSchema(driver.view),
  },
}

mkdirSync('dist', { recursive: true })
writeFileSync('dist/release.json', JSON.stringify(packet))
console.log(
  manifest.id,
  manifest.version,
  'client',
  files['client.js'].length,
  'css',
  files['game.css'].length,
  'worker',
  packet.worker.length,
  'release',
  Buffer.byteLength(JSON.stringify(packet)),
)
