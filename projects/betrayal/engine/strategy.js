// Only the current player's projection. No deck, secret placement or opposing handbook.
import { links } from './map.js'
import { R } from '../catalog/public.js'
import { escapes, sanctuaries } from './sites.js'
export function objective(v, me) {
  const h = v.scenario
  if (!h) return []
  const at = me.at,
    tiles = v.board.filter((t) => !t.gone),
    bad = h.role === '叛徒'
  const live = v.players.filter((q) => !q.dead && q.at)
  const other = live.filter((q) => q.seat !== me.seat)
  const enemies = other.filter((q) => q.badge === (bad ? '英雄' : '叛徒')).map((q) => q.at)
  const withCard = (id) => [
    ...live.filter((q) => q.bag.includes(id)).map((q) => q.at),
    ...tiles.filter((t) => t.drops.includes(id)).map((t) => t.id),
  ]
  const has = (id) => me.bag.includes(id),
    is = (label) => me.status.includes(label)
  const mark = (k) => tiles.filter((t) => t.marks.includes(k)).map((t) => t.id)
  const unit = (k) => h.units.filter((m) => m.kind && (!k || m.kind === k)).map((m) => m.at)
  const same = (label) => live.filter((q) => q.status.includes(label)).map((q) => q.at)
  const fresh = (ids, k) => ids.filter((id) => !mark(k).includes(id))
  const n = h.number
  if (v.phase === 'monster' && h.active) {
    const m = h.active
    if (m.kind === '梦魇') return fresh(escapes, '梦魇逃离')
    if (m.kind === '食人怪人') return [...unit('受害者'), ...enemies]
    if (m.kind === '幽灵新娘' && !h.round) return live.filter((q) => q.seat === h.groom).map((q) => q.at)
    if (m.kind === '蛇头')
      return fresh(
        tiles.filter((t) => t.id !== m.at).map((t) => t.id),
        '蛇躯',
      )
    return live.filter((q) => q.badge === '英雄').map((q) => q.at)
  }
  if (bad)
    switch (n) {
      case 2:
        return unit('幽灵').length ? enemies : has('spirit_board') ? [at] : withCard('spirit_board')
      case 7:
        return is('除草喷剂') ? ['chasm', 'underground_lake', 'furnace_room'] : same('除草喷剂')
      case 14:
        return me.bag.length || !enemies.length ? ['pentagram_chamber'] : enemies
      case 26:
        return ['pentagram_chamber']
      case 19:
        return mark('颜料')
      case 32:
        return fresh(
          ['chapel', 'research_laboratory', 'operating_laboratory', 'game_room', 'pentagram_chamber'],
          '干扰',
        )
      case 33:
        return ['pentagram_chamber', 'chapel']
      case 36:
        return [...mark('划艇'), ...same('划艇')]
      case 46:
        return [...unit('受害者'), ...enemies]
      default:
        return enemies
    }
  switch (n) {
    case 2:
      return !unit('幽灵').length
        ? ['pentagram_chamber']
        : h.round && h.round < 5
          ? is('骸骨')
            ? ['crypt', 'graveyard']
            : ['attic', 'master_bedroom', 'bedroom']
          : unit('幽灵')
    case 3:
      return is('曼德拉草根') ? (has('book') ? unit('女巫') : withCard('book')) : mark('曼德拉草根')
    case 4:
      return [...same('蛛网'), ...same('蜘蛛卵'), 'entrance_hall']
    case 5:
      return !is('银弹') && !same('银弹').length
        ? ['research_laboratory', 'furnace_room']
        : has('revolver')
          ? enemies
          : withCard('revolver').length
            ? withCard('revolver')
            : ['attic', 'game_room', 'junk_room', 'master_bedroom', 'vault']
    case 6:
      return mark('宇宙飞船')
    case 7:
      return is('除草喷剂') ? unit('藤蔓') : has('book') ? ['research_laboratory', 'kitchen'] : withCard('book')
    case 8:
    case 11:
    case 22:
    case 38:
      return ['library', 'research_laboratory', 'pentagram_chamber', 'crypt', 'chapel'].filter(
        (id) => !h.used.includes(id),
      )
    case 10:
      return fresh(['master_bedroom', 'chapel', 'conservatory', 'game_room', 'library', 'attic'], '困住僵尸')
    case 12:
      return has('crystal_ball')
        ? h.units.filter((m) => m.target === me.seat || !live.some((q) => q.seat === m.target)).map((m) => m.at)
        : withCard('crystal_ball')
    case 13:
      return has('holy_symbol') || withCard('holy_symbol').some((i) => mark('沉睡者').includes(i))
        ? mark('沉睡者')
        : withCard('holy_symbol')
    case 14:
      return is('颜料')
        ? links({ board: tiles, tunnels: [] }, 'pentagram_chamber')
            .filter((e) => e.d >= 0)
            .map((e) => e.to)
        : mark('颜料')
    case 15:
      return [...mark('盾牌'), ...mark('古董盔甲'), ...unit('巨龙')]
    case 16:
      return mark('炸弹').length ? mark('炸弹') : ['basement_landing']
    case 17:
      return me.status.some((k) => k.includes('蜡烛'))
        ? fresh(
            tiles.filter((t) => t.floor === tiles.find((r) => r.id === h.origin)?.floor).map((t) => t.id),
            '仪式蜡烛',
          )
        : ['kitchen', 'dining_room', 'chapel', 'gallery']
    case 18:
      return h.furnaceLit ? ['entrance_hall'] : ['furnace_room']
    case 19:
      return is('颜料') ? ['gallery'] : mark('颜料')
    case 20:
      return h.progress >= 3 ? ['chapel'] : h.progress ? ['crypt'] : ['bedroom', 'dining_room', 'library']
    case 21:
      return has('medallion') ? unit('僵尸领主') : unit('僵尸')
    case 23:
      return unit('头部').length ? unit('头部') : withCard('crystal_ball')
    case 24:
      return ['organ_room']
    case 25:
      return fresh(
        tiles.map((t) => t.id),
        '已搜索',
      )
    case 26:
      return unit('老鼠')
    case 27:
      return fresh(
        [
          'library',
          'attic',
          'conservatory',
          'gardens',
          'kitchen',
          'operating_laboratory',
          'research_laboratory',
          'larder',
          'storeroom',
        ],
        '已收集原料',
      )
    case 28:
      return has('ring') ? unit('恶魔领主') : withCard('ring')
    case 29:
      return is('火把') ? unit('怪物') : ['charred_room', 'furnace_room', 'kitchen', 'pentagram_chamber']
    case 30:
      return [...unit('德古拉'), ...unit('吸血鬼新娘')]
    case 31:
      return is('降落伞')
        ? ['entrance_hall', 'tower', 'balcony', 'coal_chute', 'collapsed_room']
        : h.counters['降落伞']
          ? fresh(
              tiles.filter((t) => R[t.id].symbol === 'omen').map((t) => t.id),
              '已搜出降落伞',
            )
          : same('降落伞')
    case 32:
      return [...fresh(['game_room', 'tower', 'library'], '已调查'), 'organ_room']
    case 33:
      return has('book') ? ['chasm', 'furnace_room'] : withCard('book')
    case 35:
      return is('已登机')
        ? ['gardens', 'balcony', 'patio', 'tower', 'graveyard']
        : mark('玩具飞机').length
          ? mark('玩具飞机')
          : ['attic', 'game_room', 'bedroom', 'master_bedroom', 'storeroom']
    case 36:
      return mark('划艇').length ? mark('划艇') : same('划艇').length ? ['tower', 'balcony'] : ['attic']
    case 37:
      return mark('死神').some((id) => other.some((q) => q.badge === '英雄' && q.at === id))
        ? mark('圣印')
        : mark('死神')
    case 39:
      if (h.heir && me.seat !== h.heir && (has('spear') || has('ring')))
        return live.filter((q) => q.seat === h.heir).map((q) => q.at)
      return has('spear') && has('ring')
        ? ['statuary_corridor']
        : [...(has('spear') ? [] : withCard('spear')), ...(has('ring') ? [] : withCard('ring'))].filter(
            (id) => id !== at,
          )
    case 40:
      return mark('被埋者').length
        ? mark('被埋者')
        : fresh(
            tiles.filter((t) => t.floor === 'basement').map((t) => t.id),
            '已排除',
          )
    case 42:
      return mark('雕像')
    case 44:
      return fresh(sanctuaries, '回春仪式')
    case 45:
      return is('定时炸弹') ? [at] : enemies
    case 46:
      return unit('受害者').length ? unit('受害者') : ['entrance_hall']
    case 47:
      return has('skull') ? unit('蛇头') : withCard('skull')
    case 48:
      return h.progress >= v.players.length
        ? unit('猩红杰克')
        : withCard(h.weapon).length
          ? withCard(h.weapon)
          : ['library', 'chapel', 'attic']
    case 49:
      return unit('星界灵体')
    default:
      return []
  }
}
