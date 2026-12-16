import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { session } from './session.js'
import { inspectCover } from './sdk/cover.mjs'
import { validatePack, resourceView, verifyPack } from './sdk/resource-pack.mjs'
import { createHash } from 'node:crypto'

const me = {id:'me',seat:7}
const other = {id:'other',seat:1}
const view = {window:14, matchId:'test', status:'active', players:[other,me], me, canAct:true}
function fixture(overrides = {}) {
  let hooks, last
  const messages = [], calls = []
  const mock = options => {
    hooks = options
    return {
      connected:Promise.resolve(), close:()=>{}, refresh:async()=>undefined,
      act:async (...args)=>{calls.push(args);return {window:15,finished:false}},
      ...overrides,
    }
  }
  const api = session(mock,'https://host.example',(v,ui)=>{last = {v,ui}},m=>messages.push(m))
  hooks.onView(view)
  return {api,hooks,calls,messages,state:()=>last}
}

test('caller window and unique command ID, lock until updated projection',async()=>{
  const {api,hooks,calls,state} = fixture()
  await Promise.all([api.send({}),api.send({})])
  assert.equal(calls.length,1)
  assert.equal(calls[0][1],14)
  assert.match(calls[0][2],/^[a-f0-9-]{36}$/)
  assert.equal(state().ui.writable,false)
  hooks.onView({...view,window:15})
  await api.send({})
  assert.notEqual(calls[0][2],calls[1][2])
})
test('spectator, released seat, wrong occupant, abort and finish never submit',async()=>{
  const {api,hooks,calls} = fixture()
  for (const delta of [{me:{seat:null}},{canAct:false},{me:{id:'x',seat:7}},{status:'aborted'},{status:'finished'}]) {
    hooks.onView({...view,...delta})
    await api.send({})
  }
  assert.equal(calls.length,0)
})
test('unknown result checks original receipt and never resends automatically',async()=>{
  const ids = []
  let sends=0
  const {api,state,messages} = fixture({
    async act(a,w,id) { sends++; ids.push(id); throw Object.assign(Error(),{code:'TIMEOUT'}) },
    async receipt(id) {
      ids.push(id)
      if (ids.length===2) throw Object.assign(Error(),{code:'NO_RECEIPT'})
      return {commandId:id,window:15,finished:false}
    },
  })
  await api.send({})
  assert.equal(state().ui.pending,true)
  assert.equal(state().ui.writable,false)
  assert.match(messages[0],/回执/)
  await api.send({})
  await api.confirm()
  assert.equal(sends,1)
  assert.equal(ids.length,3)
  assert.equal(new Set(ids).size,1)
  assert.equal(state().ui.pending,false)
  assert.equal(state().ui.writable,false)
})
test('old callback cannot restore a former seat after control transfer',async()=>{
  const wait = Promise.withResolvers()
  const {api,hooks,state} = fixture({refresh:()=>wait.promise})
  const refreshing = api.refresh()
  hooks.onView({...view,canAct:false,me:{seat:null},data:{}})
  wait.resolve({...view,data:{secret:'redacted'}})
  await refreshing
  assert.equal(state().v.me.seat,null)
  assert.deepEqual(state().v.data,{})
})
test('offline blocks controls until fresh view, lower window and closed callbacks ignored',async()=>{
  const {api,hooks,state,calls} = fixture()
  hooks.onStatus(false)
  hooks.onView(view)
  await api.send({})
  assert.equal(calls.length,0)
  hooks.onStatus(true)
  assert.equal(state().ui.writable,false)
  hooks.onView({...view,window:16,data:{}})
  hooks.onView({...view,window:15,data:{secret:'redacted'}})
  assert.equal(state().ui.writable,true)
  assert.deepEqual(state().v.data,{})
  api.close()
  hooks.onView(view)
  assert.equal(state().v.window,16)
})
test('stale submit and control loss block input without replay',async()=>{
  for(const code of ['STALE_WINDOW','CONTROL_LOST','ROOM_EXPIRED','MATCH_RELEASED']) {
    let n=0
    const {api,state}=fixture({act:async()=>{n++;throw Object.assign(Error(),{code})}})
    await api.send({})
    await api.send({})
    assert.equal(n,1)
    assert.equal(state().ui.writable,false)
  }
})
test('no reused pending command after match replacement',async()=>{
  const wait = Promise.withResolvers()
  let checks=0
  const {api,hooks,state} = fixture({act:()=>wait.promise,receipt:()=>checks++})
  const sent=api.send({})
  hooks.onView({...view,matchId:'new',window:1})
  wait.reject(Object.assign(Error(),{code:'TIMEOUT'}))
  await sent
  assert.equal(checks,0)
  assert.equal(state().ui.writable,true)
})
test('project cover and public resource inventory',()=>{
  const entries = ['boot/cover.webp','boot/cavern.webp'].map(path=>{
    const bytes = readFileSync('resources/'+path)
    if (path.endsWith('cover.webp')) assert.ok(inspectCover(bytes).width>=640)
    return {path,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
  })
  const pack={format:1,entries}
  assert.ok(validatePack(pack)<2*1024*1024)
  const media = resourceView('ember-deep',pack)
  assert.throws(()=>media.expand('nan-asset:boot/source.png'),/undeclared/)
  const preview = JSON.parse(readFileSync('dist/release.json','utf8'))
  assert.deepEqual(preview.resources.entries.slice(0,2),[entries[1],entries[0]])
  assert.equal(preview.resources.entries.length,38)
  verifyPack(preview.resources,'dist/resources')
  assert.ok(!JSON.stringify(preview.files).includes('source.png'))
  assert.equal(preview.contract.bot,1)
  assert.ok(preview.worker.length>0)
})
