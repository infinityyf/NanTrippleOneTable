// Six independent 0/1/2 dice. Count sums strictly below the number of revealed omens.
const ways = [1]
for (let i = 0; i < 6; i++)
  for (let j = ways.length + 1; j >= 0; j--)
    ways[j] = (ways[j] || 0) + (ways[j - 1] || 0) + (ways[j - 2] || 0)
export function chance(omens) {
  return ways.slice(0, omens).reduce((sum, count) => sum + count, 0) / 729
}
export function nextStep(d, active) {
  const h = d.scenario
  if (!active) return h?.guide || (d.pendingOmen
    ? '本回合结束时掷六骰，总点数低于 ' + d.omens + ' 就会揭晓剧本。'
    : '探索新房间，抽到预兆后在回合末检定，触发后才会揭晓剧本。')
  if (d.actions.some((a) => a.tile)) return '用 ‹ › 选朝向，点「放置」进入房间。新房间有标志就会自动抽牌。'
  if (d.prompt || d.proposal) return '先处理当前选择，完成后继续回合。'
  if (!h) {
    if (d.pendingOmen) return '点「结束回合」掷六骰，总点数低于 ' + d.omens + ' 就揭晓剧本。'
    if (!d.steps) return '移动结束。可先用物品，再点「结束回合」。'
    return d.actions.some((a) => a.group === '探索')
      ? '点地图上的「＋」探索。新房间有标志就抽牌并停止移动，抽到预兆才做作祟检定。'
      : '移动到有未探索门口的房间，或结束回合。'
  }
  const task = d.actions.find((a) => a.group === '任务')
  if (task) return '可做任务 · ' + task.label + '。' + h.guide
  if (d.phase === 'monster') return '当前控制怪物。' + h.guide
  return h.guide
}
