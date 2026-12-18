export const W = 36,
  H = 20,
  HZ = 60
export const animals =
  '鸡 金刚鹦鹉 马 斑马 羊 公羊 浣熊 小熊猫 松鼠 臭鼬 兔子 机械兔 变色龙 美西螈 大象 猛犸象 猴子 机械猴 蛇 眼镜蛇 河马 三角龙 乌龟 犰狳 熊猫 棕熊 狐狸 恐狼 鸭嘴兽 巨嘴鸟'.split(
    ' ',
  )
export const maps = [
  // Name, spawn/flag (feet), terrain rectangles, picture top and height
  [
    '屋顶',
    [5, 13],
    [30, 13],
    [
      [0, 13, 8, 9],
      [24, 13, 12, 9],
    ],
    2,
    16.5,
  ],
  [
    '农场',
    [7, 13],
    [32, 8],
    [
      [0, 13, 14, 8],
      [30, 8, 6, 13],
      [14, 19, 16, 3],
      [14, 17, 5, 2],
    ],
    -1,
    25.35,
  ],
  [
    '冰山',
    [5, 14],
    [34, 12],
    [
      [0, 14, 7, 7],
      [31, 12, 5, 9],
    ],
    0,
    16.6,
  ],
  [
    '主机矩阵',
    [4, 10],
    [34, 15],
    [
      [0, 10, 7, 12],
      [17, 10, 2, 2],
      [29, 15, 7, 7],
    ],
    0,
    19.25,
  ],
  [
    '海滨码头',
    [6, 17],
    [34.6, 5],
    [
      [0, 17, 36, 5],
      [2, 5, 6, 1],
      [9, 5, 12, 1],
      [23, 5, 3, 1],
      [33, 5, 3, 1],
      [33, 6, 1, 11],
    ],
    2,
    16.3,
  ],
  [
    '崩塌之桥',
    [2, 14],
    [35, 8],
    [
      [0, 14, 4, 8],
      [32, 8, 4, 14],
    ],
    0,
    21.4,
  ],
].map(([name, start, goal, ground, top, height]) => ({ name, start, goal, ground, top, height }))
export const modes = ['经典派对', '纯跑酷', '竞速赛', '创意背包', '终极输家', '限时锦标赛']
export const items = {}
const add = (id, name, w, h, hint, flags = '') => {
  items[id] = {
    id,
    name,
    w,
    h,
    hint,
    trap: flags.includes('!'),
    attach: flags.includes('+'),
    bomb: flags.includes('*'),
    solid: !/[~+*]/.test(flags),
    motor: flags.includes('>'),
    index: Object.keys(items).length,
  }
}
add('wood', '长木板', 5, 1, '实心平台，适合跨越深坑')
add('barrel', '木桶', 2, 2, '可攀爬的木桶')
add('hay_bale', '干草垛', 3, 3, '用大草垛垫高')
add('l_girder', 'L 型钢梁', 4, 4, '转动钢梁，架起拐角')
add('stairs', '楼梯', 4, 4, '沿四个台阶上行')
add('scaffold', '脚手架', 5, 1, '仅两端能够落脚')
add('crumbling_block', '碎裂砖', 1, 1, '第三次着陆时永久碎裂')
add('blue_platform', '蓝色移动台', 3, 1, '来回移动 6 格', '>')
add('purple_platform', '紫色移动台', 2, 1, '来回移动 14 格', '>')
add('red_platform', '斜行移动台', 1, 1, '沿对角线往返', '>')
add('fan_platform', '螺旋桨台', 2, 1, '不要触碰平台底部', '!>')
add('ferris_wheel', '摩天轮', 7, 6, '四个吊篮循环升降', '~>')
add('tire', '轮胎', 2, 2, '分段旋转的驱动轴', '>')
add('gear', '齿轮', 1, 1, '持续旋转的驱动轴', '>')
add('treadmill', '传送带', 3, 1, '推动站在上面的动物', '>')
add('spring', '弹簧', 2, 2, '踩上弹起，配合跳跃更高')
add('fan', '鼓风机', 3, 1, '吹起迎风的动物')
add('hydrant', '消防栓', 1, 2, '周期性喷出可踩的水柱')
add('door', '伸缩门', 1, 3, '定时开关，小心夹伤', '!')
add('one_way_door', '单向门', 1, 4, '只能从一个方向通过')
add('paper_airplane_shooter', '纸飞机', 2, 4, '跳上飞机背部滑行')
add('dance_mover', '舞蹈平台', 2, 1, '站上按 R 跳舞驱动', '>')
add('barbed_wire', '铁丝网', 2, 1, '贴在实体边缘致死', '!+')
add('spike_ball', '刺球', 1, 1, '触碰即死', '!~')
add('spinning_saw', '旋转锯', 1, 1, '避开绕轴公转的圆锯', '!')
add('linear_saw', '滑轨锯', 6, 1, '锯片沿轨道来回移动', '!')
add('wrecking_ball', '摆锤', 1, 1, '躲开摆动的巨球', '!')
add('flipping_block', '翻转刺块', 1, 1, '每三秒翻转尖刺', '!')
add('trigger_spikes', '感应地刺', 3, 1, '踩上后延迟弹出', '!')
add('boxing_glove', '拳击手套', 1, 1, '接近后快速出拳', '!')
add('flamethrower', '喷火器', 1, 1, '间歇喷出斜向火焰', '!')
add('beehive', '蜂巢', 1, 4, '触碰后蜜蜂追击你', '!~')
add('ice', '冰面', 3, 1, '贴在平台上，降低摩擦', '+')
add('falling_block', '下坠刺块', 2, 1, '感应下方玩家后下砸', '!')
add('crossbow', '连弩', 1, 2, '每 1.2 秒射出一箭', '!')
add('hockey_shooter', '冰球机', 1, 2, '高速直线发射', '!')
add('tennisball_shooter', '网球炮', 1, 1, '斜向发射燃烧网球', '!')
add('black_hole', '黑洞', 1, 1, '吸引周围物体，中心致死', '!~')
add('teleporter', '传送门', 1, 2, '两扇门配对后传送', '~')
add('punching_flower', '拳击花', 1, 1, '接近时朝你出拳', '!')
add('magnet_platform', '磁力平台', 2, 1, '起跳后平台暂时消失')
add('jetpack', '喷气背包', 1, 1, '拾取后按跳跃键飞行', '~')
add('jetpack_dispenser', '背包机', 2, 2, '定时补充喷气背包')
add('cannon', '大炮', 2, 2, '吸入动物，蓄力后发射', '~')
add('mini_bomb', '迷你炸弹', 1, 1, '拆除 1 格内的物件', '*')
add('bomb', '炸弹', 3, 3, '拆除 3 × 3 范围内的物件', '*')
add('mega_bomb', '超级炸弹', 5, 5, '清空 5 × 5 范围', '*')
add('honey_glue', '蜂蜜', 1, 1, '粘合物件，也会压低跳跃', '+')
add('coin', '金币', 1, 1, '带到终点额外加 0.6 分', '~')
add('slowatch', '减速怀表', 1, 1, '全场慢动作 6 秒', '~')
export const kinds = Object.keys(items)
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
export const rect = (x, y, w, h) => ({ x, y, w, h })
export const overlap = (a, b, p = 0) =>
  a.x < b.x + b.w - p && a.x + a.w > b.x + p && a.y < b.y + b.h - p && a.y + a.h > b.y + p
