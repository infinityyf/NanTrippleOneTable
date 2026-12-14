import {randomInt} from 'node:crypto'
import {catalogue,patrons} from './catalogue.js'
export {scenes,portraits} from './catalogue.js'

function shuffle(xs){
  for(let i=xs.length-1;i>0;--i){
    const j=randomInt(i+1)
    ;[xs[i],xs[j]]=[xs[j],xs[i]]
  }
  return xs
}

export function packs(){
  return catalogue().map(shuffle)
}
export function commissions(n){
  return shuffle([...patrons]).slice(0,n+1).map(c=>({...c,need:[...c.need]}))
}
