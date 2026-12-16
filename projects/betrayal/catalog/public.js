import rooms from './rooms.json' with { type: 'json' }
import people from './characters.json' with { type: 'json' }
import items from './items.json' with { type: 'json' }
import omens from './omens.json' with { type: 'json' }
import events from './events.json' with { type: 'json' }
export const index = (rows) => Object.fromEntries(rows.map((row) => [row.id, row]))
export const R = index(rooms.rooms),
  C = index(people.characters),
  K = index([...items.cards, ...omens.cards, ...events.cards])
export const stats = { might: '力量', speed: '速度', knowledge: '知识', sanity: '理智' }
export const labels = {
  ground: '一层',
  upper: '楼上',
  basement: '地下室',
  omen: '预兆',
  item: '物品',
  event: '事件',
  none: '房间',
}
export const dir = ['north', 'east', 'south', 'west'],
  compass = ['北', '东', '南', '西']
export const delta = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]
export function doors(t) {
  return R[t.id].doors.map((d) => (dir.indexOf(d) + t.rot) % 4)
}
export const value = (p, k) => C[p.hero].traits[k].track[p.track[k]]
export const name = (id) => R[id]?.name_zh || K[id]?.name_zh || C[id]?.name_zh || id
export const tileURL = (id) => (R[id].is_starting_room ? 'boot' : 'play') + '/rooms/' + id + '.webp'
