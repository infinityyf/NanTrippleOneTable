import * as z from 'zod/mini'
import {maps} from './maps.js'
import { randomInt } from 'node:crypto'
import { ensure } from './runtime.js'
import { W,H,upgrades } from './gameplay.js'
import { advance,begin,control,input,create,scores,setSeats } from './simulation.js'

const pos=z.int().check(z.gte(0),z.lte(W*H-1)), seat=z.int().check(z.gte(-4),z.lte(12))
const kind=z.enum(upgrades), uint=z.int().check(z.gte(0))
const mapId=uint.check(z.lte(maps.length-1))
const actor=z.strictObject({
  seat,skin:uint,pos,hp:uint,shield:z.boolean(),invulnerable:uint,
  range:uint, capacity:uint, speed:uint, points:uint,hits:uint,face:uint,moveAt:uint,moveTicks:z.optional(uint)
})
const corner=z.optional(z.int().check(z.gte(1),z.lte(4)))
export const action=z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('map'),mapId}),
  z.strictObject({type:z.literal('start'),fill:z.boolean()}),
  z.strictObject({type:z.literal('input'),dir:uint.check(z.lte(4)),drop:z.boolean(),corner,once:z.optional(z.literal(true))}),
  z.strictObject({type:z.literal('tap'),corner,dir:z.int().check(z.gte(1),z.lte(4))}),
  z.strictObject({type:z.literal('steer'),corner,dir:uint.check(z.lte(4))}),
  z.strictObject({type:z.literal('pulse')})
])
const effect=z.strictObject({id:uint,tick:uint,pos,seat,kind:z.optional(kind),
  type:z.enum(['place','burst','break','hurt','defend','get','warp'])})
export function project(s) {
  return {
    ...(s.bots?.length?{bots:s.bots}:{}),
    phase:s.phase, tick:s.tick, mapId:s.mapId??0, map:s.map.join(''), items:s.items, waves:s.waves, bombs:s.bombs,
    events:s.events,history:s.history, actors:s.actors.map(({direction,tap,corner,releaseAt,botAt,plantAt,glide,...visible})=>visible)
  }
}
export default {
  min:1, max:4, action,
  bot(view,seat) {
    // Human inputs usually advance the clock. A single fallback pulse keeps
    // spectators and disconnected clients moving without racing every player.
    if(view.bots?.[0]!==seat)return null
    if(view.phase==='running')return {type:'pulse'}
    if(view.phase==='waiting'&&view.actors.every(a=>a.seat<0||view.bots.includes(a.seat)))
      return {type:'start',fill:false}
    return null
  },
  view:z.strictObject({
    bots:z.optional(z.array(seat).check(z.maxLength(4))),
    phase:z.enum(['waiting','running','over']), tick:z.int(), mapId, map:z.string().check(z.length(W*H)),
    actors:z.array(actor).check(z.minLength(2),z.maxLength(4)),
    items:z.array(z.strictObject({pos,kind})),
    waves:z.array(z.strictObject({pos,seat,until:uint})),
    bombs:z.array(z.strictObject({pos,seat,range:uint,due:uint})),
    events:z.array(effect),history:z.array(effect).check(z.maxLength(3))
  }),
  setup({seats,bots=[]}) {
    ensure(seats.length>0 && seats.length<=4 && seats.every((v,i)=>Number.isInteger(v)&&v>0&&v<=12&&(!i||seats[i-1]<v)), 'SEATS','席位无效')
    ensure(bots.every(n=>seats.includes(n))&&new Set(bots).size===bots.length,'SEATS','机器人席位无效')
    const state=create(seats,randomInt(0x100000000))
    if(bots.length){
      state.bots=bots
      setSeats(state,seats,false)
    }
    return state
  },
  project,
  reduce(s,{seat,action}) {
    const p=s.actors.find(a=>a.seat===seat && seat>0)
    ensure(p,'SEAT','旁观者不能操作')
    ensure(s.phase!=='over','FINISHED','本局已结束')
    const first=s.actors.find(a=>a.seat>0&&!s.bots?.includes(a.seat))??s.actors[0]
    if(s.bots?.includes(seat))ensure(['start','pulse'].includes(action.type),'SEAT','电脑只由模拟时钟控制')
    const now=Date.now()
    if(action.type==='map'){
      ensure(s.phase==='waiting' && p===first,'MAP_LOCKED','仅房主可在开局前选择地图')
      if(action.mapId!==s.mapId){
        const seats=s.actors.filter(a=>a.seat>0).map(a=>a.seat)
        Object.assign(s,create(seats,s.seed,action.mapId))
        if(s.bots?.length)setSeats(s,seats,false)
      }
      return {}
    }
    if(action.type==='start'){
      ensure(s.phase==='waiting' && p===first,'START','由首位玩家开始对战')
      setSeats(s,s.actors.filter(a=>a.seat>0).map(a=>a.seat),!s.bots?.length&&action.fill)
      begin(s,now)
    } else {
      ensure(s.phase==='running','WAIT','尚未开始')
      // Contended first steps can share a decision window. Only store one
      // private intent per seat. The next public tick resolves all of them.
      if(action.type==='tap'||action.type==='steer'){
        ensure(p.hp&&s.tick>=0,'WAIT','当前无法移动')
        control(s,p,action.dir,false,action.type==='tap',action.corner)
        return {private:true}
      }
      // Do not replay the previous heading (or automatic terrain) while
      // catching up the clock for a turn. Never backdate the new step.
      const held=s.tick<p.releaseAt?p.direction:0
      const turning=action.type==='input'&&(
        action.dir ? action.dir!==(p.tap||held) : !!held
      )
      advance(s,now,turning?p:null)
      if(action.type==='input')input(s,p,action)
    }
    return s.phase==='over'?{scores:scores(s).slice(0,s.actors.filter(a=>a.seat>0).length)}:{}
  }
}
