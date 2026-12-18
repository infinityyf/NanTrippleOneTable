import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
const icons =
  'dice-five dice-three squares-four door-open users-three user-circle bell arrow-right arrow-left arrow-up-right plus sign-in magnifying-glass x users robot armchair paper-plane-right check copy link-simple user-plus sign-out caret-down cards spade club diamond heart crown star lightning sun planet leaf sparkle lock-key chat-circle-dots image-square paper-plane-tilt'.split(
    ' ',
  )
const symbols = icons.map((name) => {
  const body = readFileSync('node_modules/@phosphor-icons/core/assets/regular/' + name + '.svg', 'utf8')
  return body.replace('<svg ', '<symbol id="' + name + '" ').replace('</svg>', '</symbol>')
})
// Frozen fallback for releases that predate signed cover art. New covers ship in game resources.
const legacy = JSON.parse(readFileSync('web/legacy-covers.json', 'utf8'))
mkdirSync('dist/covers', { recursive: true })
const covers = readdirSync('web/covers', { withFileTypes: true }).map((file) => {
  const match = /^([a-z][a-z0-9-]{1,39})\.webp$/.exec(file.name)
  if (!match || !file.isFile()) throw Error('Unexpected cover: ' + file.name)
  const data = readFileSync('web/covers/' + file.name)
  const key = createHash('sha256').update(data).digest('hex') + '.webp'
  if (legacy[match[1]] + '.webp' !== key) throw Error('旧封面已冻结，请随游戏版本交付 ' + file.name)
  writeFileSync('dist/covers/' + key, data)
  return [match[1], '/covers/' + key]
})
if (covers.length !== Object.keys(legacy).length) throw Error('Missing legacy artwork')
writeFileSync('dist/icons.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + symbols.join('') + '</svg>')
// Keep the decoder out of the lobby bundle. Serve the original standalone
// libheif distribution and license in a dedicated, short-lived worker.
const heif = 'node_modules/libheif-js/libheif-wasm/'
writeFileSync('dist/feedback-heic.js', [
  '/*! libheif-js · https://github.com/catdad-experiments/libheif-js',
  readFileSync(heif + 'LICENSE', 'utf8'),
  '*/',
  readFileSync(heif + 'libheif-bundle.js', 'utf8'),
  readFileSync('web/feedback-heic.js', 'utf8'),
].join('\n'))
await build({
  entryPoints: ['web/app.jsx'],
  define: { __COVER_URLS__: JSON.stringify(covers), __ICONS__: JSON.stringify('/static/'+createHash('sha256').update(readFileSync('dist/icons.svg')).digest('hex')+'/icons.svg') },
  outdir: 'dist',
  minify: true,
  bundle: true,
  jsx: 'automatic',
  jsxImportSource: 'preact',
  // Android system browsers can lag behind embedded chat browsers.
  target: 'es2019',
})

// A replaceable business layer with a fixed interface to the live socket/DB host.
// The generated module has no timers, database handles or platform-wide state.
await build({
  stdin: {
    contents: `export { dispatch, onlineGames, gameCounts } from './lobby.js'
      export { applyFrame, playBot } from './matches.js'`,
    resolveDir: 'server',
    sourcefile: 'platform-handlers.js',
  },
  outfile: 'dist/handlers.cjs',
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  bundle: true,
  banner: { js: 'module.exports = function load(require) { const module = {};' },
  footer: { js: 'return module.exports }' },
  plugins: [{
    name: 'shared-host',
    setup(api) {
      api.onResolve({ filter: /^\.\/(security|operations|voice|rooms|catalog)\.js$/ },
        ({ path }) => ({ path, external: true }))
    },
  }],
})
