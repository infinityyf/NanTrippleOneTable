// 12-Bone Procedural Seated Pose & Animation Solver for Mixamo-Rigged Meshy Characters.
// Bone order:
//   0:Spine, 1:Chest, 2:Neck, 3:Head,
//   4:LShoulder, 5:LArm, 6:LForeArm, 7:LHand,
//   8:RShoulder, 9:RArm, 10:RForeArm, 11:RHand
import { mat4Identity, mat4Mul, mat4Transform } from './gl.js'

const PARENTS = [-1, 0, 1, 2, 1, 4, 5, 6, 1, 8, 9, 10]

function lerp(a, b, t) {
  return a + (b - a) * t
}
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

export function solveCharacterPose({
  joints,
  time,
  seat,
  alive,
  yaw,
  pitch,
  tilt,
  emote,
  emoteAge,
  throwProg,     // 0..1 when throwing cards, else 0
  aimProg,       // 0..1 when raising revolver to temple
  aimTremor,     // 0..1 nervous tremble while aiming
  pointProg,     // 0..1 when pointing revolver forward (Chaos)
  recoil,        // 0..1 gunshot/click recoil impulse
  revealFocus,   // true during card reveal showdown
}) {
  // Per-bone local rotations: [yaw, pitch, roll]
  const rot = Array.from({ length: 12 }, () => [0, 0, 0])

  const breath = alive ? Math.sin(time * 2.0 + seat * 1.7) : 0
  const idleSway = alive ? Math.sin(time * 0.9 + seat * 2.3) * 0.03 : 0

  // Emote curves (expressive 12-bone tavern body language!)
  let eLean = 0, eShake = 0, eNod = 0, eKnock = 0
  if (alive && emote && emoteAge >= 0 && emoteAge < 2.1) {
    const env = Math.sin(clamp(emoteAge / 2.1, 0, 1) * Math.PI)
    if (emote === 'lean') eLean = 0.34 * env
    else if (emote === 'shake') eShake = Math.sin(emoteAge * 16) * 0.44 * env
    else if (emote === 'nod') eNod = Math.sin(emoteAge * 12) * 0.34 * env
    else if (emote === 'knock') {
      const k1 = Math.exp(-Math.pow((emoteAge - 0.36) / 0.14, 2))
      const k2 = Math.exp(-Math.pow((emoteAge - 0.86) / 0.14, 2))
      eKnock = (k1 + k2) * 0.85
    }
  }

  // Spine & Chest: slight menacing forward hunch over table; limp backward slump if eliminated!
  if (alive) {
    rot[0] = [idleSway - eShake * 0.12, 0.08 + eLean * 0.72, 0]
    rot[1] = [idleSway * 0.5 - eShake * 0.10, 0.06 + breath * 0.025 + eLean * 0.52, 0]
  } else {
    rot[0] = [0.06, -0.44, 0.14]
    rot[1] = [0.04, -0.22, 0.12]
  }

  // Neck (35%) + Head (65%): zero-seam live gaze & eerie tilt!
  let hYaw = alive ? clamp(yaw + eShake, -1.35, 1.35) : 0.22
  let hPitch = alive ? clamp(pitch + eNod + eLean * 0.22, -0.55, 0.48) : -0.42
  let hTilt = alive ? clamp(tilt, -0.48, 0.48) : 0.34
  if (alive && revealFocus) {
    hYaw *= 0.25
    hPitch = 0.28 // look down at flipped cards under spotlight
  } else if (alive && aimProg > 0.05) {
    // Brace head slightly away from barrel pressed to right temple!
    hYaw = lerp(hYaw, 0.14, aimProg * 0.75)
    hPitch = lerp(hPitch, -0.06 - recoil * 0.22, aimProg)
    hTilt = lerp(hTilt, 0.12 + recoil * 0.14, aimProg)
  }
  rot[2] = [hYaw * 0.35, hPitch * 0.35, hTilt * 0.35]
  rot[3] = [hYaw * 0.65, hPitch * 0.65, hTilt * 0.65]

  // LEFT ARM (+X side in T-pose): lower down (-roll), swing forward (-yaw), bend forearm inward to hold cards on table
  const throwLift = throwProg > 0 ? Math.sin(throwProg * Math.PI) : 0
  rot[4] = [-0.08, 0, -0.14] // LShoulder gentle droop
  rot[5] = [
    -0.56 - throwLift * 0.42,           // LArm forward toward table
    0.10 - throwLift * 0.38,            // slight raise on card throw
    -1.02 + throwLift * 0.45,           // lower from horizontal T-pose down to armrest
  ]
  rot[6] = [
    -0.88 + throwLift * 0.55,           // LForeArm bent inward holding cards
    0.0,
    0.42 - throwLift * 0.22,
  ]
  rot[7] = [-0.15, 0.12, 0.18]

  // RIGHT ARM (-X side in T-pose): lower down (+roll), swing forward (+yaw) resting on table near revolver
  // Smoothly interpolates into dramatic Russian Roulette temple-aim, Chaos forward-point, or double table knock!
  let rArmYaw = 0.52 + eKnock * 0.16
  let rArmPitch = 0.08 - eKnock * 0.52
  let rArmRoll = 1.04 - eKnock * 0.28
  let rForeYaw = 0.82 - eKnock * 0.22
  let rForePitch = -eKnock * 0.32
  let rForeRoll = -0.42 + eKnock * 0.26
  let rHandRot = [0.15, 0.08 + eKnock * 0.28, -0.18]

  let rShYaw = 0.08, rShRoll = 0.14
  if (aimProg > 0) {
    // Calibrated 2-bone right arm fold: palm lands directly on revolver grip beside right temple!
    const trem = (aimTremor || 0) * Math.sin(time * 34 + seat) * 0.018
    rShYaw = lerp(rShYaw, 0.08, aimProg)
    rShRoll = lerp(rShRoll, 0.05, aimProg)
    rArmYaw = lerp(rArmYaw, 0.28, aimProg)
    rArmPitch = lerp(rArmPitch, -0.04 - recoil * 0.26, aimProg)
    rArmRoll = lerp(rArmRoll, 0.50 - recoil * 0.16 + trem, aimProg)
    rForeYaw = lerp(rForeYaw, 0.22, aimProg)
    rForePitch = lerp(rForePitch, -recoil * 0.12, aimProg)
    rForeRoll = lerp(rForeRoll, -1.96 + recoil * 0.22 - trem * 1.4, aimProg)
    rHandRot = [lerp(0.15, 0.0, aimProg), lerp(0.08, 0.55, aimProg), lerp(-0.18, -1.38, aimProg)]
  } else if (pointProg > 0) {
    // Point revolver straight forward (+Z) across table!
    rArmYaw = lerp(rArmYaw, 1.42, pointProg)
    rArmPitch = lerp(rArmPitch, -0.06 - recoil * 0.28, pointProg)
    rArmRoll = lerp(rArmRoll, 0.10, pointProg)
    rForeYaw = lerp(rForeYaw, 0.12, pointProg)
    rForeRoll = lerp(rForeRoll, -0.06, pointProg)
  } else if (!alive) {
    rArmYaw = 0.20
    rArmRoll = 1.24
    rForeYaw = 0.32
    rForeRoll = -0.15
  }

  rot[8] = [rShYaw, 0, rShRoll]
  rot[9] = [rArmYaw, rArmPitch, rArmRoll]
  rot[10] = [rForeYaw, rForePitch, rForeRoll]
  rot[11] = rHandRot

  // Forward Kinematics -> worldMat[i] and skinMat[i] = worldMat[i] * Translate(-joints[i])
  const worldMats = new Array(12)
  const skinFlat = new Float32Array(12 * 16)
  for (let i = 0; i < 12; i++) {
    const p = PARENTS[i]
    const j = joints[i]
    const pj = p < 0 ? [0, 0, 0] : joints[p]
    const ox = j[0] - pj[0], oy = j[1] - pj[1], oz = j[2] - pj[2]
    const local = mat4Transform(ox, oy, oz, rot[i][0], rot[i][1], rot[i][2])
    const wm = p < 0 ? local : mat4Mul(worldMats[p], local)
    worldMats[i] = wm
    const invBind = mat4Transform(-j[0], -j[1], -j[2])
    const sm = mat4Mul(wm, invBind)
    skinFlat.set(sm, i * 16)
  }

  return {
    bones: skinFlat,
    lHandMat: worldMats[7],
    rHandMat: worldMats[11],
    headMat: worldMats[3],
  }
}

export const IDENTITY_BONES = (() => {
  const arr = new Float32Array(12 * 16)
  const id = mat4Identity()
  for (let i = 0; i < 12; i++) arr.set(id, i * 16)
  return arr
})()
