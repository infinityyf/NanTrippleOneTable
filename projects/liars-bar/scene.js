// 3D Tavern Scene Graph v2: Meshy 7.5 12-Bone Skinned Patrons, Hero Revolver, Translucent Whisky Glasses & Card Fan.
import { mat4Mul, mat4Perspective, mat4LookAt, mat4Transform, projectPoint } from './gl.js'
import { solveCharacterPose } from './anim.js'

export const CHAR_NAMES = ['孤狐', '黑牛', '猎犬', '酒猪']
export const CHAR_KEYS = ['fox', 'bull', 'hound', 'boar']
export const CARD_CELLS = {
  Q: [0, 0], K: [1, 0], A: [2, 0], J: [3, 0],
  D: [0, 1], M: [1, 1], C: [2, 1], B: [3, 1],
}

// 4 seats around octagonal table (radius = 1.18m)
const SLOT_COORDS = [
  { x: 0, z: 1.18, facing: Math.PI },
  { x: -1.18, z: 0, facing: Math.PI / 2 },
  { x: 0, z: -1.18, facing: 0 },
  { x: 1.18, z: 0, facing: -Math.PI / 2 },
]

function lerp(a, b, t) { return a + (b - a) * t }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v }
function easeOutCubic(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3) }

export function createSceneState() {
  return {
    smoothLook: new Map(),
    throwAnim: null,
    lastPlaySeq: 0,
    lastRevealSeq: 0,
    revealStartT: 0,
    lastRouletteSeq: 0,
    roulettePhase: '',
    rouletteActor: null,
    rouletteAimStartT: 0,
    rouletteResultStartT: 0,
    muzzleFlashT: -10,
    muzzlePos: [0, 1.35, 0],
    bloodBurstT: -10,
    bloodOrigin: [0, 1.32, 0],
    bloodDir: [0, 0.18, 1],
    bloodBorn: new Map(),
    camShake: 0,
    autoYaw: 0,
    handRects: [],
    seatAnchors: new Map(),
    lastVP: null,
  }
}

export function mapSeatSlots(players, mySeat) {
  const map = new Map()
  const n = players.length
  const myIdx = mySeat ? Math.max(0, players.findIndex((p) => p.seat === mySeat)) : 0
  const layout = n === 2 ? [0, 2] : n === 3 ? [0, 1, 3] : [0, 1, 2, 3]
  for (let i = 0; i < n; i++) {
    const p = players[(myIdx + i) % n]
    map.set(p.seat, layout[i])
  }
  return map
}

