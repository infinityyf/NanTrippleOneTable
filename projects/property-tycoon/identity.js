import manifest from './game.json' with {type:'json'}

// Only the host binds a scoped ID to a seat. Neither name nor avatar is unique.
export function checkRoster(v){
  if(v?.gameId!==manifest.id||v.game?.id!==manifest.id||v.version!==manifest.version||
    v.game.version!==v.version||v.game.sdk!==manifest.sdk)return '当前游戏或版本不匹配，请返回大厅重新进入'
  const rows=v.players,playing=v.data?.players
  if(!Array.isArray(rows)||!Array.isArray(playing)||rows.length!==playing.length||
     new Set(rows.map(p=>p.id)).size!==rows.length||
     new Set(rows.map(p=>p.seat)).size!==rows.length||
     new Set(playing.map(p=>p.seat)).size!==playing.length||
     rows.some(p=>!Number.isInteger(p.seat)||p.seat<1||p.seat>12||typeof p.id!=='string'||!p.id||
       !playing.some(row=>row.seat===p.seat)))return '玩家名单与对局席位不一致，请重新进入'
  if(!v.me||v.me.seat!==null&&!rows.some(p=>p.seat===v.me.seat&&p.id===v.me.id))
    return '无法核对当前玩家身份，请返回大厅重新进入'
  return ''
}
export const avatarIndex=value=>Number.isInteger(value)&&value>=0&&value<=7?value:null
export const playerTitle=p=>'第 '+p.seat+' 席 · 局内 ID '+p.id+' · 头像编号 '+(avatarIndex(p.avatar)??'未知')

// Static line art in the board's palette. Numeric avatar references never become URLs.
export const styles=[
  ['#f6d985','#f4cba7','#353f40','M10 23Q6 7 22 6Q40 3 38 23L27 14Q20 20 10 23Z'],
  ['#b0d9e7','#e9ae7f','#473731','M8 27Q3 9 22 5Q40 3 40 24L34 22L28 14L23 19L16 16L12 25Z'],
  ['#b6d9aa','#cf8864','#303c3b','M10 24Q4 21 7 14Q6 8 13 9Q16 1 23 5Q31 0 34 8Q43 9 39 18L37 24L33 17L13 17Z'],
  ['#edb79e','#f6cfaa','#934f34','M8 23Q4 12 14 6L11 3Q30 0 36 9Q42 14 37 25L33 17L20 13L12 22Z'],
  ['#cbbde5','#f2c597','#463c46','M9 28Q4 5 24 5Q42 4 39 28L34 23L31 18H15L12 25Z'],
  ['#9acfc6','#f5c8a1','#ddd8c8','M9 26Q3 11 17 7Q26 2 37 12L41 11L37 26L34 18L27 16L21 18L14 15Z'],
  ['#e5bd84','#ad7150','#3d342f','M9 23Q3 10 16 9L15 5Q25 8 33 4Q42 12 38 23L32 16Q22 18 14 15Z'],
  ['#e4b9cb','#f7c79d','#3e3539','M8 27Q3 5 23 6Q45 4 40 27L34 22L30 13Q17 22 13 19L12 27Z']
]
export function portrait(p){
  const i=avatarIndex(p.avatar)
  const box=document.createElement('span')
  box.className='avatar'
  box.title=playerTitle(p)
  box.setAttribute('aria-label',box.title)
  if(i===null){
    box.textContent=Array.from(p.name??'')[0]??'?'
  }else{
    box.dataset.avatar=String(i)
    const [bg,skin,hair,cut]=styles[i]
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('viewBox','0 0 48 48')
    svg.setAttribute('aria-hidden','true')
    svg.innerHTML=`<rect width="48" height="48" fill="${bg}"/>
      <g stroke="#25372e" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 50Q7 36 24 36Q41 36 43 50" fill="var(--paint)"/>
        ${i===4||i===7?'<circle cx="29" cy="7" r="7" fill="'+hair+'"/>':''}
        <path d="M11 19Q8 19 8 24Q8 28 12 28Q12 39 24 39Q36 39 36 28Q40 28 40 24Q40 19 37 19C37 3 11 3 11 19Z" fill="${skin}"/>
        <path fill="${hair}" d="${cut}"/>
        <path d="M18 23v2m12-2v2m-9 6q3 3 6 0" fill="none"/>
        ${[1,5,6].includes(i)?'<g fill="none" stroke-width="1.6"><circle cx="17" cy="24" r="5"/><circle cx="31" cy="24" r="5"/><path d="M22 24h4"/></g>':''}
        ${i===3?'<path d="M6 18Q8 3 23 4Q38 3 39 17Z" fill="#478a81"/><path d="M5 17h33l4 4H22Z" fill="#b4e1d0"/>':''}
        ${i===5?'<path d="M17 31Q24 25 31 31Q24 35 17 31Z" fill="#e9e1cf"/>':''}
        ${i===7?'<path d="M31 16l5-5" stroke="#fad174" stroke-width="3"/>':''}
      </g>`
    box.append(svg)
  }
  const number=document.createElement('span')
  number.className='seatBadge'
  number.textContent=String(p.seat)
  box.append(number)
  return box
}
