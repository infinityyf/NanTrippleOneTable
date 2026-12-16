// Fifteen-line freestyle. All state belongs to this decision and uses public stones only.
// A nine-point line around an empty intersection has eight ternary digits:
// empty, friendly, blocked (opponent or edge). Every length-five window includes the centre.
const N = 225, MATE = 10000000, WIN = 1000000, OPEN = 200000, FOUR = 30000
const axes = [[1,0],[0,1],[1,1],[1,-1]]
const directions = new Uint32Array(6561)
const windows = [31,62,124,248,496]
const multiple = mask => mask & (mask - 1)

function finishes(own, block) {
  let points = 0
  for (const window of windows) {
    if (window & block) continue
    const gap = window & ~own
    if (!gap) return 512
    if (!multiple(gap)) points |= gap
  }
  return points
}

// Pack direction features with room for summing all four axes. Count distinct replies,
// so two overlapping windows with the same gap never masquerade as an open four.
function pattern(key) {
  if (directions[key]) return directions[key]
  let own = 16, block = 0
  for (let i = 0, n = key; i < 9; i++) {
    if (i === 4) continue
    if (n % 3 === 1) own |= 1 << i
    if (n % 3 === 2) block |= 1 << i
    n = Math.floor(n / 3)
  }
  const win = finishes(own, block)
  if (win === 512) return directions[key] = 1 << 27
  if (multiple(win)) return directions[key] = 1 << 24
  if (win) return directions[key] = 1 << 21
  let open = 0, half = 0, pairs = 0
  for (let bits = 511 & ~(own | block); bits; bits &= bits - 1) {
    const next = finishes(own | (bits & -bits), block)
    if (multiple(next)) open++
    if (next) half++
  }
  if (open) return directions[key] = (1 << 18) + 9 * open
  if (half) return directions[key] = (1 << 15) + half
  for (const window of windows) {
    if (!(window & block) && (own & window & ~16)) pairs++
  }
  return directions[key] = 1 + (pairs ? (1 << 12) + 5 * pairs : 0)
}
function score(v) {
  if (v >= 1 << 27) return WIN
  const fours = v >> 21 & 7, threes = v >> 18 & 7, broken = v >> 15 & 7
  const shape = (v & 4095) - 4 + (v >> 12 & 7) * 14 + broken * 125
  if (v >= 1 << 24 || fours > 1) return OPEN
  if (fours) return FOUR + (threes ? 15000 : 0) + shape
  if (threes >= 2) return 14000 + shape
  if (threes) return 1600 + broken * 490 + shape
  return shape
}

function position(input, seat) {
  const board = Uint8Array.from(input, n => !n ? 0 : n === seat ? 1 : 2)
  const weights = [new Int32Array(N), new Int32Array(N)]
  const keys = [new Uint16Array(N*4), new Uint16Array(N*4)]
  const values = [new Int32Array(N), new Int32Array(N)]
  const changes = [], centre = new Int8Array(N)
  const random = new Int32Array(4*N)
  let seed = 0x796f48a3
  for (let i=0;i<random.length;i++) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    random[i] = seed
  }
  for (let i=0;i<N;i++) changes.push([])
  for (let i=0;i<N;i++) {
    const x = i % 15, y = Math.floor(i/15)
    centre[i] = 14 - Math.abs(x-7) - Math.abs(y-7)
    for (let d=0;d<4;d++) {
      const [dx,dy] = axes[d], k = i*4+d
      let factor = 1
      for (let j=-4;j<=4;j++) {
        if (!j) continue
        const u=x+dx*j, v=y+dy*j, pos=v*15+u
        const outside = u<0 || u>=15 || v<0 || v>=15
        if (!outside) changes[pos].push(k, factor)
        for (let s=0;s<2;s++) {
          if (outside || board[pos]) keys[s][k] += factor * (!outside && board[pos] === s+1 ? 1 : 2)
        }
        factor *= 3
      }
      for (let s=0;s<2;s++) values[s][i] += pattern(keys[s][k])
    }
    for (let s=0;s<2;s++) weights[s][i] = score(values[s][i])
  }
  // Reversible incremental updates. A child changes at most 32 intersections per side.
  const state = { board, weights, centre, hash:0, lock:0, move }
  function move(i, side, delta) {
    board[i] = delta === 1 ? side+1 : 0
    state.hash ^= random[side*N+i]
    state.lock ^= random[(side+2)*N+i]
    const affected = changes[i]
    for (let s=0;s<2;s++) {
      const code=keys[s], sum=values[s], out=weights[s], increment=s===side?delta:2*delta
      for (let j=0;j<affected.length;j+=2) {
        const k=affected[j], p=k>>2
        if (board[p]) continue
        const old=code[k]
        code[k]+=affected[j+1]*increment
        sum[p]+=pattern(code[k])-directions[old]
        out[p]=score(sum[p])
      }
    }
  }
  return state
}

