import {prepareMedia} from './prepare-media.js'
import {buildResources,resourceView} from './sdk/resource-pack.mjs'
import { symbols } from './icons.js'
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
  for (const output of Object.values(result.metafile.outputs))
    for (const item of output.imports) {
      if (item.external && !(platform === 'browser' ? ['/config.js'] : file==='preview.js'?['node:crypto','node:http','node:fs','node:path','node:fs/promises','node:stream/promises']:['node:crypto']).includes(item.path))
        throw Error('未授权外部依赖 ' + item.path)
    }
  const code=result.outputFiles[0].text
  return platform==='node'?code+'\n/*! '+read('node_modules/zod/LICENSE')+' */':code
}
const resources=buildResources(await prepareMedia())
const media=resourceView(manifest.id,resources)
const styles=read('local.css').replaceAll('/media/wood.jpg','nan-asset:boot/wood.webp')
  .replace(/\/media\/pieces\/(\d+).png/g,'nan-asset:boot/$1.webp')
  .replace(/^body\{/m,'body[data-gallery="resources"]{')
  .replace(/^aside,\.toolbar\{/m,'[data-gallery="resources"] :is(aside,.toolbar){')
  .replace(/^(\.painting|\.deck):after\{/gm,'[data-gallery="resources"] $1:after{')
  .replace(/^\.painting \.cost\{/m,'[data-gallery="resources"] .painting .cost{')
media.expand(styles)
console.log('资源',resources.entries.length,resources.entries.reduce((s,e)=>s+e.bytes,0),'bytes')
const files = {
  'index.html': read('index.html').replace('<!--symbols-->',symbols()),
  'game.css': read('game.css')+'\n'+styles,
  'client.js': await bundle('client.js', 'browser')+'\n/*! '+read('node_modules/lucide-static/LICENSE')+' */',
}
const { theme } = JSON.parse(read('preview.json'))
const packet = {
  format: 1,
  compatibility:JSON.parse(read('compatibility.json')),
  resources,
  manifest: { ...manifest, theme },
  files,
  worker: await bundle('worker.js', 'node'),
  contract: {
    min: driver.min,
    bot: 1,
    max: driver.max,
    action: z.toJSONSchema(driver.action),
    view: z.toJSONSchema(driver.view),
  },
}
mkdirSync('dist', { recursive: true })
writeFileSync('dist/release.json', JSON.stringify(packet))
writeFileSync('dist/contract.json',JSON.stringify(packet.contract,null,2))
writeFileSync('dist/gallery.mjs',await bundle('gallery.js','browser'))
writeFileSync('dist/local.mjs',await bundle('preview.js','node'))
console.log(manifest.id, manifest.version, 'dist/release.json')
