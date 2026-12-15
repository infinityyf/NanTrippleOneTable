import { cpSync, readFileSync, writeFileSync, mkdirSync, existsSync, lstatSync } from 'node:fs'
import { join, resolve, relative, basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
const [target, id] = process.argv.slice(2)
if (!target || !id || !/^[a-z][a-z0-9-]{1,39}$/.test(id))
  throw Error('new-game.mjs <new-directory> <assigned-id>')
const dir = resolve(target)
const source = fileURLToPath(new URL('../assets/starter/', import.meta.url))
if (dir.startsWith(source)) throw Error('请选用独立目录')
// A standalone copy can live outside the website. In a checkout, only create projects/<id>.
const parent = dirname(dir)
if (basename(parent) === 'projects' && basename(dir) !== id)
  throw Error('游戏目录名必须与分配的 ID 一致')
for (let p = parent; ; p = dirname(p)) {
  if (existsSync(join(p, '.github', 'changed-projects.mjs')) ||
      (existsSync(join(p, 'docs', 'projects.md')) && existsSync(join(p, 'server', 'app.js')))) {
    if (dir !== join(p, 'projects', id)) throw Error('网站内请使用 projects/' + id)
    if (!existsSync(parent)) mkdirSync(parent)
    break
  }
  if (parent === join(p, 'projects') && existsSync(join(p, 'platform', '.github', 'changed-projects.mjs')))
    throw Error('请先进入 platform，在网站仓库的 projects/' + id + ' 中创建游戏')
  if (p === dirname(p)) break
}
if (lstatSync(parent).isSymbolicLink()) throw Error('不允许在链接目录下生成工程')
mkdirSync(dir)
cpSync(source, dir, {
  recursive: true,
  force: false,
  errorOnExist: true,
  filter: (path) => !/(?:^|[\\/])(?:node_modules|dist|\.git|.*\.pem)(?:[\\/]|$)/.test(relative(source,path)),
})
for (const file of ['package.json', 'package-lock.json', 'game.json']) {
  const path = join(dir, file)
  const doc = JSON.parse(readFileSync(path, 'utf8'))
  if (file === 'game.json') {
    doc.id = id
    doc.driver = id.length <= 36 ? id + '-v1' : id
  } else {
    doc.name = 'nan-' + id
    if (doc.packages) doc.packages[''].name = doc.name
  }
  writeFileSync(path, JSON.stringify(doc, null, 2) + '\n')
}
for (const group of ['boot','play','detail','original']) mkdirSync(join(dir,'resources',group),{recursive:true})
const port=18000+createHash('sha256').update(id).digest().readUInt16BE(0)%20000
const preview=join(dir,'preview.json')
writeFileSync(preview,JSON.stringify({...JSON.parse(readFileSync(preview,'utf8')),port},null,2)+'\n')
const readme=join(dir,'README.md')
writeFileSync(readme,readFileSync(readme,'utf8').replaceAll('4590',String(port)).replaceAll('<游戏ID>',id))
mkdirSync(join(dir,'scripts'))
const checker = readFileSync(new URL('./check.mjs', import.meta.url), 'utf8')
writeFileSync(join(dir, 'scripts', 'check.mjs'), checker.replace('../assets/starter/sdk/cover.mjs', '../sdk/cover.mjs'), { flag: 'wx' })
console.log(dir,port)
