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
const bundle = async (file, platform, offlineAssets = null) => {
  const result = await build({
    entryPoints: [file],
    platform,
    format: 'esm',
    bundle: true,
    metafile: true,
    write: false,
    minify: true,
    target: 'es2022',
    ...(offlineAssets
      ? {
          plugins: [
            {
              name: 'practice',
              setup(b) {
                b.onResolve({ filter: /^\/config\.js$/ }, () => ({ path: resolve('offline-assets.js') }))
              },
            },
          ],
          define: { OFFLINE_ASSETS: JSON.stringify(JSON.stringify(offlineAssets)) },
        }
      : { external: ['/config.js'] }),
  })
  const root = realpathSync('.')
  for (const name of Object.keys(result.metafile.inputs)) {
    const path = relative(root, realpathSync(resolve(name)))
    if (path === '..' || path.startsWith('..' + sep) || isAbsolute(path)) throw Error('跨工程依赖 ' + name)
  }
  for (const file of Object.values(result.metafile.outputs))
    for (const item of file.imports) {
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
  resources,
  format: 1,
  manifest: { ...manifest, theme },
  files,
  worker: await bundle('worker.js', 'node'),
  contract: {
    min: driver.min,
    ...(driver.voice ? { voice: 1 } : {}),
    ...(driver.bot ? { bot: 1 } : {}),
    max: driver.max,
    action: z.toJSONSchema(driver.action),
    view: z.toJSONSchema(driver.view),
  },
}
mkdirSync('dist', { recursive: true })
writeFileSync('dist/release.json', JSON.stringify(packet))
// A portable, self-contained practice board. No SDK or host credentials.
const assets = Object.fromEntries(
  resources.entries
    .filter((e) => e.path !== 'boot/cover.webp')
    .map((e) => [e.path, 'data:image/webp;base64,' + readFileSync('resources/' + e.path).toString('base64')]),
)
const css = files['game.css'].replace(/nan-asset:([a-z0-9_./-]+)/g, (_, name) => assets[name])
const inline = Object.fromEntries(
  Object.entries(assets).filter(([name]) => !files['game.css'].includes('nan-asset:' + name)),
)
const code = await bundle('offline.js', 'browser', inline)
const offline = files['index.html']
  .replace(/<link rel="stylesheet" href="\.\/game\.css"\s*\/?>/, () => '<style>' + css + '</style>')
  .replace(
    '<script type="module" src="./client.js"></script>',
    () => '<script type="module">' + code + '</script>',
  )
if (!offline.includes('<style>') || !offline.includes('<script type="module">'))
  throw Error('离线入口构建失败')
writeFileSync('dist/' + manifest.id + '.html', offline)
console.log(manifest.id, manifest.version, 'dist/release.json', 'dist/' + manifest.id + '.html')
