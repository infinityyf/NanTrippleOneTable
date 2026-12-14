import { z } from 'zod'
import {maps} from './maps.js'
import { randomInt } from 'node:crypto'
import { ensure } from './runtime.js'
import { W,H,upgrades } from './gameplay.js'
import { advance,begin,input,create,scores,setSeats } from './simulation.js'

const pos=z.int().min(0).max(W*H-1), seat=z.int().min(-4).max(12)
const kind=z.enum(upgrades), uint=z.int().nonnegative()
const mapId=uint.max(maps.length-1)
const actor=z.strictObject({
  seat,skin:uint,pos,hp:uint,shield:z.boolean(),invulnerable:uint,
  range:uint, capacity:uint, speed:uint, points:uint,hits:uint,face:uint,moveAt:uint,moveTicks:uint.optional()
})
export const action=z.discriminatedUnion('type',[
  z.strictObject({type:z.literal('map'),mapId}),
  z.strictObject({type:z.literal('start'),fill:z.boolean()}),
  z.strictObject({type:z.literal('input'),dir:uint.max(4),drop:z.boolean(),once:z.literal(true).optional()}),
  z.strictObject({type:z.literal('tap'),dir:z.int().min(1).max(4)}),
  z.strictObject({type:z.literal('pulse')})
])
const effect=z.strictObject({id:uint,tick:uint,pos,seat,kind:kind.optional(),
  type:z.enum(['place','burst','break','hurt','defend','get','warp'])})
export function project(s) {
  return {
    phase:s.phase, tick:s.tick, mapId:s.mapId??0, map:s.map.join(''), items:s.items, waves:s.waves, bombs:s.bombs,
    events:s.events,history:s.history, actors:s.actors.map(({direction,tap,releaseAt,botAt,plantAt,glide,...visible})=>visible)
  }
}
export default {
  min:1, max:4, action,
  view:z.strictObject({
    phase:z.enum(['waiting','running','over']), tick:z.int(), mapId, map:z.string().length(W*H),
    actors:z.array(actor).min(2).max(4),
    items:z.array(z.strictObject({pos,kind})),
    waves:z.array(z.strictObject({pos,seat,until:uint})),
    bombs:z.array(z.strictObject({pos,seat,range:uint,due:uint})),
    events:z.array(effect),history:z.array(effect).max(3)
  }),
  setup({seats}) {
    ensure(seats.length>0 && seats.length<=4 && seats.every((v,i)=>Number.isInteger(v)&&v>0&&v<=12&&(!i||seats[i-1]<v)), 'SEATS','席位无效')
    return create(seats,randomInt(0x100000000))
  },
  project,
  reduce(s,{seat,action}) {
    const p=s.actors.find(a=>a.seat===seat && seat>0)
    ensure(p,'SEAT','旁观者不能操作')
    ensure(s.phase!=='over','FINISHED','本局已结束')
    const now=Date.now()
    if(action.type==='map'){
      ensure(s.phase==='waiting' && p===s.actors[0],'MAP_LOCKED','仅房主可在开局前选择地图')
      if(action.mapId!==s.mapId){
        const seats=s.actors.filter(a=>a.seat>0).map(a=>a.seat)
        Object.assign(s,create(seats,s.seed,action.mapId))
      }
      return {}
    }
    if(action.type==='start'){
      ensure(s.phase==='waiting' && p===s.actors[0],'START','由首位玩家开始对战')
      setSeats(s,s.actors.filter(a=>a.seat>0).map(a=>a.seat),action.fill)
      begin(s,now)
    } else {
      ensure(s.phase==='running','WAIT','尚未开始')
      // Contended first steps can share a decision window. Only store one
      // private intent per seat. The next public tick resolves all of them.
      if(action.type==='tap'){
        ensure(p.hp&&s.tick>=0,'WAIT','当前无法移动')
        p.direction=0
        p.tap=action.dir
        return {private:true}
      }
      advance(s,now)
      if(action.type==='input')input(s,p,action)
    }
    return s.phase==='over'?{scores:scores(s).slice(0,s.actors.filter(a=>a.seat>0).length)}:{}
  }
}
