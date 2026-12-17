import { HEIGHT, PIVOT, STAGE_MS, kind, fieldWidth } from './mine.js'

export const formats={
  coop:['合作闯关','1–6 人','全队合力达标，继续挑战下一关。'],
  ffa:['自由混战','2–6 人','各自抢矿，六轮累计采得最高者获胜。'],
  duo:['2v2','4 人','两人一队，比较两队六轮累计采得。'],
  trio:['3v3','6 人','三人一队，比较两队六轮累计采得。']
}
export const ROUNDS=6
export const contest=s=>s.mode==='ffa'||teams(s)
export const teams=s=>s.mode==='duo'||s.mode==='trio'
export const permits=(key,n)=>key==='coop'||(key==='ffa'&&n>=2&&n<=6)||(key==='duo'&&n===4)||(key==='trio'&&n===6)
export const digDuration=s=>contest(s)?45000:STAGE_MS
export const digTime=s=>digDuration(s)-s.left
export const teamName=i=>i%2?'蓝':'红'
export function teamTotals(crew){
  const scores=[0,0]
  for(let i=0;i<crew.length;i++)scores[i%2]+=crew[i].earned
  return scores
}
export function results(s){
  if(!teams(s))return s.crew.map(p=>p.earned)
  const scores=teamTotals(s.crew)
  return s.crew.map((_,i)=>scores[i%2])
}
export function slotX(n,i){
  const width=fieldWidth(n)
  return n>3?width*(i+.5)/n:width*(i+1)/(n+1)
}
// The host chooses the opener. Later rounds use distinct, increasing stage
// numbers so a queued input cannot apply to a later board with the same ID.
export const roundNames=['','开场争金','爆破矿道','潮汐矿湾','鼹鼠竞速','引线迷阵','深水决胜']
export function nextStage(s){
  let stage=s.stage+1
  if(contest(s) && s.round>=1 && s.round<ROUNDS){
    const target=[0,7,4,5,8,7][s.round]
    stage=Math.max(4,stage)
    stage+=(target-kind(stage)+7)%7
  }
  return stage
}
export const tidal=s=>contest(s)&&(s.round===3||s.round===6)
export const warning=ms=>ms%14000>=5000 && ms%14000<7000
// Three tides per round. Hidden minerals return as the surface recedes.
export function waterY(round,ms){
  const t=ms%14000
  const fraction=Math.max(0,Math.min(1,(t-7000)/2000,(13000-t)/2000))
  return HEIGHT-(round===6?202:172)*fraction
}
export function waterReach(round,elapsed,dy){
  return (waterY(round,elapsed)-PIVOT)/dy
}