export const dirs = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
]
export function block(k, x, y, r = 0, owner = 0, id = 0) {
  const { w, h } = items[k]
  return { ...rect(x, y, r % 2 ? h : w, r % 2 ? w : h), k, r, owner, id }
}
export function local(b, x, y, w, h) {
  const def = items[b.k]
  if (b.r === 1) return rect(b.x + def.h - y - h, b.y + x, h, w)
  if (b.r === 2) return rect(b.x + def.w - x - w, b.y + def.h - y - h, w, h)
  if (b.r === 3) return rect(b.x + y, b.y + def.w - x - w, h, w)
  return rect(b.x + x, b.y + y, w, h)
}
export function cells(b) {
  if (b.k === 'stairs') return [0, 1, 2, 3].map((i) => local(b, i, 3 - i, 1, 1))
  if (b.k === 'l_girder') return [local(b, 0, 0, 1, 3), local(b, 0, 3, 4, 1)]
  if (b.k === 'scaffold') return [local(b, 0, 0, 1, 1), local(b, 4, 0, 1, 1)]
  return [b]
}
export function terrain(map) {
  const list = maps[map].ground.map((a, i) => ({ ...rect(...a), id: -1 - i, k: 'floor', owner: 0, r: 0 }))
  if (map === 5)
    for (let x = 4; x < 32; x++) {
      const y = Math.round(x < 15 ? 9 + Math.abs(x - 10) * 0.65 : 5 + Math.abs(x - 25) * 0.56)
      list.push(block('crumbling_block', x, y, 0, 0, 100 + x))
    }
  return list
}
export const safeZones = (map) =>
  [maps[map].start, maps[map].goal].map(([x, y]) => rect(clamp(Math.floor(x) - 2, 0, W - 4), y - 4, 4, 4))