// The public entry point never accepts search limits from a player.
export function bestMove(input, seat, stats = null, budget = 320) {
  const start = performance.now()
  const stop = start + budget
  const count = input.reduce((n,v) => n + Number(!!v), 0)
  if (count === N) return -1
  if (!count) return 112
  if (count === 1 && input[112]) return 96
  const state = position(input, seat)
  const {board, weights, centre, move} = state
  let nodes = 0, depthDone = 0, proof = 0
  function finish(i) {
    if (stats) Object.assign(stats, {nodes, depth:depthDone, proof, ms:performance.now()-start})
    return i
  }
  const cutoff = Symbol('budget')
  const maxNodes = 48000
  function tick() {
    if (++nodes >= maxNodes || (!(nodes & 63) && performance.now() >= stop)) throw cutoff
  }

  // A continuous-four proof follows every forced block. A counter-five invalidates
  // the attack. An incomplete proof can only yield "unknown", never a forced win.
  let proofLimit = 0
  function vcf(side, left) {
    if (nodes >= proofLimit || left <= 0) return -1
    tick()
    const attack = weights[side], defend = weights[1-side]
    let forced = -1, threats = 0, best = -1, priority = 0
    for (let i=0;i<N;i++) {
      if (board[i]) continue
      if (attack[i] >= WIN) return i
      if (defend[i] >= WIN) { forced = i; threats++ }
      if (attack[i] >= FOUR && attack[i] > priority) { best = i; priority = attack[i] }
    }
    if (threats > 1 || best < 0 || (forced >= 0 && attack[forced] < FOUR)) return -1
    if (forced >= 0) best = forced
    for (let j=-1;j<N && nodes < proofLimit;j++) {
      const i = j === -1 ? best : j
      if (j === best || board[i] || attack[i] < FOUR || (forced >= 0 && i !== forced)) continue
      if (attack[i] >= OPEN) return i
      move(i, side, 1)
      let block = -1
      for (let k=0;k<N;k++) if (!board[k] && attack[k] >= WIN) { block=k; break }
      let won = false
      if (block >= 0 && defend[block] < WIN) {
        move(block, 1-side, 1)
        won = vcf(side, left-1) >= 0
        move(block, 1-side, -1)
      }
      move(i, side, -1)
      if (won) return i
    }
    return -1
  }

  // Sort a small prefix without allocating a tree of move objects.
  const moves = Array.from({length:40},()=>new Int16Array(32))
  const ranks = Array.from({length:40},()=>new Int32Array(32))
  const danger = new Uint8Array(N)
  const history = new Int32Array(N * 2)
  function generate(side, ply, limit, preferred, threshold) {
    const own = weights[side], foe = weights[1-side], list=moves[ply], order=ranks[ply]
    let length=0
    for (let i=0;i<N;i++) {
      if (board[i] || (ply === 0 && danger[i])) continue
      const a=own[i], d=foe[i]
      if (a < threshold && d < threshold) continue
      const value = 10*a + 9*d + centre[i] + Math.min(700,history[i+N*side]) +
        (preferred===i ? 30000000 : 0)
      if (length===limit && value<=order[limit-1]) continue
      let j=Math.min(length,limit-1)
      while (j && value>order[j-1]) {
        order[j]=order[j-1]
        list[j]=list[j-1]
        j--
      }
      order[j]=value
      list[j]=i
      if (length < limit) length++
    }
    return length
  }

  // One decision, bounded two-key transposition table. Odd/even plies are disjoint.
  const size=1<<15
  const locks=new Int32Array(size), hashes=new Int32Array(size), scores=new Int32Array(size)
  const flags=new Uint8Array(size), depths=new Int8Array(size), hints=new Uint8Array(size)
  let root = -1
  function search(side, depth, alpha, beta, ply) {
    tick()
    const original = alpha, own=weights[side], foe=weights[1-side]
    let forced=-1, threats=0, open=-1, maxA=0, maxB=0, sum=0
    for (let i=0;i<N;i++) {
      if (board[i]) continue
      const a=own[i], b=foe[i]
      if (a>=WIN) return MATE-ply
      if (b>=WIN) { forced=i; threats++ }
      if (a>=OPEN) open=i
      if (depth<=0) {
        if (a>maxA) maxA=a
        if (b>maxB) maxB=b
        sum += Math.min(1600,a)-Math.min(1600,b)
      }
    }
    if (threats>=2) return -MATE+ply+1
    if (forced<0 && open>=0) return MATE-ply-2
    if (count+ply===N) return 0
    if (ply>=36) return 0
    // Extend compulsory blocks even past the horizon. Explore checks, forks and
    // counterattacks for three additional plies before taking the static score.
    if (forced>=0) {
      move(forced,side,1)
      const value=-search(1-side,depth-1,-beta,-alpha,ply+1)
      move(forced,side,-1)
      return value
    }
    const idx=((state.hash & 16383)<<1)|side
    const hit=flags[idx] && locks[idx]===state.lock && hashes[idx]===state.hash
    if (hit && ply && depths[idx]>=depth && (flags[idx]===1 ||
        (flags[idx]===2 && scores[idx]>=beta) || (flags[idx]===3 && scores[idx]<=alpha))) return scores[idx]
    let best=-MATE, bestPos=-1
    if (depth<=0) {
      const pressure = v => v>=FOUR ? (v>=45000?17500:2700) : v
      const staticValue=(sum*.24 + pressure(maxA)*1.25 - pressure(maxB)*.96)|0
      if (depth<=-3 || (maxA<14000 && maxB<OPEN)) return staticValue
      if (maxB<OPEN) {
        if (staticValue>=beta) return staticValue
        alpha=Math.max(alpha,staticValue)
        best=staticValue
      }
    }
    const limit=ply===0?26:depth<=0?5:ply<3?15:ply<6?10:7
    const length=generate(side,ply,limit,hit?hints[idx]:-1,depth<=0?14000:1)
    if (!length) return best===-MATE ? 0 : best
    const list=moves[ply]
    for(let j=0;j<length;j++){
      const i=list[j]
      const reduction=depth>=3 && ply && j>=5 && own[i]<1600 && foe[i]<1600 ? 1 : 0
      move(i,side,1)
      let value
      if (!j) value=-search(1-side,depth-1,-beta,-alpha,ply+1)
      else {
        value=-search(1-side,depth-1-reduction,-alpha-1,-alpha,ply+1)
        if(value>alpha && (reduction || value<beta))
          value=-search(1-side,depth-1,-beta,-alpha,ply+1)
      }
      move(i,side,-1)
      if(value>best) { best=value; bestPos=i }
      if(value>alpha) alpha=value
      if(alpha>=beta) {
        if (depth>0) history[side*N+i]+=depth*depth
        break
      }
    }
    if(bestPos>=0) {
      if(!ply) root=bestPos
      hashes[idx]=state.hash
      locks[idx]=state.lock
      flags[idx]=best<=original?3:best>=beta?2:1
      hints[idx]=bestPos
      scores[idx]=best
      depths[idx]=depth
    }
    return best
  }

  const a=weights[0], b=weights[1]
  let block=-1, fork=-1
  for(let i=0;i<N;i++){
    if(board[i]) continue
    if(a[i]>=WIN) return finish(i)
    if(b[i]>=WIN && (block<0 || a[i]>a[block])) block=i
    if(a[i]>=OPEN) fork=i
  }
  if (block>=0) return finish(block)
  if (fork>=0) return finish(fork)
  const size0=generate(0,0,26,-1,0)
  let answer=moves[0][0]
  try {
    proofLimit=1800
    const win=vcf(0,12)
    if (win>=0) { proof=1; return finish(win) }
    proofLimit=nodes+1200
    if(vcf(1,10)>=0) {
      // Try all high-ranked defences, including creating a counter-threat.
      // Keep the best safe fallback even if the full search runs out of time.
      let safe=-1
      const end=nodes+3600
      for(let j=0;j<size0 && nodes<end;j++){
        const i=moves[0][j]
        move(i,0,1)
        proofLimit=nodes+300
        danger[i]=Number(vcf(1,10)>=0)
        move(i,0,-1)
        if(!danger[i] && safe<0) safe=answer=i
      }
      if(safe<0) danger.fill(0)
    }
    for(let depth=1;depth<=12;depth++) {
      const result=search(0,depth,-MATE,MATE,0)
      if(root>=0) answer=root
      depthDone=depth
      if(result>=MATE-40 || performance.now()>=stop) break
    }
  } catch (reason) {
    if (reason!==cutoff) throw reason
  }
  return finish(answer)
}