export function buildFrame({
  scene,
  rigs,
  view,
  mySeat,
  time,
  dt,
  aspect,
  viewH,
  camYaw,
  camPitch,
  camTilt,
  selfEmote,
  userIdle,
  selectedCards,
  hoverCard,
  grainLevel,
  isSpectator,
}) {
  const drawList = []
  const players = view?.players ?? []
  const slotMap = mapSeatSlots(players, mySeat)

  if (view?.lastPlay && view.lastPlay.seq !== scene.lastPlaySeq) {
    scene.lastPlaySeq = view.lastPlay.seq
    const fromSlot = slotMap.get(view.lastPlay.seat) ?? 2
    scene.throwAnim = { fromSlot, count: view.lastPlay.count, startT: time }
  }
  if (view?.reveal && view.reveal.seq !== scene.lastRevealSeq) {
    scene.lastRevealSeq = view.reveal.seq
    scene.revealStartT = time
  }
  if (view?.phase === 'setup') scene.bloodBorn.clear()
  if (view?.roulette && (view.roulette.seq !== scene.lastRouletteSeq || view.phase !== scene.roulettePhase)) {
    const prevPhase = scene.roulettePhase
    const prevActor = scene.rouletteActor
    scene.lastRouletteSeq = view.roulette.seq
    scene.roulettePhase = view.phase
    scene.rouletteActor = view.roulette.actorSeat
    if (view.phase === 'roulette_aim' && (prevPhase !== 'roulette_aim' || prevActor !== view.roulette.actorSeat)) {
      scene.rouletteAimStartT = time
    } else if (view.phase === 'roulette_result' && prevPhase !== 'roulette_result') {
      scene.rouletteResultStartT = time
      if (view.roulette.outcome === 'bang') {
        scene.muzzleFlashT = time
        scene.camShake = 1.0
        const slot = slotMap.get(view.roulette.actorSeat) ?? 2
        const sc = SLOT_COORDS[slot]
        scene.muzzlePos = [sc.x * 0.90, 1.32, sc.z * 0.90]
        scene.bloodBurstT = time
        scene.bloodBorn.set(view.roulette.actorSeat, time)
        const bOrg = [
          [0.04, 1.28, 0.96],
          [-0.96, 1.32, 0.02],
          [0.04, 1.32, -0.96],
          [0.96, 1.32, -0.02],
        ]
        const bVec = [
          [-0.68, 0.14, -0.72],
          [0.76, 0.18, -0.62],
          [0.48, 0.18, 0.86],
          [-0.76, 0.18, 0.62],
        ]
        scene.bloodOrigin = bOrg[slot] || bOrg[2]
        scene.bloodDir = bVec[slot] || bVec[2]
      }
    }
  } else if (!view?.roulette) {
    scene.roulettePhase = ''
    scene.rouletteActor = null
  }
  scene.camShake = Math.max(0, scene.camShake - dt * 2.4)

  // Overhead swaying dark-green industrial lamp (sits cleanly at upper center matching concept art!)
  const inRoulette = view?.phase === 'roulette_aim' || view?.phase === 'roulette_result'
  const isDevil = view?.reveal?.outcome === 'devil' && (view.phase === 'reveal' || inRoulette)
  const swayAmp = inRoulette ? 0.08 : 0.042
  const swayX = Math.sin(time * 1.12) * swayAmp
  const swayZ = Math.cos(time * 0.86) * swayAmp * 0.65
  const lampPivotY = 2.86
  const lampModel = mat4Transform(0, lampPivotY, 0, 0, swayZ, swayX)
  const bulbX = Math.sin(swayX) * 0.97
  const bulbZ = -Math.sin(swayZ) * 0.97
  const bulbY = lampPivotY - Math.cos(swayX) * Math.cos(swayZ) * 0.97
  const spotPos = [bulbX, bulbY, bulbZ]
  const spotDir = [-Math.sin(swayX) * 0.72, -1.0, Math.sin(swayZ) * 0.72]
  const sdLen = Math.hypot(spotDir[0], spotDir[1], spotDir[2])
  spotDir[0] /= sdLen; spotDir[1] /= sdLen; spotDir[2] /= sdLen

  const devilPulse = isDevil ? 0.55 + 0.45 * Math.sin(time * 9.0) : 0
  const lowTimePulse = view?.phase === 'turn' && view.turnLeftMs > 0 && view.turnLeftMs < 5500
    ? 0.09 * Math.sin(time * 14.0) : 0
  const spotCol = [
    1.0,
    lerp(0.80, 0.16, devilPulse),
    lerp(0.50, 0.10, devilPulse),
  ]
  const spotPower = (3.65 + lowTimePulse + Math.sin(time * 17.3) * 0.03) * (isDevil ? 1.2 : 1.0)

  // First-person seated camera (adaptive portrait AND mobile-landscape framing!)
  const pMob = isSpectator ? 0 : clamp((0.85 - aspect) / 0.40, 0, 1)
  const isMobLand = !isSpectator && pMob < 0.05 && (viewH || 720) <= 520 && aspect > 1.15
  let eye = [0, 1.46, 1.32]
  let target = [0, 1.12, -0.35]
  let up = [0, 1, 0]
  let effYaw = camYaw
  let effPitch = camPitch
  if (isSpectator) {
    const ang = camYaw * 0.85 + 0.46
    eye = [Math.sin(ang) * 2.18, 1.84 + camPitch * 0.42, Math.cos(ang) * 2.18]
    target = [0, 0.98, 0]
  } else {
    let zoom = 0
    let knockBump = 0
    let glance = 0
    if (pMob > 0.05 && userIdle && view?.phase === 'turn' && view.turnSeat !== mySeat) {
      const tSlot = slotMap.get(view.turnSeat)
      if (tSlot === 1) glance = -0.40
      else if (tSlot === 3) glance = 0.40
    }
    scene.autoYaw = lerp(scene.autoYaw, glance, Math.min(1, dt * 3.5))
    effYaw += scene.autoYaw
    // First-person physical camera feedback when the player triggers an emote!
    if (selfEmote?.kind) {
      const eAge = time - selfEmote.startT
      if (eAge >= 0 && eAge < 1.9) {
        const env = Math.sin(clamp(eAge / 1.9, 0, 1) * Math.PI)
        if (selfEmote.kind === 'lean') { zoom += 0.16 * env; effPitch -= 0.08 * env }
        else if (selfEmote.kind === 'nod') effPitch += Math.sin(eAge * 12.5) * 0.12 * env
        else if (selfEmote.kind === 'shake') effYaw += Math.sin(eAge * 16.5) * 0.18 * env
        else if (selfEmote.kind === 'knock') {
          const b1 = Math.exp(-Math.pow((eAge - 0.06) / 0.045, 2))
          const b2 = Math.exp(-Math.pow((eAge - 0.34) / 0.045, 2))
          knockBump = -(b1 + b2) * 0.022
        }
      }
    }
    if (view?.phase === 'reveal') {
      zoom = 0.24 * easeOutCubic((time - scene.revealStartT) / 0.55)
      effYaw *= 0.45
      effPitch = lerp(effPitch, -0.30, 0.55)
    } else if (inRoulette && view.roulette) {
      const aSlot = slotMap.get(view.roulette.actorSeat)
      if (aSlot === 1) effYaw = lerp(effYaw, -0.82, 0.65)
      else if (aSlot === 3) effYaw = lerp(effYaw, 0.82, 0.65)
      else if (aSlot === 2) effYaw = lerp(effYaw, 0, 0.65)
      zoom = aSlot === 0 ? -0.04 : 0.14
    }
    const shakeX = scene.camShake > 0 ? Math.sin(time * 74) * 0.055 * scene.camShake : 0
    const shakeY = scene.camShake > 0 ? Math.cos(time * 61) * 0.045 * scene.camShake : 0
    eye = [Math.sin(camTilt) * 0.13 + shakeX, 1.46 + 0.05 * pMob + shakeY + knockBump - zoom * 0.10, 1.34 + 0.28 * pMob - zoom]
    const lookR = 1.6
    const pOff = -0.14 - 0.04 * pMob
    target = [
      eye[0] + Math.sin(effYaw) * Math.cos(effPitch) * lookR,
      eye[1] + Math.sin(effPitch + pOff) * lookR,
      eye[2] - Math.cos(effYaw) * Math.cos(effPitch) * lookR,
    ]
    up = [Math.sin(camTilt * 0.85), Math.cos(camTilt * 0.85), 0]
  }
  const proj = mat4Perspective(isSpectator ? 0.88 : isMobLand ? 0.99 : lerp(0.94, 1.28, pMob), aspect, 0.05, 18.0)
  const vp = mat4Mul(proj, mat4LookAt(eye, target, up))
  scene.lastVP = vp

  // --- Rebuilt Blender v2 Tavern Environment & Hero Furniture ---
  drawList.push({ mesh: 'tavern_room', model: mat4Transform(0, 0, 0), castShadow: false })
  drawList.push({ mesh: 'table', model: mat4Transform(0, 0, 0), castShadow: true })
  drawList.push({ mesh: 'lamp', model: lampModel, castShadow: false, noShadow: true })

  for (let s = 0; s < 4; s++) {
    const sc = SLOT_COORDS[s]
    drawList.push({ mesh: 'chair', model: mat4Transform(sc.x * 1.10, 0, sc.z * 1.10, sc.facing), castShadow: true })
  }

  // Translucent Whisky Glasses (amber liquid + ice in Pass 2, faceted crystal outer in Pass 3!) + Brass Ashtray
  const glasses = [
    [-0.56, 0.775, 0.24, 0.4],
    [0.48, 0.775, -0.36, 1.2],
    [0.34, 0.775, 0.48, -0.5],
  ]
  for (const [gx, gy, gz, grot] of glasses) {
    const gm = mat4Transform(gx, gy, gz, grot)
    drawList.push({ mesh: 'glass_liquid', model: gm, castShadow: true })
    drawList.push({ mesh: 'glass_outer', model: gm, glass: true })
  }
  drawList.push({ mesh: 'ashtray', model: mat4Transform(0.38, 0.775, 0.35, 0.8), castShadow: true })

  // --- Meshy 7.5 12-Bone GPU-Skinned Animal Patrons ---
  scene.seatAnchors.clear()
  let gunOnTable = true
  const revolverActorSeat = inRoulette ? view?.roulette?.actorSeat : null

  for (const p of players) {
    const slot = slotMap.get(p.seat)
    if (slot === undefined) continue
    if (!isSpectator && slot === 0) continue

    const sc = SLOT_COORDS[slot]
    // World-space diegetic HUD plate anchor right beside each patron's shoulder/head (never covering face!)
    const aPos = slot === 1
      ? [-0.66, 1.24, 0.04]
      : slot === 2
        ? [0.38, 1.38, -1.08]
        : slot === 3
          ? [0.66, 1.24, 0.04]
          : [0.40, 1.36, 1.02]
    const ap = projectPoint(vp, aPos)
    if (ap && ap[2] < 1.05) {
      scene.seatAnchors.set(p.seat, {
        slot,
        x: clamp((ap[0] + 1) * 0.5, 0.08, 0.92),
        y: clamp((1 - ap[1]) * 0.5, 0.19, 0.72),
      })
    }
    const meshKey = `char_${CHAR_KEYS[p.character % 4]}`
    const joints = rigs?.[meshKey]

    let sm = scene.smoothLook.get(p.seat)
    if (!sm) {
      sm = { yaw: p.yaw, pitch: p.pitch, tilt: p.tilt }
      scene.smoothLook.set(p.seat, sm)
    }
    const follow = Math.min(1, dt * 8.5)
    sm.yaw = lerp(sm.yaw, p.yaw, follow)
    sm.pitch = lerp(sm.pitch, p.pitch, follow)
    sm.tilt = lerp(sm.tilt, p.tilt, follow)

    const isGunner = revolverActorSeat === p.seat
    const isChaosChooser = view?.phase === 'roulette_aim' && view.roulette?.needsTarget && view.roulette.chooserSeat === p.seat
    const throwAge = scene.throwAnim && scene.throwAnim.fromSlot === slot ? (time - scene.throwAnim.startT) / 0.60 : -1
    const throwProg = throwAge >= 0 && throwAge < 1 ? throwAge : 0

    // Continuous revolver animation across roulette_aim -> roulette_result (no snap reset!)
    let aimProg = 0
    let aimTremor = 0
    let recoil = 0
    if (isGunner && view?.roulette && !view.roulette.needsTarget) {
      if (view.phase === 'roulette_aim') {
        aimProg = easeOutCubic((time - scene.rouletteAimStartT) / 0.72)
        aimTremor = aimProg > 0.75 ? 1.0 : 0.0
      } else if (view.phase === 'roulette_result') {
        const rAge = time - scene.rouletteResultStartT
        if (view.roulette.outcome === 'click') {
          // Brief dry-click flinch, then smoothly lower the revolver back down!
          recoil = rAge >= 0 && rAge < 0.22 ? Math.sin((rAge / 0.22) * Math.PI) * 0.35 : 0
          aimProg = rAge < 0.45 ? 1.0 : Math.max(0, 1.0 - easeOutCubic((rAge - 0.45) / 1.15))
        } else if (view.roulette.outcome === 'bang') {
          recoil = rAge >= 0 && rAge < 0.35 ? Math.pow(1 - rAge / 0.35, 1.6) : 0
          aimProg = rAge < 0.25 ? 1.0 : Math.max(0, 1.0 - easeOutCubic((rAge - 0.25) / 0.65))
        }
      }
    }
    const pointProg = isChaosChooser ? easeOutCubic((time - scene.rouletteAimStartT) / 0.65) : 0

    const pose = joints
      ? solveCharacterPose({
          joints,
          time,
          seat: p.seat,
          alive: p.alive,
          yaw: sm.yaw,
          pitch: sm.pitch,
          tilt: sm.tilt,
          emote: p.emote,
          emoteAge: p.emote ? (view.elapsed - p.emoteAt) / 1000 : -1,
          throwProg,
          aimProg,
          aimTremor,
          pointProg,
          recoil,
          revealFocus: view?.phase === 'reveal',
        })
      : null

    // Seat character pelvis at Y = 0.68 so eyes sit right around Y ≈ 1.38–1.44 looking straight across table!
    const charModel = mat4Transform(sc.x * 0.98, p.alive ? 0.68 : 0.62, sc.z * 0.98, sc.facing)
    drawList.push({
      mesh: meshKey,
      model: charModel,
      bones: pose?.bones ?? null,
      castShadow: true,
      tint: p.alive ? [1, 1, 1] : [0.32, 0.30, 0.33],
      tintMix: p.alive ? 0 : 0.48,
    })

    // Attach Opponent's Mini 3D Card Fan directly to skinned Left Hand!
    if (p.alive && p.handCount > 0 && pose) {
      const handWorld = mat4Mul(charModel, pose.lHandMat)
      for (let ci = 0; ci < p.handCount; ci++) {
        const sp = (ci - (p.handCount - 1) / 2) * 0.14
        const cm = mat4Mul(handWorld, mat4Transform(0.02 + sp * 0.18, 0.11, 0.05, sp, 1.32, 0, 0.92))
        drawList.push({ mesh: 'card', model: cm, cardCell: CARD_CELLS.B, castShadow: false })
      }
    }

    // Attach Meshy Hero Revolver in character-local space locked to RHand palm position:
    //   revolver_hero.glb local axes: +Z = muzzle (+0.135m), -Z = walnut grip (-0.085m), +Y = hammer/top.
    //   yaw = +PI/2 aims muzzle (+Z) directly along character +X straight INTO the right temple!
    if ((isGunner || isChaosChooser) && pose && (aimProg > 0.02 || pointProg > 0.02)) {
      gunOnTable = false
      const m = pose.rHandMat
      const px = m[12] - m[0] * 0.052, py = m[13] - m[1] * 0.052, pz = m[14] - m[2] * 0.052
      let revCharLocal
      if (isChaosChooser && pointProg > 0.02) {
        // Aim straight forward (+Z) across table at victim!
        revCharLocal = mat4Transform(px, py + 0.01, pz + 0.095, 0, -recoil * 0.25, 0, 1.16)
      } else {
        // Temple aim: smoothly rotate from gripping on table -> yaw=+PI/2 muzzle pressed straight into right temple!
        const revYaw = lerp(0.35, Math.PI / 2, aimProg)
        const revPitch = lerp(0.18, -0.04 - recoil * 0.28, aimProg)
        const revRoll = lerp(0.28, 0.05 + recoil * 0.35, aimProg)
        // Offset along barrel so walnut grip sits dead-center inside right palm!
        const gx = px + Math.sin(revYaw) * 0.098
        const gz = pz + Math.cos(revYaw) * 0.098
        revCharLocal = mat4Transform(gx, py - 0.012, gz, revYaw, revPitch, revRoll, 1.16)
      }
      drawList.push({ mesh: 'revolver_hero', model: mat4Mul(charModel, revCharLocal), castShadow: true })
    }
  }

  // First-person player's own Meshy Hero Revolver held in view when I am aiming!
  if (!isSpectator && revolverActorSeat === mySeat && view?.roulette && !view.roulette.needsTarget) {
    let selfAim = 0
    let selfKick = 0
    if (view.phase === 'roulette_aim') {
      selfAim = easeOutCubic((time - scene.rouletteAimStartT) / 0.72)
    } else if (view.phase === 'roulette_result') {
      const rAge = time - scene.rouletteResultStartT
      if (view.roulette.outcome === 'click') {
        selfKick = rAge < 0.20 ? Math.sin((rAge / 0.20) * Math.PI) * 0.18 : 0
        selfAim = rAge < 0.45 ? 1.0 : Math.max(0, 1.0 - easeOutCubic((rAge - 0.45) / 1.10))
      } else {
        selfKick = rAge < 0.30 ? Math.pow(1 - rAge / 0.30, 1.5) * 0.45 : 0
        selfAim = Math.max(0, 1.0 - easeOutCubic(rAge / 0.8))
      }
    }
    if (selfAim > 0.02) {
      gunOnTable = false
      const jitter = view.phase === 'roulette_aim' && selfAim > 0.75 ? Math.sin(time * 32) * 0.004 : 0
      // Muzzle (+Z) angles dramatically inward toward viewer's right temple (-X, +Z)!
      const revPos = mat4Transform(
        lerp(0.32, 0.21, selfAim) + jitter,
        lerp(1.06, 1.32, selfAim) + jitter + selfKick * 0.04,
        lerp(0.88, 1.02, selfAim),
        lerp(-0.45, -1.85, selfAim),
        lerp(-0.10, 0.10 - selfKick * 0.35, selfAim),
        lerp(0.10, -0.18, selfAim),
        1.10,
      )
      drawList.push({ mesh: 'revolver_hero', model: revPos, castShadow: false, noShadow: true })
    }
  }

  // Resting Meshy Hero Revolver lying on the dark green felt when idle
  if (gunOnTable) {
    drawList.push({
      mesh: 'revolver_hero',
      model: mat4Transform(0.28, 0.794, -0.18, 0.68, 0, Math.PI / 2, 1.05),
      castShadow: true,
    })
  }

  // --- Center Table Card Pile (base y=0.7815 clears the 4.5mm inverted card arch above 0.7740 felt!) ---
  const pileVis = Math.min(view?.pileCount ?? 0, 12)
  for (let i = 0; i < pileVis; i++) {
    const ang = (i * 2.39996) % (Math.PI * 2)
    const rad = Math.min(0.11, i * 0.011)
    drawList.push({
      mesh: 'card',
      model: mat4Transform(Math.cos(ang) * rad, 0.7815 + i * 0.0034, Math.sin(ang) * rad, ang * 0.8, Math.PI, 0, 1.05),
      cardCell: CARD_CELLS.B,
      castShadow: i === pileVis - 1,
    })
  }

  // --- Flying Thrown Cards ---
  if (scene.throwAnim) {
    const t = (time - scene.throwAnim.startT) / 0.45
    if (t < 1.0) {
      const sc = SLOT_COORDS[scene.throwAnim.fromSlot]
      const e = easeOutCubic(t)
      for (let i = 0; i < scene.throwAnim.count; i++) {
        const off = (i - (scene.throwAnim.count - 1) / 2) * 0.09
        const x = lerp(sc.x * 0.62, off, e)
        const z = lerp(sc.z * 0.62, 0, e)
        const y = lerp(0.98, 0.795, e) + Math.sin(t * Math.PI) * 0.15
        drawList.push({
          mesh: 'card',
          model: mat4Transform(x, y, z, sc.facing + t * 2.4 + i * 0.3, Math.PI, 0, 1.08),
          cardCell: CARD_CELLS.B,
          castShadow: true,
        })
      }
    } else {
      scene.throwAnim = null
    }
  }

  // --- Reveal Flipping Cards under Spotlight ---
  if (view?.phase === 'reveal' && view.reveal) {
    const rCards = view.reveal.cards
    const flipAge = time - scene.revealStartT
    for (let i = 0; i < rCards.length; i++) {
      const e = easeOutCubic(clamp((flipAge - i * 0.26) / 0.52, 0, 1))
      const cx = (i - (rCards.length - 1) / 2) * 0.17
      const cy = 0.90 + Math.sin(e * Math.PI) * 0.14 + 0.08 * e
      const cz = 0.06
      const cardCode = rCards[i]
      const isBad = cardCode !== view.tableCard && cardCode !== 'J' && cardCode !== 'D' && cardCode !== 'M' && cardCode !== 'C'
      drawList.push({
        mesh: 'card',
        model: mat4Transform(cx, cy, cz, 0, lerp(Math.PI, 1.05, e), 0, 1.48),
        cardCell: CARD_CELLS[cardCode] ?? CARD_CELLS.B,
        castShadow: true,
        emissive: cardCode === 'D' ? 0.42 : isBad && e > 0.7 ? 0.22 : 0.12,
        tint: isBad && e > 0.7 ? [1.0, 0.64, 0.56] : [1, 1, 1],
        tintMix: isBad && e > 0.7 ? 0.24 : 0,
      })
    }
  }

  // --- Round Start Floating Table Card ---
  if (view?.phase === 'deal' && view.tableCard) {
    drawList.push({
      mesh: 'card',
      model: mat4Transform(0, 1.12 + Math.sin(time * 3.5) * 0.024, 0, Math.sin(time * 1.4) * 0.26, 1.18, 0, 1.92),
      cardCell: CARD_CELLS[view.tableCard],
      castShadow: true,
      emissive: 0.18,
    })
  }

  // --- First-Person 3D Interactive Gothic Hand Fan (Exact 4-corner NDC hitboxes!) ---
  scene.handRects = []
  const myHand = !isSpectator ? view?.myHand ?? [] : []
  if (myHand.length > 0 && view?.phase !== 'setup' && view?.phase !== 'finished') {
    const n = myHand.length
    const isMyTurn = view?.phase === 'turn' && view.turnSeat === mySeat
    const canPick = !(isMyTurn && view.mustCall)
    const corners = [[-0.047, 0, -0.068], [0.047, 0, -0.068], [0.047, 0, 0.068], [-0.047, 0, 0.068]]
    // Orthonormal camera basis for portrait 3D hand fan (fits all 5 cards inside 390px with zero cropping!)
    let fx = target[0] - eye[0], fy = target[1] - eye[1], fz = target[2] - eye[2]
    const fl = Math.hypot(fx, fy, fz) || 1
    fx /= fl; fy /= fl; fz /= fl
    let rx = fy * up[2] - fz * up[1], ry = fz * up[0] - fx * up[2], rz = fx * up[1] - fy * up[0]
    const rl = Math.hypot(rx, ry, rz) || 1
    rx /= rl; ry /= rl; rz /= rl
    const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx

    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : (i / (n - 1)) * 2 - 1
      const isSel = selectedCards.has(i)
      const isHov = hoverCard === i
      const isValid = myHand[i] === view.tableCard || myHand[i] === 'J'
      const lift = (isSel ? (isMyTurn ? 0.062 : 0.038) : 0) + (isHov && canPick ? 0.022 : 0)
      let cm
      if (pMob > 0.01) {
        const lx = t * Math.min(0.132, 0.035 * n)
        const ly = -0.285 - Math.abs(t) * 0.020 + lift * 0.68
        const ld = 0.56 - Math.abs(t) * 0.010 - (isSel ? 0.022 : 0) - i * 0.002
        const wx = eye[0] + fx * ld + rx * lx + ux * ly
        const wy = eye[1] + fy * ld + ry * lx + uy * ly
        const wz = eye[2] + fz * ld + rz * lx + uz * ly
        cm = mat4Transform(wx, wy, wz, -effYaw, 1.16 + effPitch - (isSel ? 0.10 : 0), -t * 0.16, lerp(1.28, 0.90, pMob))
      } else if (isMobLand) {
        const wx = t * Math.min(0.27, 0.064 * n) + Math.sin(camYaw) * 0.03
        const wy = 1.115 - Math.abs(t) * 0.022 + lift * 0.72
        const wz = 0.88 + Math.abs(t) * 0.016 - (isSel ? 0.022 : 0)
        cm = mat4Transform(wx, wy, wz, 0, 1.04 - (isSel ? 0.12 : 0), -t * 0.15, 1.06)
      } else {
        const wx = t * Math.min(0.25, 0.060 * n) + Math.sin(camYaw) * 0.03
        const wy = 1.145 - Math.abs(t) * 0.028 + lift
        const wz = 0.86 + Math.abs(t) * 0.018 - (isSel ? 0.026 : 0)
        cm = mat4Transform(wx, wy, wz, 0, 0.98 - (isSel ? 0.14 : 0), -t * 0.18, 1.28)
      }
      drawList.push({
        mesh: 'card',
        model: cm,
        cardCell: CARD_CELLS[myHand[i]] ?? CARD_CELLS.B,
        castShadow: false,
        noShadow: true,
        emissive: isSel ? (isMyTurn ? 0.56 : 0.40) : isHov && canPick ? 0.36 : isValid ? 0.30 : 0.21,
        tint: isSel ? [1.0, 0.91, 0.68] : isHov && canPick ? [1.0, 0.97, 0.90] : [1, 1, 1],
        tintMix: isSel ? 0.26 : isHov && canPick ? 0.10 : 0,
      })
      const mvp = mat4Mul(vp, cm)
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9, ok = false
      for (const c of corners) {
        const p = projectPoint(mvp, c)
        if (!p) continue
        ok = true
        if (p[0] < x0) x0 = p[0]
        if (p[0] > x1) x1 = p[0]
        if (p[1] < y0) y0 = p[1]
        if (p[1] > y1) y1 = p[1]
      }
      if (ok) scene.handRects.push({ idx: i, x0, x1, y0, y1 })
    }
  }

  const coneModel = mat4Transform(bulbX, bulbY + 0.02, bulbZ, 0, swayZ * 0.85, swayX * 0.85)
  const flashAge = time - scene.muzzleFlashT
  const flashPower = flashAge >= 0 && flashAge < 0.18 ? Math.pow(1 - flashAge / 0.18, 2) * 9.5 : 0
  const screenFlash = flashAge >= 0 && flashAge < 0.16 ? Math.pow(1 - flashAge / 0.16, 2) * 0.65 : 0

  const mePlayer = players.find((p) => p.seat === mySeat)
  let tension = 0
  if (view?.phase === 'roulette_aim' && view.roulette?.actorSeat === mySeat) tension = 0.92
  else if (view?.phase === 'roulette_aim') tension = 0.42
  else if (mePlayer && mePlayer.alive && mePlayer.shotsFired >= 4 && view?.phase === 'turn') tension = 0.28

  // Permanent in-match PBR blood stains on felt, rail & booth for all eliminated seats (survives reload!)
  const bloodStains = new Float32Array(16)
  const bloodDirs = new Float32Array(8)
  const STAIN_POS = [
    [-0.14, 0.774, 0.56, -0.82, -0.57],
    [-0.56, 0.774, -0.08, 0.65, -0.76],
    [0.12, 0.774, -0.56, 0.55, 0.83],
    [0.56, 0.774, 0.08, -0.65, 0.76],
  ]
  if (view && view.phase !== 'setup') {
    for (const p of players) {
      if (p.alive) continue
      const slot = slotMap.get(p.seat)
      if (slot === undefined || slot > 3) continue
      const sp = STAIN_POS[slot]
      const born = scene.bloodBorn.get(p.seat)
      const grow = born !== undefined ? easeOutCubic(clamp((time - born - 0.05) / 0.38, 0, 1)) : 1.0
      bloodStains[slot * 4] = sp[0]
      bloodStains[slot * 4 + 1] = sp[1]
      bloodStains[slot * 4 + 2] = sp[2]
      bloodStains[slot * 4 + 3] = grow
      bloodDirs[slot * 2] = sp[3]
      bloodDirs[slot * 2 + 1] = sp[4]
    }
  }
  let bloodScreen = 0
  if (!isSpectator && mePlayer && !mePlayer.alive && view?.phase !== 'setup') {
    const born = scene.bloodBorn.get(mySeat)
    bloodScreen = born !== undefined ? lerp(0.95, 0.26, easeOutCubic(clamp((time - born) / 1.8, 0, 1))) : 0.26
  }

  return {
    vp,
    eye,
    spotPos,
    spotDir,
    spotCol,
    spotPower,
    flashPos: scene.muzzlePos,
    flashPower,
    bloodAge: time - scene.bloodBurstT,
    bloodOrigin: scene.bloodOrigin,
    bloodDir: scene.bloodDir,
    bloodStains,
    bloodDirs,
    bloodScreen,
    coneModel,
    beamIntensity: isDevil ? 0.12 : 0.068,
    time,
    grainLevel,
    tension,
    screenFlash,
    devilGlow: devilPulse * 0.55,
    drawList,
  }
}

export function pickHandCard(scene, ndcX, ndcY) {
  for (let i = scene.handRects.length - 1; i >= 0; i--) {
    const r = scene.handRects[i]
    if (ndcX >= r.x0 && ndcX <= r.x1 && ndcY >= r.y0 && ndcY <= r.y1) return r.idx
  }
  return -1
}
