// Original, locally drawn miniature travel posters for the map picker.
const skies={
  city:['#38bdeb','#91eafa','#249bce'],farm:['#69ccec','#fff9b4','#8dbd36'],
  tech:['#2d2882','#a447ed','#282254'],snow:['#589de6','#c2efff','#f7ffff'],
  island:['#24a5e8','#a3fffa','#16bbc6'],dunes:['#ff775f','#ffe481','#e6993c'],
  lantern:['#392772','#ef7490','#6b405f'],park:['#f083bb','#ffdda9','#b885c6'],
  metro:['#4762bf','#86e0fc','#4b76aa']
}
const line=(x,y,u,v,w,c)=>`<path d="M${x} ${y}L${u} ${v}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`
const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
const times=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('')
const polar=(n,r,x,y,draw)=>times(n,i=>draw(x+r*Math.cos(i*6.283/n),y+r*Math.sin(i*6.283/n),i))
const cream='#fff6d1',red='#f84d51',violet='#333276',gold='#ffc638'
function motif(id){
  switch(id){
    case 'farm':return `<path fill="#ffce48" d="M0 76Q62 44 190 68V90H0Z"/>
      <path fill="#fffbde" d="M76 78L86 31H105L116 78Z"/><path fill="${red}" d="M76 33L96 13L116 33Z"/>`+
      times(4,k=>`<g transform="rotate(${k*90+31} 96 36)">${line(96,36,96,5,4,'#904b20')}${line(96,22,96,6,8,cream)}</g>`)+dot(96,36,6,red)+line(96,67,96,77,9,'#8e4e32')
    case 'tech':return polar(3,0,0,0,(_,__,i)=>`<ellipse cx="96" cy="44" rx="41" ry="16" fill="none" stroke="${['#4cfaff','#ff76df','#fff789'][i]}" stroke-width="3.5" transform="rotate(${i*60} 96 44)"/>`)+dot(96,44,11,'#7dfaff')+dot(93,40,4,'white')
    case 'snow':return `<path d="M17 73L71 7L123 73M95 73L137 22L183 73" fill="#4184bd"/>
      <path d="M47 37L71 7L95 38L80 32L74 40L61 31ZM119 44L137 22L153 40L139 36L135 43Z" fill="white"/>`+
      times(4,i=>`<path transform="translate(${54+i*25} ${i%2*9})" d="M-14 71L0 31L14 71Z" fill="#126788"/>`)
    case 'island':return `<ellipse cx="95" cy="77" rx="55" ry="7" fill="#ffe68c"/>
      <path d="M80 74L86 28H106L112 74" fill="white"/><path d="M82 60L83 48H109L110 60Z M77 33L96 11L115 33Z" fill="${red}"/>`+dot(96,30,7,gold)+line(79,38,113,38,4,violet)
    case 'dunes':return `<path d="M22 79L81 11L132 79M100 79L138 36L172 79Z" fill="#ffda6d"/><path d="M81 11L132 79H65ZM138 36L172 79H131Z" fill="#ce6239"/>`
    case 'lantern':return times(3,i=>`<g transform="translate(96 ${65-20*i}) scale(${1-.15*i})">
      <path d="M-30 13V-6H30V13" fill="#b62842"/>${times(5,k=>line(k*11-22,0,k*11-22,8,6,gold))}
      <path d="M-50 -10Q-24 -4 0 -23Q24 -4 50 -10Q40 4 0 -1Q-40 4 -50 -10" fill="#232858" stroke="#ffae3c" stroke-width="2"/></g>`)
    case 'park':return line(79,78,96,39,6,violet)+line(113,78,96,39,6,violet)+
      '<circle cx="96" cy="39" r="31" fill="none" stroke="#fff6c3" stroke-width="4"/>'+
      polar(10,31,96,39,(x,y,i)=>line(x,y,96,39,2,cream)+dot(x,y,6,[red,'#088dc3',gold][i%3]))+dot(96,39,8,red)
    default:return times(6,k=>{
      const h=[31,52,68,44,56,31][k]
      return line(36+k*24,74,36+k*24,82-h,21,k%2?'#2a66b7':'#f0724d')+
        times(Math.floor(h/12),j=>line(30+k*24,74-h+j*11,42+k*24,74-h+j*11,5,cream))
    })+(id==='metro'?line(12,66,156,66,21,cream)+line(12,64,156,64,10,violet)+times(11,k=>line(12+k*13,60,12+k*13,69,3,cream)):'')
  }
}
export function poster({id}){
  const el=document.createElementNS('http://www.w3.org/2000/svg','svg')
  el.setAttribute('viewBox','0 0 192 88')
  el.setAttribute('aria-hidden','true')
  const [a,b,c]=skies[id]
  el.innerHTML=`<defs><linearGradient id="sky-${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
    <path fill="url(#sky-${id})" d="M0 0H192V88H0Z"/>
    ${dot(153,24,15,cream)}${dot(27,30,9,'#ffffff85')}${line(13,35,44,35,10,'#ffffff85')}
    <path d="M0 58Q53 41 96 62Q132 46 192 56V88H0Z" fill="${c}"/>${motif(id)}
    <path d="M0 75Q71 86 113 80T192 68V88H0Z" fill="${c}"/>`
  return el
}
