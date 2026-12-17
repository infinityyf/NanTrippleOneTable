import { name } from '../catalog/public.js'

// Only use the assigned handbook and the seat's visible state. Never send the full guide to the browser.
export function objectiveText(h) {
  if (!h?.rules.length || h.role === '观众') return ''
  const i = h.rules.findIndex((r) => r.kind === 'heading' && /获胜条件|胜利条件|取胜条件/.test(r.text))
  if (i < 0) return ''
  if (h.number === 34 && h.role === '叛徒') return '让超过半数的英雄死亡。'
  const offset = h.number === 43 && h.role === '叛徒' ? 2 : 1
  return h.rules[i + offset]?.text?.replace(/^……/, '') || ''
}

export function chapterGuide(h, me, players) {
  if (!me || !h.rules.length || h.role === '观众') return ''
  const n = h.number, count = players.length
  if (me.dead && h.role === '英雄') return '你的角色已倒下，可在手册中查看本章的死亡规则。'
  if (h.role === '叛徒') {
    switch (n) {
      case 1: return '把女孩和戒指或圣徽交给木乃伊，再控制它回到石棺。'
      case 13: return h.special + '。每处出口只能用一次。'
      case 14: return '前往五芒星密室献祭。已献祭 ' + (h.counters.祭品 || 0) + ' / 13 点。'
      case 15: return h.special + '。巨龙每回合可喷火和咬击各一次。'
      case 22: return '回合末从深渊起点向外坍塌。先地下室，再一层，最后楼上。'
      case 30: return '支配使英雄转化。新吸血鬼须亲自击杀英雄才能共同获胜。'
      case 34: return '留意项圈编号和倒计时，保守你的暗标秘密。'
      case 41: return '靠近英雄后偷袭。徒手攻击会留下可供追踪的线索。'
      case 43: return '通过同室交换暗标传播感染。失去 1 号标记后仍是叛徒，末位转化者落败。'
      case 47: return '蛇躯 ' + h.progress + ' / 16。让蛇头离开尚未放置蛇躯的房间。'
      default: return '点击章节名查看个人手册。若有怪物回合，按提示选择目标。'
    }
  }
  if ([8, 11, 22, 38].includes(n)) {
    const place = ['library', 'research_laboratory', 'chapel', 'crypt', 'pentagram_chamber']
      .find((id) => !h.used.includes(id))
    return '驱魔 ' + h.progress + ' / ' + count + '。' +
      (place ? '可去' + name(place) + '，或用未成功过的驱魔牌做 5+ 检定。' : '用未成功过的驱魔牌做 5+ 检定。') +
      (n === 22 && me.bag.includes('holy_symbol') ? '与坍塌房间有门相通时，可在翻板前献祭圣徽。' : '')
  }
  switch (n) {
    case 1: return ['去石棺、研究实验室或图书馆研究真名。', '持有书，研读放逐咒。', '把书带到木乃伊所在房间念咒。'][h.progress]
    case 4: return '找到被困者，解救并清除蜘蛛卵，再安排撤离。'
    case 5: return '找到左轮手枪，在研究实验室或熔炉房铸造银弹。'
    case 9: return '对抗琴声 ' + h.progress + ' / ' + count + '。把圣徽带到五芒星密室，做理智 5+ 检定。'
    case 12: return '取得水晶球，再攻击自己的镜像。'
    case 13: return '把圣徽带到沉睡者身边，再用理智或力量唤醒对方。'
    case 14: return '已投 ' + h.progress + ' / ' + count + ' 罐。' + (me.status.includes('颜料')
      ? '到与五芒星密室有门相通的邻室，留 1 步投掷。' : '去有颜料标记的房间拾取一罐。')
    case 15: {
      const dragon = h.units.find((u) => u.kind === '巨龙')
      return dragon ? '巨龙在' + name(dragon.at) + '。到同室后选「战斗」，喷火时每弃一件物品可减免 2 点伤害。' : ''
    }
    case 18: return h.furnaceLit ? '远离火势，前往入口大厅开门逃出。' : '去熔炉房，做知识 5+ 检定引燃熔炉。'
    case 24: return '前往管风琴室，之后清除仍附身的蝙蝠。'
    case 29: return '先找火把，再靠近怪物。'
    case 30: return '用长矛击败德古拉和新娘。普通攻击只能使他们眩晕。'
    case 34: return '寻找钥匙标记。集齐两把后可解开同室角色的项圈。'
    case 41: return '移动前可用头骨或通灵板追踪，猜到位置后在房内盲击。'
    case 43:
      if (h.serum) return '血清在 ' + h.serum + ' 号手中。给自己或同室角色接种，每次花 1 步。'
      return '研究 ' + h.progress + '，已交草药 ' + h.herbs + '。各需至少 1 份，合计 ' + count +
        ' 份。去温室或花园采药，带到研究实验室。'
    case 47: return '携带头骨靠近蛇头，用理智检定削弱它再攻击。'
    case 50: return '寻找线索标记，留 1 步搜寻。总点数达到 16 即可找到宝藏。'
    default: return '按手册寻找指定地点和物品。满足条件后，行动栏会显示可用任务或战斗。'
  }
}
