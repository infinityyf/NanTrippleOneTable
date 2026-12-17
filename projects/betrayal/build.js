import { buildResources, resourceView, validatePack } from './sdk/resource-pack.mjs'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import { realpathSync } from 'node:fs'
import { build } from 'esbuild'
import { z } from 'zod'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import driver from './rules.js'
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const manifest = JSON.parse(read('game.json'))
if (manifest.version !== JSON.parse(read('package.json')).version) throw Error('请同步工程版本和游戏清单')
// Source packs include editorial metadata and alternate representations. Keep only
// fields used by this target, without a runtime scan or a public copy of the handbooks.
function compactCatalog(platform) {
  const browser = platform === 'browser'
  return {
    name: 'catalog',
    setup(build) {
      build.onLoad({ filter: /[\\/]catalog[\\/].+\.json$/ }, ({ path }) => {
        const json = JSON.parse(read(path))
        const pick = (obj, fields) => Object.fromEntries(fields.map((k) => [k, obj[k]]))
        let payload = json
        if (json.traitor_selector) {
          if (browser) throw Error('不可在客户端引用阵营手册')
          payload = pick(json, ['title_zh', 'traitor_selector', 'survivor_paragraphs', 'traitor_paragraphs'])
        } else if (json.characters) {
          payload = {
            characters: json.characters.map((c) =>
              pick(c, [
                'id',
                'name_zh',
                'color',
                'traits',
                'age',
                'birthday',
                'hobbies_zh',
                ...(browser ? ['name_en'] : []),
              ]),
            ),
          }
        } else if (json.rooms) {
          payload = {
            rooms: json.rooms.map((t) =>
              pick(t, [
                'id',
                'name_zh',
                'doors',
                'symbol',
                'is_starting_room',
                ...(browser
                  ? ['rules_zh']
                  : ['rules_raw', 'in_exploration_deck', 'allowed_floors', 'has_windows', 'window_edges']),
              ]),
            ),
          }
        } else if (json.cards) {
          payload = {
            cards: json.cards.map((c) =>
              pick(c, [
                'id',
                'type',
                'name_zh',
                'transfer',
                ...(browser ? ['name_en', 'rules_zh'] : ['rules_raw']),
              ]),
            ),
          }
        } else if (browser) throw Error('非公开目录 ' + path)
        return { contents: JSON.stringify(payload), loader: 'json' }
      })
    },
  }
}
const bundle = async (file, platform) => {
  const result = await build({
    entryPoints: [file],
    plugins: [compactCatalog(platform)],
    platform,
    format: 'esm',
    bundle: true,
    metafile: true,
    write: false,
    minify: true,
    charset: 'utf8',
    target: 'es2022',
    external: ['/config.js'],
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
// Keep the original art library stable. Only portraits and the cover are needed for the draft.
// Moving a logical path does not change the immutable content key written by the SDK.
for (const entry of resources.entries) {
  if (/^boot\/(rooms|tokens|cards_backs)\//.test(entry.path))
    entry.path = entry.path.replace(/^boot\//, 'play/')
}
resources.entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
validatePack(resources)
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
console.log(manifest.id, manifest.version, 'dist/release.json')
