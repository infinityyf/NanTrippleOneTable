// Small two-colour linocut-style pictograms, drawn as native interface shapes.
import {landmarks} from './landmarks.js'
const art={
  ...landmarks,
  patrol:'<path fill="#ef3952" d="M16 6h8v6h-8z"/><path fill="#26b5ff" d="M24 6h8v6h-8z"/><path fill="white" d="M3 34V22h5l6-10h18l6 10h7v12z"/><path fill="#60cbff" d="M13 22l3-7h14l4 7z"/><path d="M4 28h40" stroke="#1675e8" stroke-width="5"/><circle cx="12" cy="35" r="5" fill="#163874"/><circle cx="36" cy="35" r="5" fill="#163874"/>',
  tomato:'<path d="M24 12C9 4 1 19 5 31c5 16 31 16 38 0 5-14-7-27-19-19Z" fill="#fb3936"/><path d="M10 27q0-7 6-8" stroke="#ffe9c1" stroke-width="4"/><path d="m24 11-3-8 5 1 1 7 11-3-7 7 4 5-11-3-9 4 3-6-8-6Z" fill="#75cd32"/>',
  grenade:'<circle cx="34" cy="10" r="6" fill="#ffca40"/><path d="m14 18 1-11 11-2 5 11" fill="#9ab5c7"/><path d="M5 29q-1-12 13-15l9-1q11 0 14 14c3 20-33 24-36 2Z" fill="#477d65"/><path d="M11 28q1-6 6-7" stroke="#bbffae" stroke-width="4"/><path d="m26 19 3 6 7 1-5 5 2 6-7-3-6 4 1-7-5-4 7-2Z" fill="#ffdc46"/>',
  poop:'<path d="M9 42C0 42 1 29 9 28q-3-9 6-10c-1-5 7-5 5-14q12 3 11 13 11 1 9 11c8 2 8 14-1 14Z" fill="#b76a38"/><path d="M10 28q5-2 9-2m-4-8 9-1" stroke="#efad6c"/><ellipse cx="19" cy="29" rx="3" ry="4" fill="white"/><ellipse cx="32" cy="29" rx="3" ry="4" fill="white"/><path d="M22 36q4 3 7-1" stroke="#fff3d4"/>',
  camera:'<path d="M5 18V9a4 4 0 0 1 4-4h9M30 5h9a4 4 0 0 1 4 4v9M43 30v9a4 4 0 0 1-4 4h-9M18 43H9a4 4 0 0 1-4-4v-9" stroke-width="5"/><path d="M12 24l12-9 12 9-12 9z" fill="#6bfaff"/>',
  audio:'<path fill="currentColor" d="M5 17h8L24 7v34L13 31H5Z"/><path d="M31 16q8 8 0 16m6-23q15 15 0 30" stroke-width="4" class="waves"/><path d="M32 18l12 12m0-12L32 30" stroke-width="5" class="mute"/>',
  menu:'<path d="M6 10h36M6 24h36M6 38h36" stroke-width="6"/>',
  swap:'<path d="M9 30C-1 10 25 0 36 13l4 6M30 19h10V9" stroke="#ffeb6d" stroke-width="6"/><path d="M40 25C46 42 22 48 11 35l-4-6m10 0H7v10" stroke="#9affef" stroke-width="6"/>',
  crown:'<path d="M6 13l11 9 7-15 8 15 10-9-4 24H10Z" fill="#ffdc32"/><path d="M11 32h26"/><circle cx="24" cy="24" r="3" fill="#ff7b37"/>',
  paw:'<g fill="currentColor" stroke="none"><ellipse cx="9" cy="19" rx="5" ry="6.5"/><ellipse cx="19" cy="11" rx="5" ry="6.5"/><ellipse cx="31" cy="12" rx="5" ry="6.5"/><ellipse cx="40" cy="21" rx="5" ry="6.5"/><path d="M13 28Q24 10 36 29Q45 43 30 41Q24 39 17 41Q2 43 13 28Z"/></g>',
  ledger:'<rect x="9" y="6" width="31" height="38" rx="4" fill="#ffde91"/><path fill="#fffef3" d="M14 12h21v27H14z"/><path d="M19 19h11m-11 6h11m-11 6h6M5 14h7m-7 9h7m-7 9h7"/>',
  fund:'<rect x="5" y="11" width="38" height="30" rx="2" fill="#84c8ab"/><path fill="#fffdf0" d="M10 12v-6h28v6z"/><path d="M6 20h36"/><circle cx="24" cy="26" r="10" fill="#ffe28d"/><path d="M19 21l5 5 5-5m-5 5v6m-4-5h8m-8 3h8"/>',
  water:'<path fill="#80c5dd" d="M24 3C20 12 9 20 9 29a15 15 0 0030 0C39 20 28 12 24 3Z"/><path d="M15 28q0 8 8 9" stroke="#fff"/>',
  power:'<circle cx="24" cy="24" r="19" fill="#fff3c2"/><path fill="#f5ad35" d="M29 3 11 27h12l-4 18 18-26H25Z"/>',
  parking:'<rect x="6" y="4" width="36" height="40" rx="5" fill="#5589b3"/><path d="M18 35V13h7a7 7 0 010 14h-7" fill="none" stroke="#fffdf2" stroke-width="5"/>',
  jail:'<rect x="5" y="7" width="38" height="34" fill="#f0ad71"/><path fill="#fff5d7" d="M10 12h28v24H10z"/><path d="M17 12v24m7-24v24m7-24v24"/>',
  arrest:'<rect x="19" y="6" width="24" height="36" fill="#ffebce"/><path d="M27 6v36m8-36v36"/><path fill="#de6952" d="M3 20h14v-8l13 12-13 12v-8H3z"/>',
  rail:'<path fill="#fffdf0" d="M8 6q16-6 32 0v29H8z"/><path fill="#659996" d="M12 10h24v12H12z"/><path d="M24 10v12M15 35l-6 9m24-9 6 9M12 41h24M9 25h30"/><circle cx="15" cy="30" r="2"/><circle cx="33" cy="30" r="2"/>',
  news:'<rect x="4" y="10" width="40" height="28" rx="2" fill="#ffefb3"/><path d="m5 11 19 17 19-17M5 37l14-14m10 0 14 14"/><circle cx="24" cy="26" r="4" fill="#d9543d"/>',
  tax:'<path fill="#fffdfa" d="M10 3h28v42l-5-4-4 4-5-4-5 4-4-4-5 4Z"/><path d="M16 11h16m-16 5h10M18 34l12-12"/><circle cx="19" cy="24" r="2.5"/><circle cx="29" cy="32" r="2.5"/>',
  start:'<path fill="#fff6d2" d="M5 18h38L24 6zM6 37h36v5H6zM9 18h5v19H9zm12 0h6v19h-6zm13 0h5v19h-5z"/><path d="M23 6V1h11v5z" fill="#d44939"/>',
  lot:'<path d="M8 21v20h32V21L24 6Z" fill="#fff6d2"/><path d="M3 21 24 3l21 18-4 4L24 11 7 25Z" fill="#cb543a"/><path d="M15 26h7v7h-7zm13-2h6v17h-6Z" fill="#58a681"/>',
  deeds:'<rect x="5" y="7" width="29" height="36" fill="#ffc658" transform="rotate(-7 20 23)"/><path fill="#fff9e4" d="M12 4h29v38H12z"/><path fill="#63b699" d="M12 4h29v10H12z"/><path d="M18 20h17m-17 5h17m-17 5h8m-8 5h11"/><circle cx="35" cy="34" r="4" fill="#da593c"/>',
  trade:'<path d="M4 15h37l-9-9m12 27H7l9 9M4 15l9 9m31 9-9-9"/>',
  key:'<circle cx="15" cy="16" r="10"/><path d="M22 23l19 19m-4-4 6-6m-12 0 5-5"/><circle cx="13" cy="14" r="2"/>',
  bell:'<path fill="#f4c352" d="M8 35h32l-5-8v-8a11 11 0 00-22 0v8z"/><path d="M20 39q4 8 8 0M24 3v4M7 9l-4-4m38 4 4-4"/>'
}
export const symbolFor=b=>Object.hasOwn(landmarks,b.name)?b.name:(b.icon??b.kind)
export function icon(kind){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  for(const [name,value] of Object.entries({viewBox:'0 0 48 48',fill:'none',stroke:'currentColor','stroke-width':'2.6','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(name,value)
  svg.innerHTML=art[kind]??art.lot
  return svg
}
