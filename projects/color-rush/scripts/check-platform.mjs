// Read-only discovery. Never call profile, login, room, upload or installation APIs.
import {portraits} from '../identity.js'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
const base=new URL(process.env.NAN_PLATFORM??'http://127.0.0.1:4310/')
assert(base.protocol==='https:'||base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname))
const pkg=JSON.parse(readFileSync('dist/release.json','utf8'))
const {id,version,sdk,driver}=pkg.manifest
assert.equal(id,'color-rush')
async function get(path,allow404=false){
  const url=new URL(path,base)
  assert.equal(url.origin,base.origin)
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(25000)})
  if(allow404&&r.status===404)return null
  assert(r.ok,url.pathname+' HTTP '+r.status)
  return r.text()
}
const d=JSON.parse(await get('/.well-known/nan-platform.json'))
const route=d.contract.replace('{gameId}',id).replace('{version}',version)
const [types,api,release,contractText,icons]=await Promise.all([get(d.types),get(d.openapi),get(d.releaseSchema),get(route,true),get('/icons.svg')])
const player=types.match(/export type Player\s*=\s*\{([^}]+)\}/)?.[1]??''
const range=JSON.parse(api).components?.schemas?.profileRequest?.properties?.avatar
const published=contractText===null?null:JSON.parse(contractText)
const contract=published?.contract??published
const checks={
  sdk:d.protocol===sdk&&d.transport==='iframe+MessageChannel',
  identity:['id: string','name: string','avatar: number','seat: number | null'].every(t=>player.includes(t)),
  avatars:range?.minimum===0&&range?.maximum===portraits.length-1&&portraits.every(name=>{
    const svg=readFileSync('node_modules/@phosphor-icons/core/assets/regular/'+name+'.svg','utf8').trim()
    const symbol=svg.replace('<svg ','<symbol id="'+name+'" ').replace('</svg>','</symbol>')
    return icons.includes(symbol)&&pkg.files['client.js'].includes(svg.match(/<path d="([^"]+)"/)[1])
  }),
  releaseResources:!!JSON.parse(release).properties?.resources,
  discoveryResources:d.resources?.format===pkg.resources.format,
  contract:!!contract&&Object.keys(pkg.contract).every(k=>isDeepStrictEqual(contract[k],pkg.contract[k]))
}
console.log(JSON.stringify({origin:base.origin,id,version,driver,route,player:player.trim(),avatar:range,checks,contractStatus:published?'published':'HTTP 404'},null,2))
if(!Object.values(checks).every(Boolean))process.exitCode=2
