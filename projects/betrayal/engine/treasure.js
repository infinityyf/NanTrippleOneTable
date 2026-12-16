import { value } from '../catalog/public.js'

const cluePlaces = [
  [],
  ['catacombs'],
  ['wine_cellar'],
  ['library'],
  ['dining_room'],
  ['conservatory', 'underground_lake'],
  ['crypt', 'chapel'],
  ['attic', 'kitchen', 'storeroom', 'larder'],
  [],
  [],
  ['research_laboratory', 'operating_laboratory'],
  ['organ_room'],
  ['game_room'],
  ['statuary_corridor'],
  ['furnace_room'],
]

export function clueBonus(p, t) {
  let extra = p.clues.length
  for (const i of p.clues) {
    if (i === 8 && t.floor === 'basement') extra += 4
    if (i === 9) extra += 3
    if (!cluePlaces[i]?.includes(t.id)) continue
    extra +=
      i <= 4 ? 7 : i <= 6 ? 6 : i === 7 ? 5 : value(p, i <= 12 ? 'knowledge' : i === 13 ? 'might' : 'sanity')
  }
  return extra
}
