// Each station has its own equipment and procedure. Room 0 contains the council.
export const equipment = [
  [
    null,
    ['货签核验', 2],
    ['信标接线', 4],
    ['镜面除尘', 5],
    ['光束聚焦', 6],
    ['捕获星轨', 6],
    ['注入氦盐', 7],
    ['废料分拣', 8],
    ['引导靠泊', 9],
  ],
  [
    null,
    ['风向归零', 3],
    ['天图授权', 2],
    ['采集光谱', 1],
    ['转发波束', 6],
    ['气压采样', 7],
    ['平衡升力', 9],
    ['缆索接线', 4],
    ['寻日追光', 6],
    ['航电排障', 8],
  ],
  [
    null,
    ['泉压检测', 7],
    ['探针接线', 4],
    ['冷凝取样', 8],
    ['冰芯定向', 3],
    ['点火排序', 0],
    ['校准震波', 1],
    ['钻头锁定', 6],
    ['异样分离', 8],
    ['热泵加压', 9],
  ],
  [
    null,
    ['车次验签', 2],
    ['制动排线', 4],
    ['装载磁能', 7],
    ['瞭望定位', 6],
    ['计时复核', 0],
    ['排出积砂', 5],
    ['尾灯通电', 4],
    ['矿石分选', 8],
    ['冷却调压', 9],
    ['货梯调度', 3],
  ],
  [
    null,
    ['孵化编号', 0],
    ['叶脉接线', 4],
    ['蓝藻取样', 8],
    ['菌株配对', 2],
    ['收集雨露', 7],
    ['微量灌溉', 9],
    ['清理根须', 5],
    ['珊瑚定位', 6],
    ['花粉校准', 1],
    ['转动光叶', 3],
  ],
]
export const effects = ['离港焰', '日晕', '极光', '电弧', '开花']
export const mechanism = [
  '脉冲排序',
  '频段校准',
  '同步密钥',
  '相位对接',
  '导线配对',
  '清洁滤网',
  '移动追踪',
  '蓄能释放',
  '异常标本',
  '双阀调压',
]
export const groupNames = { common: '公共', short: '短程', long: '长程', visual: '可见' }
export function allocate(map, shared, long, shorts, random) {
  const plan = (id, group, next = -1) => ({
    id,
    kind: equipment[map][id][1],
    group,
    next,
    step: 0,
    code: random(1024),
    done: false,
    until: 0,
  })
  return [
    plan(shared, 'common'),
    plan(long, 'long', long + 1),
    ...shorts.map((id) => plan(id, id === 7 ? 'visual' : 'short')),
  ]
}
export function jobCode(j) {
  const seed = j.code
  switch (j.kind) {
    case 0:
      return [1, 2, 3, 4, 5]
    case 1:
      return [seed % 8, Math.floor(seed / 8) % 8]
    case 2:
      return Array.from({ length: 5 }, (_, i) => Math.floor(seed / 4 ** i) % 4)
    case 3:
      return [seed % 4, (seed >> 2) % 4, (seed >> 4) % 4]
    case 4:
      return [0, 1, 2, 3].map((i) => ((seed % 3) + 1 + (seed % 2 ? 3 : 1) * i) % 4)
    case 5:
      return [0, 1, 2, 3, 4]
    case 6:
      return [seed % 5, (seed + 2) % 5, (seed + 4) % 5]
    case 7:
      return [2 + (seed % 4)]
    case 8:
      return [seed % 6]
    case 9:
      return [2 + (seed % 4), 3 + ((seed >> 3) % 4)]
  }
}
export const taskLabel = (map, j) => equipment[map][j.id][0]
export const missionTitle = (map, j, visual = true) =>
  (j.group === 'visual' && !visual ? '短程' : groupNames[j.group]) +
  (j.group === 'long' ? ' ' + (j.step + 1) + '/2' : '') +
  ' · ' +
  taskLabel(map, j)
export const station = (m, id) => m.rooms[id].console
export const inReach = (m, p, id) => Math.hypot(p.x - station(m, id).x, p.y - station(m, id).y) <= 90
