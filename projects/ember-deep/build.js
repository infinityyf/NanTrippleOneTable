import { z } from 'zod'
import driver from './rules.js'
import { audit } from './inventory.js'
import { build } from 'esbuild'
import { readFileSync, realpathSync, mkdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, relative, sep, basename } from 'node:path'
import { buildResources, verifyPack, resourceView } from './sdk/resource-pack.mjs'
import { inspectCover } from './sdk/cover.mjs'

const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const manifest = JSON.parse(read('game.json'))
const pkg = JSON.parse(read('package.json'))
const root = realpathSync('.')
if (manifest.id !== basename(root) || manifest.version !== pkg.version || pkg.name !== 'nan-' + manifest.id)
  throw Error('目录、游戏 ID 或版本不匹配')

audit()
async function bundle(file,platform) {
const result = await build({
  entryPoints: [file], platform, format: 'esm', bundle: true,
  external: ['/config.js'], metafile: true, write: false, minify: true, target: 'es2022',
})
for (const path of Object.keys(result.metafile.inputs)) {
  const local = relative(root, realpathSync(path))
  if (local === '..' || local.startsWith('..' + sep) || isAbsolute(local))
    throw Error('禁止跨项目引用 ' + path)
}
for(const output of Object.values(result.metafile.outputs)) for(const item of output.imports)
  if(item.external && item.path!==(platform==='browser'?'/config.js':'node:crypto')) throw Error(item.path)
return result.outputFiles[0].text
}
const files = {
  'index.html': read('index.html'),
  'client.js': await bundle('client.js','browser'),
  'game.css': read('game.css'),
}
for (const [file, limit] of Object.entries({'index.html':65536, 'client.js':200000, 'game.css':60000}))
  if (files[file].length > limit) throw Error(file + ' 超过平台限制')

mkdirSync('dist', {recursive:true})
const resources = buildResources()
verifyPack(resources, 'dist/resources')
const media = resourceView(manifest.id, resources)
media.html(files['index.html'])
media.expand(files['game.css'])
const { width, height } = inspectCover(readFileSync('resources/boot/cover.webp'))
const packet={
  format:1, manifest, files, resources, compatibility:JSON.parse(read('compatibility.json')),
  worker:await bundle('worker.js','node'),
  contract:{min:driver.min,max:driver.max,bot:1,action:z.toJSONSchema(driver.action),view:z.toJSONSchema(driver.view)},
}
const json=JSON.stringify(packet)
if(Buffer.byteLength(json)>2097152 || packet.worker.length>1048576) throw Error('超过平台容量限制')
writeFileSync('dist/release.json',json)
console.log(manifest.id,manifest.version,width+'×'+height,resources.entries.length+' 项资源',Buffer.byteLength(json),'bytes')