export const goalRect = (map) => {
  const [x, y] = maps[map].goal
  return rect(x - 0.56, y - 3, 1.12, 3.05)
}
export function surface(b) {
  return local(b, 0, 0.75, items[b.k].w, 0.25)
}
function adjacent(b, parent, other = false) {
  const edge = local(b, 0, other ? -0.06 : 1, items[b.k].w, 0.06)
  return cells(parent).some((c) => overlap(edge, c, 0.001))
}
// Each strip can bind two faces. Rebuild components on edits, never per physics tick.
export function attachments(list) {
  const groups = new Map(),
    faces = new Map()
  for (const b of list) {
    if (!items[b.k]?.attach) continue
    const solid = list.filter((x) => x.k === 'floor' || items[x.k].solid)
    const a = solid.find((x) => adjacent(b, x))
    if (!a) return null
    faces.set(b.id, a.id)
    if (b.k !== 'honey_glue') continue
    const c = solid.find((x) => adjacent(b, x, true))
    if (!c) continue
    const all = new Set([...(groups.get(a) || [a]), ...(groups.get(c) || [c])])
    if (
      [...all].filter((x) => items[x.k]?.motor).length > 1 ||
      ([...all].some((x) => x.k === 'floor') && [...all].some((x) => items[x.k]?.motor))
    )
      return null
    for (const x of all) groups.set(x, all)
  }
  const bindings = {}
  for (const [x, group] of groups) {
    const motor = [...group].find((y) => items[y.k]?.motor)
    if (motor && motor !== x) bindings[x.id] = motor.id
  }
  for (const [id, a] of faces) bindings[id] = bindings[a] ?? a
  return bindings
}
export function available(map, pieces, damage = {}) {
  return [...terrain(map), ...pieces].filter((b) => !(damage[b.id] >= 3))
}
export function invalid(map, pieces, b, damage = {}) {
  const def = items[b.k],
    list = available(map, pieces, damage)
  if (b.x < 0 || b.y < 1 || b.x + b.w > W || b.y + b.h > H) return '超出建造边界'
  if (safeZones(map).some((z) => overlap(b, z, b.k === 'black_hole' ? -1 : 0))) return '起点和终点需要留空'
  if (def.bomb) return ''
  if (cells(b).some((c) => list.some((p) => cells(p).some((q) => overlap(c, q))))) return '这里已经有物件了'
  if (!attachments([...list, b])) return '检查贴附方向或驱动轴'
  return ''
}
// A broken support cannot anchor strips or invalidate the next unrelated placement.
export function pruneAttachments(s) {
  const left = available(s.map, s.blocks, s.damage)
  s.blocks = s.blocks.filter(
    (p) => !items[p.k].attach || left.some((q) => (q.k === 'floor' || items[q.k].solid) && adjacent(p, q)),
  )
}
export function place(s, b) {
  const error = invalid(s.map, s.blocks, b, s.damage)
  if (error) return error
  if (items[b.k].bomb) {
    s.blocks = s.blocks.filter((p) => !cells(p).some((q) => overlap(b, q)))
    pruneAttachments(s)
    s.blast = [b.x, b.y, b.w, s.tick]
  } else s.blocks.push(b)
  return ''
}
