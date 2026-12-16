// WebGL2 Modern Dark-Noir Tavern Renderer v3 for 《骗子酒馆》:
// Pass 1: 1536x1536 GPU-Skinned Shadow Depth Map
// Pass 2: True HDR (RGBA16F) Cook-Torrance PBR + Tavern IBL + 3S Wrap + 12-Tap Rotated Poisson Shadows + Chiaroscuro Rig
// Pass 3: Dual-Light Fresnel Crystal Whisky Glasses + Animated fBM Volumetric Cone + Curled Smoke & Dust
// Pass 4A/B: Half-Res Separable HDR Cinema Bloom (with subtle anamorphic halation)
// Pass 4C: Depth-Based SSAO + Optical Bokeh DoF + ACES Filmic + Bleach-Bypass + 3-Band Liar's Bar Grading + 35mm Grain
import { MESH_KEYS, MESH_DATA_B64 } from './baked-meshes.js'
import { asset, hasAsset } from './sdk/resources.js'
import { IDENTITY_BONES } from './anim.js'

const SHADOW_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=5) in vec3 aSkin; // b0, b1, w0
uniform mat4 uLightVP;
uniform mat4 uModel;
uniform float uSkinned;
uniform mat4 uBones[12];
void main() {
  vec4 p = vec4(aPos, 1.0);
  if (uSkinned > 0.5) {
    int b0 = int(aSkin.x + 0.5);
    int b1 = int(aSkin.y + 0.5);
    float w0 = aSkin.z;
    p = (uBones[b0] * p) * w0 + (uBones[b1] * p) * (1.0 - w0);
  }
  gl_Position = uLightVP * uModel * p;
}`

const SHADOW_FS = `#version 300 es
precision mediump float;
void main() {}`

const MAIN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUV;
layout(location=3) in vec3 aCol;
layout(location=4) in vec4 aPbr;  // rough, metal, emissive, texTag
layout(location=5) in vec3 aSkin; // b0, b1, w0
uniform mat4 uVP;
uniform mat4 uModel;
uniform mat4 uLightVP;
uniform float uSkinned;
uniform mat4 uBones[12];
out vec3 vWorld;
out vec3 vNorm;
out vec2 vUV;
out vec3 vCol;
out vec4 vPbr;
out vec4 vShadow;
void main() {
  vec4 p = vec4(aPos, 1.0);
  vec3 n = aNorm;
  if (uSkinned > 0.5) {
    int b0 = int(aSkin.x + 0.5);
    int b1 = int(aSkin.y + 0.5);
    float w0 = aSkin.z;
    float w1 = 1.0 - w0;
    p = (uBones[b0] * p) * w0 + (uBones[b1] * p) * w1;
    n = (mat3(uBones[b0]) * n) * w0 + (mat3(uBones[b1]) * n) * w1;
  }
  vec4 wp = uModel * p;
  vWorld = wp.xyz;
  vNorm = normalize(mat3(uModel) * n);
  vUV = aUV;
  vCol = aCol;
  vPbr = aPbr;
  vShadow = uLightVP * wp;
  gl_Position = uVP * wp;
}`

const MAIN_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNorm;
in vec2 vUV;
in vec3 vCol;
in vec4 vPbr;
in vec4 vShadow;

uniform sampler2D uShadowMap;
uniform sampler2D uTexFelt;
uniform sampler2D uTexFeltNrm;
uniform sampler2D uTexWood;
uniform sampler2D uTexWoodNrm;
uniform sampler2D uTexCards;
uniform sampler2D uTexWall;
uniform sampler2D uTexWallNrm;
uniform sampler2D uTexLeather;
uniform sampler2D uTexLeatherNrm;
uniform sampler2D uTexHeroCol;
uniform sampler2D uTexHeroNrm;

uniform vec3 uEye;
uniform vec3 uSpotPos;
uniform vec3 uSpotDir;
uniform vec3 uSpotCol;
uniform float uSpotPower;
uniform vec3 uFlashPos;
uniform float uFlashPower;
uniform vec2 uCardCell;
uniform vec3 uTint;
uniform float uTintMix;
uniform float uEmissiveBoost;
uniform float uNoShadow;
uniform vec4 uBlood[4];
uniform vec2 uBloodDir[4];

out vec4 oCol;

vec3 perturbNormal(vec3 N, vec3 p, vec2 uv, vec3 mapN, float strength) {
  vec3 dp1 = dFdx(p);
  vec3 dp2 = dFdy(p);
  vec2 duv1 = dFdx(uv);
  vec2 duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N);
  vec3 dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
  mat3 TBN = mat3(T * invmax, B * invmax, N);
  vec3 tn = mapN * 2.0 - 1.0;
  tn.xy *= strength;
  return normalize(TBN * tn);
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float calcShadow(vec4 sp, vec3 n, vec3 lDir) {
  if (uNoShadow > 0.5) return 1.0;
  vec3 proj = sp.xyz / sp.w * 0.5 + 0.5;
  if (proj.z > 1.0 || proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0) return 1.0;
  float bias = max(0.0014 * (1.0 - max(dot(n, lDir), 0.0)), 0.00042);
  float ang = ign(gl_FragCoord.xy) * 6.283185;
  float ca = cos(ang), sa = sin(ang);
  mat2 rot = mat2(ca, -sa, sa, ca);
  vec2 rad = vec2(2.35 / 1536.0);
  const vec2 DISK[12] = vec2[12](
    vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457),
    vec2(-0.203, 0.621),  vec2(0.962, -0.195),  vec2(0.473, -0.480),
    vec2(0.519, 0.767),   vec2(0.185, -0.893),  vec2(0.507, 0.064),
    vec2(0.896, 0.412),   vec2(-0.322, -0.933), vec2(-0.792, -0.598)
  );
  float lit = 0.0;
  for (int i = 0; i < 12; i++) {
    float d = texture(uShadowMap, proj.xy + (rot * DISK[i]) * rad).r;
    lit += (proj.z - bias <= d) ? 1.0 : 0.0;
  }
  return lit / 12.0;
}

float ggxD(float ndh, float a2) {
  float d = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / (3.14159 * d * d + 1e-4);
}

float smithV(float ndl, float ndv, float rough) {
  float k = (rough + 1.0);
  k = (k * k) * 0.125;
  float gl = ndl / (ndl * (1.0 - k) + k + 1e-4);
  float gv = ndv / (ndv * (1.0 - k) + k + 1e-4);
  return (gl * gv) / (4.0 * ndl * ndv + 1e-4);
}

float f5(float x) {
  float c = clamp(1.0 - x, 0.0, 1.0);
  float c2 = c * c;
  return c2 * c2 * c;
}

vec3 cookTorrance(vec3 n, vec3 v, vec3 l, vec3 alb, vec3 f0, float rough, float metal, float ndv) {
  float ndl = max(dot(n, l), 0.0);
  if (ndl <= 0.0) return vec3(0.0);
  vec3 h = normalize(l + v);
  float ndh = clamp(dot(n, h), 0.0, 1.0);
  float hdv = clamp(dot(h, v), 0.0, 1.0);
  float a = max(0.055, rough * rough);
  vec3 F = f0 + (1.0 - f0) * f5(hdv);
  vec3 spec = F * ggxD(ndh, a * a) * smithV(ndl, ndv, rough);
  vec3 kD = (1.0 - F) * (1.0 - metal);
  return (kD * alb / 3.14159 + spec * 0.72) * ndl;
}

vec3 evalTavernIBL(vec3 n, vec3 v, vec3 f0, float rough, float ndv) {
  vec3 R = reflect(-v, n);
  float up = smoothstep(-0.15, 0.95, R.y);
  float win = smoothstep(0.15, 0.92, dot(R, normalize(vec3(-0.85, 0.35, -0.25))));
  float bar = smoothstep(0.20, 0.90, dot(R, normalize(vec3(0.88, 0.25, -0.15))));
  vec3 env = mix(vec3(0.012, 0.015, 0.020), vec3(0.18, 0.14, 0.09), up * (1.0 - rough * 0.55));
  env += vec3(0.16, 0.34, 0.54) * win * (1.15 - rough * 0.65);
  env += vec3(0.32, 0.10, 0.06) * bar * (1.10 - rough * 0.60);
  vec3 F = f0 + (max(vec3(1.0 - rough), f0) - f0) * f5(ndv);
  return env * F * mix(0.82, 0.14, rough);
}

float bHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float bNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(bHash(i), bHash(i + vec2(1.0, 0.0)), u.x),
    mix(bHash(i + vec2(0.0, 1.0)), bHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float bFbm(vec2 p) {
  return bNoise(p) * 0.62 + bNoise(p * 2.13 + 4.7) * 0.28 + bNoise(p * 4.41 + 9.2) * 0.10;
}

void main() {
  vec3 n = normalize(vNorm);
  vec3 v = normalize(uEye - vWorld);
  float rough = clamp(vPbr.x, 0.08, 0.98);
  float metal = clamp(vPbr.y, 0.0, 1.0);
  float emis = clamp(vPbr.z + uEmissiveBoost, 0.0, 2.5);
  int tag = int(vPbr.w + 0.5);

  vec3 albedo = vCol;
  if (tag == 1) {
    albedo = texture(uTexFelt, vUV).rgb;
    n = perturbNormal(n, vWorld, vUV, texture(uTexFeltNrm, vUV).rgb, 0.72);
  } else if (tag == 2) {
    albedo = texture(uTexWood, vUV).rgb * vCol;
    n = perturbNormal(n, vWorld, vUV, texture(uTexWoodNrm, vUV).rgb, 0.90);
  } else if (tag == 3) {
    vec2 cellUV = vec2((uCardCell.x + clamp(vUV.x, 0.01, 0.99)) * 0.25,
                       (uCardCell.y + (1.0 - clamp(vUV.y, 0.01, 0.99))) * 0.5);
    albedo = texture(uTexCards, cellUV).rgb;
    if (uCardCell.x < 0.5 && uCardCell.y > 0.5) {
      emis += smoothstep(0.35, 0.85, albedo.r - albedo.g * 0.6) * 0.95;
    }
  } else if (tag == 4) {
    vec2 backUV = vec2((3.0 + clamp(vUV.x, 0.01, 0.99)) * 0.25,
                       (1.0 + (1.0 - clamp(vUV.y, 0.01, 0.99))) * 0.5);
    albedo = texture(uTexCards, backUV).rgb;
  } else if (tag == 5) {
    albedo = texture(uTexWall, vUV).rgb * vCol;
    n = perturbNormal(n, vWorld, vUV, texture(uTexWallNrm, vUV).rgb, 1.0);
  } else if (tag == 6) {
    albedo = texture(uTexLeather, vUV).rgb * vCol;
    n = perturbNormal(n, vWorld, vUV, texture(uTexLeatherNrm, vUV).rgb, 1.05);
  } else if (tag >= 10) {
    albedo = texture(uTexHeroCol, vUV).rgb;
    n = perturbNormal(n, vWorld, vUV, texture(uTexHeroNrm, vUV).rgb, 0.95);
  }
  albedo = mix(albedo, uTint, uTintMix);

  // Convert sRGB albedo to linear for rich realistic noir contrast
  vec3 linAlb = pow(max(albedo, vec3(0.001)), vec3(2.2));
  vec3 f0 = mix(vec3(0.04), linAlb, metal);
  // Forensic multi-layer permanent PBR blood spatter (soaked felt halo + dark coagulated oxblood + cast-off streaks + gravity drips)
  if (tag == 1 || tag == 2 || tag == 5 || tag == 6) {
    float bHalo = 0.0;
    float bWet = 0.0;
    for (int k = 0; k < 4; k++) {
      float bw = uBlood[k].w;
      if (bw <= 0.01) continue;
      float yd = abs(vWorld.y - uBlood[k].y);
      if (yd > 0.78) continue;
      vec2 rel = vWorld.xz - uBlood[k].xz;
      float r2 = dot(rel, rel);
      float maxR = 1.08 * bw;
      if (r2 > maxR * maxR) continue;
      vec2 bd = uBloodDir[k];
      float al = dot(rel, bd);
      float ac = dot(rel, vec2(-bd.y, bd.x));
      float fk = float(k) * 5.7;
      // 1) Domain-warped organic impact pool (only evaluate FBM inside tight pool radius!)
      float core = 0.0;
      float halo = 0.0;
      if (r2 < 0.36 * bw * bw) {
        vec2 warp = vec2(bFbm(rel * 8.5 + fk) - 0.5, bFbm(rel * 8.5 + fk + 11.3) - 0.5);
        vec2 sp = vec2(al * 0.62 - 0.07, ac * 1.18) + warp * 0.14;
        float r0 = length(sp);
        float rad = (0.115 + 0.055 * bFbm(sp * 14.0 + fk)) * bw;
        core = smoothstep(rad + 0.014, rad - 0.018, r0);
        halo = smoothstep(rad * 1.48 + 0.03, rad * 0.82, r0);
      }
      // 2) & 3) Cast-off streaks & micro-spatter (only evaluated inside tight forward spray cone!)
      float streak = 0.0;
      float micro = 0.0;
      float inFan = smoothstep(0.62 * bw, 0.02, length(vec2(al * 0.52 - 0.16, ac * 1.45))) * smoothstep(-0.18, 0.05, al);
      if (inFan > 0.005) {
        vec2 sg = vec2(al * 10.5, ac * 34.0) + fk;
        vec2 sc = floor(sg);
        vec2 sf = fract(sg) - 0.5;
        float sr = bHash(sc);
        float stR = mix(0.05, 0.34, sr * sr) * step(0.56, sr) * inFan;
        streak = smoothstep(stR + 0.04, stR - 0.02, length(sf + (vec2(sr, fract(sr * 19.7)) - 0.5) * 0.42));
        vec2 mg = rel * 28.0 + fk + 3.1;
        vec2 mc = floor(mg);
        vec2 mf = fract(mg) - 0.5;
        float mr = bHash(mc);
        float mR = mix(0.04, 0.25, mr * mr) * step(0.66, mr) * inFan;
        micro = smoothstep(mR + 0.04, mR - 0.02, length(mf + (vec2(mr, fract(mr * 23.1)) - 0.5) * 0.48));
      }
      // 4) Gravity vertical drip streaks on vertical surfaces (rail side, chair leather, rear wall)
      float isVert = smoothstep(0.60, 0.25, abs(n.y));
      float drip = 0.0;
      if (isVert > 0.01 && r2 < 0.52 * bw * bw) {
        float colN = bNoise(vec2((al + ac) * 24.0 + fk, vWorld.y * 2.2));
        float tip = smoothstep(0.68, 0.84, colN) * smoothstep(0.75, 0.05, sqrt(r2) / max(bw, 0.1));
        drip = tip * isVert * smoothstep(uBlood[k].y + 0.48, uBlood[k].y - 0.28, vWorld.y);
      }
      float ya = smoothstep(0.76, 0.06, yd);
      float wet = clamp(core * 0.96 + streak * 0.90 + micro * 0.85 + drip * 0.88, 0.0, 1.0) * ya;
      bWet = max(bWet, wet);
      bHalo = max(bHalo, clamp(halo * 0.78 + streak * 0.35, 0.0, 1.0) * ya);
    }
    if (bHalo > 0.01 || bWet > 0.01) {
      // Damp soaked felt/wood outer ring (matte dark stain)
      linAlb *= mix(1.0, 0.32, bHalo * 0.86);
      rough = mix(rough, 0.56, bHalo * 0.45);
      // Coagulated dark oxblood liquid core & streaks (near-black venous red + chilling wet gloss!)
      vec3 oxblood = mix(vec3(0.030, 0.0010, 0.0014), vec3(0.014, 0.0004, 0.0007), clamp(bWet * 1.2, 0.0, 1.0));
      linAlb = mix(linAlb, oxblood, bWet * 0.96);
      rough = mix(rough, 0.085, bWet * 0.92);
      metal = mix(metal, 0.01, bWet);
      f0 = mix(f0, vec3(0.048), bWet * 0.88);
    }
  }
  float ndv = clamp(dot(n, v), 0.001, 1.0);

  // 1) Primary Tight Overhead Dirty-Tungsten Spotlight (Original Liar's Bar dramatic chiaroscuro pool!)
  vec3 toL = uSpotPos - vWorld;
  float dist = length(toL);
  vec3 lDir = toL / max(dist, 1e-4);
  float spotDot = dot(-lDir, normalize(uSpotDir));
  float cone = smoothstep(0.24, 0.84, spotDot);
  float atten = 1.0 / (1.0 + 0.17 * dist + 0.16 * dist * dist);
  float shadow = calcShadow(vShadow, n, lDir);

  // Tabletop velvet sheen & edge contact AO
  float sheen = (tag == 1) ? pow(clamp(1.0 - ndv, 0.0, 1.0), 3.2) * 0.032 * max(dot(n, lDir), 0.0) : 0.0;
  float tableAO = 1.0;
  if (tag == 1) {
    float rEdge = smoothstep(0.56, 0.81, length(vWorld.xz));
    tableAO = mix(1.0, 0.40, rEdge);
  }

  vec3 keyBRDF = cookTorrance(n, v, lDir, linAlb, f0, rough, metal, ndv);
  // Subtle warm subsurface wrap on organic characters & backlit parchment cards
  float sssMask = (tag >= 10 || tag == 3 || tag == 4) ? 1.0 : 0.0;
  float wrap = max(0.0, (dot(n, lDir) + 0.42) / 1.42) * (1.0 - max(dot(n, lDir), 0.0));
  vec3 sss = linAlb * vec3(0.85, 0.34, 0.18) * wrap * 0.14 * sssMask * (1.0 - metal);

  vec3 lit = (keyBRDF * 2.75 + sss + sheen) * uSpotCol * uSpotPower * cone * atten * (0.06 + 0.94 * shadow) * tableAO;

  // 2) Restrained Olive-Warm Table Bounce (preserves deep Liar's Bar eye-socket shadows without clipping faces!)
  vec3 tBounceP = vec3(0.0, 1.06, 0.0) - vWorld;
  float tBD = length(tBounceP);
  vec3 tBDir = tBounceP / max(tBD, 1e-4);
  float tBAtt = 1.0 / (1.0 + 0.48 * tBD + 0.40 * tBD * tBD);
  float faceMask = (tag >= 10) ? 1.0 : 0.24;
  lit += cookTorrance(n, v, tBDir, linAlb, f0, rough, metal, ndv) * vec3(0.92, 0.86, 0.68) * tBAtt * 1.45 * faceMask;

  // 3) Architectural Tavern Lights (Cool Steel-Blue Rain Window Rim vs Deep Crimson-Amber Bar)
  vec3 winP = vec3(-2.35, 1.88, -0.55) - vWorld;
  float winD = length(winP);
  vec3 winDir = winP / max(winD, 1e-4);
  float winAtt = 1.0 / (1.0 + 0.26 * winD + 0.18 * winD * winD);
  float rim = pow(clamp(1.0 - ndv, 0.0, 1.0), 2.6);
  vec3 winCol = vec3(0.22, 0.50, 0.84);
  lit += (cookTorrance(n, v, winDir, linAlb, f0, rough, metal, ndv) * 1.55 + linAlb * rim * 0.42) * winCol * winAtt * 1.18;

  //    Restrained Right Bar warm crimson-amber accent (no Boar collar blowout!)
  vec3 barP = vec3(2.05, 1.72, -0.25) - vWorld;
  float barD = length(barP);
  vec3 barDir = barP / max(barD, 1e-4);
  float barAtt = 1.0 / (1.0 + 0.40 * barD + 0.34 * barD * barD);
  lit += cookTorrance(n, v, barDir, linAlb, f0, rough, metal, ndv) * vec3(0.92, 0.30, 0.14) * barAtt * 1.15;

  //    Ultra-subtle Rear Wall Sconce fill (keeps background deep & moody behind opposite patron)
  vec3 rearP = vec3(0.0, 1.88, -2.15) - vWorld;
  float rearD = length(rearP);
  vec3 rearDir = rearP / max(rearD, 1e-4);
  float rearAtt = 1.0 / (1.0 + 0.52 * rearD + 0.42 * rearD * rearD);
  lit += linAlb * vec3(0.76, 0.50, 0.26) * max(dot(n, rearDir), 0.0) * rearAtt * 0.26;

  // Procedural Tavern Specular IBL + Cold Charcoal-Slate Low-Key Hemisphere Ambient
  lit += evalTavernIBL(n, v, f0, rough, ndv);
  float hemi = 0.5 + 0.5 * n.y;
  lit += linAlb * mix(vec3(0.008, 0.011, 0.015), vec3(0.017, 0.020, 0.024), hemi);

  // 4) Gunshot Dynamic Muzzle Flash Point Light (HDR burst!)
  if (uFlashPower > 0.01) {
    vec3 fTo = uFlashPos - vWorld;
    float fd = length(fTo);
    vec3 fDir = fTo / max(fd, 1e-4);
    float fAtt = 1.0 / (1.0 + 0.36 * fd + 0.42 * fd * fd);
    lit += cookTorrance(n, v, fDir, linAlb, f0, rough, metal, ndv) * vec3(1.0, 0.82, 0.48) * uFlashPower * 2.4 * fAtt;
  }

  // Emissives (bulb filament, neon tube, devil red sigil & cig ember push true HDR > 1.5 for cinema bloom!)
  lit += linAlb * emis * 1.55;

  // Deep cold smoky distance fog (foreground crisp, distant tavern corners fade smoothly into slate-smoke)
  float camDist = length(vWorld - uEye);
  float fog = 1.0 - exp(-camDist * camDist * 0.032);
  lit = mix(lit, vec3(0.008, 0.012, 0.016), clamp(fog * 0.88, 0.0, 0.88));
  oCol = vec4(clamp(lit, vec3(0.0), vec3(12.0)), 1.0);
}`

// Pass 3A: Translucent Faceted Crystal Whisky Glass Shader (Fresnel rim + specular glint)
const GLASS_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
uniform mat4 uVP;
uniform mat4 uModel;
out vec3 vWorld;
out vec3 vNorm;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorld = wp.xyz;
  vNorm = normalize(mat3(uModel) * aNorm);
  gl_Position = uVP * wp;
}`

const GLASS_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNorm;
uniform vec3 uEye;
uniform vec3 uSpotPos;
uniform vec3 uSpotCol;
out vec4 oCol;
void main() {
  vec3 n = normalize(vNorm);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(uEye - vWorld);
  vec3 l = normalize(uSpotPos - vWorld);
  vec3 h = normalize(l + v);
  vec3 wL = normalize(vec3(-2.35, 1.88, -0.55) - vWorld);
  vec3 wH = normalize(wL + v);
  float fres = pow(clamp(1.0 - max(dot(n, v), 0.0), 0.0, 1.0), 3.0);
  float spec = pow(max(dot(n, h), 0.0), 96.0) * 1.85;
  float wSpec = pow(max(dot(n, wH), 0.0), 72.0) * 0.75;
  float caustic = smoothstep(0.84, 0.77, vWorld.y);
  vec3 col = mix(vec3(0.18, 0.14, 0.10), uSpotCol * 0.95, fres)
           + vec3(0.55, 0.24, 0.05) * caustic * 0.38
           + uSpotCol * spec + vec3(0.32, 0.62, 0.95) * wSpec;
  float alpha = clamp(0.12 + fres * 0.52 + (spec + wSpec) * 0.42, 0.0, 0.90);
  oCol = vec4(col, alpha);
}`

const CONE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in float aFade;
uniform mat4 uVP;
uniform mat4 uModel;
out vec3 vWorld;
out vec3 vNorm;
out float vFade;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorld = wp.xyz;
  vNorm = normalize(mat3(uModel) * aNorm);
  vFade = aFade;
  gl_Position = uVP * wp;
}`

const CONE_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNorm;
in float vFade;
uniform vec3 uEye;
uniform vec3 uBeamCol;
uniform float uTime;
uniform float uIntensity;
out vec4 oCol;
void main() {
  vec3 v = normalize(uEye - vWorld);
  float edge = pow(abs(dot(normalize(vNorm), v)), 2.1);
  // Multi-octave drifting smoky volumetric turbulence inside the tungsten beam
  float s1 = sin(vWorld.y * 4.2 - uTime * 0.72 + vWorld.x * 2.9) * cos(vWorld.z * 3.2 + uTime * 0.52);
  float s2 = sin(vWorld.x * 6.4 + vWorld.z * 5.1 - uTime * 0.95) * cos(vWorld.y * 7.2 + uTime * 0.40);
  float smoke = 0.76 + 0.16 * s1 + 0.08 * s2;
  float a = edge * pow(vFade, 1.35) * smoke * uIntensity;
  vec3 tint = mix(vec3(0.55, 0.68, 0.82), uBeamCol, smoothstep(0.05, 0.72, vFade));
  oCol = vec4(tint * a, a);
}`

// Upgraded Particles: fine dust motes + soft wide curling cigarette smoke wisps (NO vertical polka dots!)
const PART_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aSeed;
uniform mat4 uVP;
uniform float uTime;
uniform vec3 uSpotPos;
uniform vec3 uSpotDir;
uniform float uDpr;
out float vAlpha;
out float vKind;
out float vPhase;
void main() {
  float kind = aSeed.w;
  vKind = kind;
  vPhase = aSeed.x * 13.7 + aSeed.z * 9.3;
  vec3 p = aSeed.xyz;
  if (kind < 0.5) {
    float t = uTime * (0.12 + fract(p.x * 11.7) * 0.10);
    p.y = 0.84 + mod(p.y + t * 0.20, 1.05);
    p.x += sin(t * 1.9 + p.z * 4.5) * 0.08;
    p.z += cos(t * 1.5 + p.x * 4.5) * 0.08;
    vec3 d = normalize(p - uSpotPos);
    float inCone = smoothstep(0.55, 0.88, dot(d, normalize(uSpotDir)));
    vAlpha = inCone * (0.20 + 0.16 * sin(uTime * 2.1 + vPhase));
    gl_PointSize = (2.4 + fract(p.z * 17.3) * 2.2) * uDpr;
  } else {
    float life = fract(uTime * 0.16 + aSeed.y);
    p.y = 0.82 + life * 0.58;
    float curl = life * 4.2;
    p.x += sin(curl + uTime * 0.75 + vPhase) * (0.04 + 0.11 * life);
    p.z += cos(curl * 0.82 - uTime * 0.62 + vPhase * 1.3) * (0.04 + 0.10 * life);
    vAlpha = sin(life * 3.14159) * (1.0 - life * 0.45) * 0.085;
    gl_PointSize = (22.0 + life * 54.0) * uDpr;
  }
  gl_Position = uVP * vec4(p, 1.0);
}`

const PART_FS = `#version 300 es
precision mediump float;
in float vAlpha;
in float vKind;
in float vPhase;
uniform vec3 uBeamCol;
out vec4 oCol;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float soft = vKind < 0.5 ? pow(1.0 - r, 2.2) : exp(-r * r * 3.8) * (0.75 + 0.25 * sin(c.x * 7.0 + vPhase));
  vec3 col = vKind < 0.5 ? mix(vec3(1.0, 0.86, 0.62), uBeamCol, 0.4) : vec3(0.52, 0.48, 0.44);
  float a = soft * vAlpha;
  oCol = vec4(col * a, a);
}`

// Pass 3C: Ballistic 3D Gunshot Blood Splatter Burst (gravity parabolic droplets + dark arterial mist)
const BLOOD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 aVel;
uniform mat4 uVP;
uniform vec3 uOrigin;
uniform vec3 uDir;
uniform float uAge;
uniform float uDpr;
out float vAlpha;
out float vSeed;
out float vMist;
void main() {
  vec3 F = normalize(uDir);
  vec3 R = normalize(cross(F, vec3(0.0, 1.0, 0.0)));
  vec3 U = cross(R, F);
  float mist = step(0.63, aVel.w);
  vMist = mist;
  vSeed = aVel.w * 37.3 + aVel.x * 9.1;
  float drag = mix(0.78, 2.7, mist);
  float t = uAge / (1.0 + uAge * drag);
  vec3 v0 = F * aVel.x + R * aVel.y + U * aVel.z;
  vec3 p = uOrigin + v0 * t + vec3(0.0, -3.8 * t * t * (1.0 - mist * 0.70), 0.0);
  p.y = max(p.y, 0.778);
  float dur = mix(1.42, 0.82, mist);
  float life = clamp(uAge / dur, 0.0, 1.0);
  vAlpha = smoothstep(0.0, 0.025, life) * pow(1.0 - life, mix(1.1, 1.65, mist)) * mix(0.95, 0.48, mist);
  gl_PointSize = mix(5.5 + fract(vSeed) * 12.5, 24.0 + life * 48.0, mist) * uDpr;
  gl_Position = uVP * vec4(p, 1.0);
}`

const BLOOD_FS = `#version 300 es
precision mediump float;
in float vAlpha;
in float vSeed;
in float vMist;
out vec4 oCol;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float ca = cos(vSeed), sa = sin(vSeed);
  vec2 rc = vec2(c.x * ca - c.y * sa, (c.x * sa + c.y * ca) * mix(1.55, 1.0, vMist));
  float ang = atan(rc.y, rc.x);
  float r = length(rc) * 2.0;
  float edge = 1.0 - (1.0 - vMist) * 0.24 * sin(ang * 3.0 + vSeed);
  if (r > edge) discard;
  float mask = vMist > 0.5 ? exp(-r * r * 3.4) : smoothstep(edge, edge * 0.30, r);
  float spec = (1.0 - vMist) * smoothstep(0.40, 0.0, length(c - vec2(-0.14, -0.14))) * 0.42;
  vec3 col = mix(vec3(0.26, 0.006, 0.008), vec3(0.16, 0.004, 0.006), vMist) + vec3(0.58, 0.06, 0.05) * spec;
  oCol = vec4(col, mask * vAlpha);
}`

// Pass 4A/4B: Half-Resolution Separable HDR Cinema Bloom (soft-knee bright extract + subtle anamorphic horizontal blur)
const BLOOM_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform int uMode;
out vec4 oCol;
vec3 extractHDR(vec3 c) {
  float b = max(max(c.r, c.g), c.b);
  float thr = 0.92;
  float knee = 0.45;
  float soft = clamp(b - thr + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee + 1e-4);
  float w = max(soft, b - thr) / max(b, 1e-4);
  return min(c * w, vec3(3.5));
}
void main() {
  const float W[5] = float[5](0.227027, 0.194595, 0.121622, 0.054054, 0.016216);
  vec2 dir = (uMode == 0) ? vec2(uTexel.x * 1.85, 0.0) : vec2(0.0, uTexel.y * 1.35);
  vec3 c0 = texture(uTex, vUV).rgb;
  vec3 acc = ((uMode == 0) ? extractHDR(c0) : c0) * W[0];
  for (int i = 1; i < 5; i++) {
    vec2 off = dir * float(i);
    vec3 a = texture(uTex, vUV + off).rgb;
    vec3 b = texture(uTex, vUV - off).rgb;
    if (uMode == 0) { a = extractHDR(a); b = extractHDR(b); }
    acc += (a + b) * W[i];
  }
  oCol = vec4(acc, 1.0);
}`

// Pass 4C: Depth-Based SSAO + Optical Bokeh DoF + True HDR Bloom + ACES + Bleach-Bypass + Liar's Bar 3-Band Grading + 35mm Grain
const POST_VS = `#version 300 es
precision highp float;
out vec2 vUV;
void main() {
  vec2 p = vec2((gl_VertexID & 1) * 2, (gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const POST_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform sampler2D uBloom;
uniform vec2 uRes;
uniform float uTime;
uniform float uGrainLevel;
uniform float uTension;
uniform float uFlash;
uniform float uDevil;
uniform float uBloodScreen;
out vec4 oCol;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float linDepth(float d) {
  return (0.05 * 18.0) / (18.0 - d * (18.0 - 0.05));
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 uv = vUV;
  vec2 px = 1.0 / uRes;
  vec2 cen = uv - 0.5;
  float rad = length(cen * vec2(1.16, 1.0));
  float z = linDepth(texture(uDepth, uv).r);

  // 1) Lightweight FXAA + Subtle Lens Chromatic Aberration + Optical Background Bokeh DoF
  float ca = (0.0009 + uTension * 0.0044) * rad * rad;
  vec3 cM = vec3(texture(uScene, uv + cen * ca).r, texture(uScene, uv).g, texture(uScene, uv - cen * ca).b);
  vec3 lW = vec3(0.299, 0.587, 0.114);
  float nw = dot(texture(uScene, uv - px).rgb, lW);
  float ne = dot(texture(uScene, uv + vec2(px.x, -px.y)).rgb, lW);
  float sw = dot(texture(uScene, uv + vec2(-px.x, px.y)).rgb, lW);
  float se = dot(texture(uScene, uv + px).rgb, lW);
  float lm = dot(cM, lW);
  float lMn = min(lm, min(min(nw, ne), min(sw, se))), lMx = max(lm, max(max(nw, ne), max(sw, se)));
  vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  d = clamp(d / (min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se) * 0.03125, 0.0078)), vec2(-4.0), vec2(4.0)) * px;
  vec3 rA = 0.5 * (texture(uScene, uv + d * 0.167).rgb + texture(uScene, uv - d * 0.167).rgb);
  vec3 rB = rA * 0.5 + 0.25 * (texture(uScene, uv + d * 0.5).rgb + texture(uScene, uv - d * 0.5).rgb);
  float lB = dot(rB, lW);
  vec3 col = (lMx - lMn > 0.04) ? ((lB < lMn || lB > lMx) ? rA : rB) : cM;

  float coc = smoothstep(2.85, 5.2, z) * 2.6;
  if (coc > 0.15) {
    vec3 dofAcc = col;
    float wSum = 1.0;
    for (int i = 0; i < 6; i++) {
      float a = float(i) * 1.0472 + 0.35;
      vec2 suv = uv + vec2(cos(a), sin(a)) * px * coc;
      float sz = linDepth(texture(uDepth, suv).r);
      float w = smoothstep(2.45, 3.1, sz);
      dofAcc += texture(uScene, suv).rgb * w;
      wSum += w;
    }
    col = dofAcc / wSum;
  }

  // 2) 8-Tap Golden-Angle Screen-Space Ambient Occlusion (grounds cards, glasses, collars & rim crevices!)
  float ao = 1.0;
  if (z < 6.0) {
    float rot = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.283185;
    float rScale = clamp(11.0 / max(z, 0.85), 3.0, 13.0);
    float occ = 0.0;
    for (int i = 0; i < 8; i++) {
      float fi = (float(i) + 0.5) / 8.0;
      float a = rot + float(i) * 2.39996;
      vec2 suv = uv + vec2(cos(a), sin(a)) * px * (fi * rScale);
      float sz = linDepth(texture(uDepth, suv).r);
      float diff = z - sz;
      occ += smoothstep(0.008, 0.040, diff) * (1.0 - smoothstep(0.08, 0.24, diff));
    }
    float lum = max(max(col.r, col.g), col.b);
    float emisProtect = 1.0 - smoothstep(0.55, 1.20, lum);
    ao = 1.0 - clamp((occ / 8.0) * 0.46 * emisProtect, 0.0, 0.38);
  }
  col *= ao;

  // 3) True HDR Separable Cinema Bloom + Dynamic Muzzle Flash + Devil Crimson Shift
  col += texture(uBloom, uv).rgb * 0.28;
  col += vec3(0.55, 0.42, 0.26) * uFlash;
  col = mix(col, col * vec3(1.32, 0.60, 0.52), uDevil * 0.58);

  // 4) Plan A Original Liar's Bar Cinema Grading:
  //    Restrained HDR ACES Filmic -> Desaturated Smoky Noir -> 22% Bleach-Bypass -> 3-Band Teal/Amber Split-Tone
  col = aces(col * 1.12);
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 desat = mix(vec3(luma), col, 0.80);
  vec3 bypass = mix(2.0 * desat * luma, 1.0 - 2.0 * (1.0 - desat) * (1.0 - luma), step(0.5, luma));
  col = mix(desat, bypass, 0.22);

  float shW = 1.0 - smoothstep(0.04, 0.42, luma);
  float hiW = smoothstep(0.38, 0.86, luma);
  float midW = clamp(1.0 - shW - hiW, 0.0, 1.0);
  col *= vec3(0.84, 0.95, 1.09) * shW + vec3(1.04, 0.98, 0.86) * midW + vec3(1.05, 0.97, 0.85) * hiW;
  // Subtle charcoal-slate film toe (prevents ugly dead-black crush)
  col = col * 0.97 + vec3(0.007, 0.010, 0.013);

  // 5) Deep Weathered Oval Lens Vignette (cold charcoal-black corners -> crimson heartbeat in roulette)
  float blotch = 0.93 + 0.07 * sin(uv.x * 9.0 + uv.y * 6.0) * cos(uv.y * 11.0 - uv.x * 4.5);
  float pulse = uTension * (0.06 + 0.04 * sin(uTime * 9.5));
  float vig = smoothstep(0.30 - pulse, 1.02 - pulse * 0.55, rad * blotch);
  vec3 vigTint = mix(vec3(0.007, 0.009, 0.012), vec3(0.18, 0.016, 0.016), uTension * 0.65);
  col = mix(col, vigTint, vig * (0.78 + uTension * 0.15));

  // 6) Fine 1:1 Pixel Organic 35mm Cinema Film Grain + Faint Vintage Projector Flicker & Micro-Scratch
  float fFrame = floor(uTime * 24.0);
  vec2 gCoord = gl_FragCoord.xy;
  float g1 = hash12(gCoord + vec2(fFrame * 17.13, fFrame * 31.71)) - 0.5;
  vec3 chromaGrain = vec3(
    hash12(gCoord + vec2(fFrame * 7.1, 13.3)) - 0.5,
    g1,
    hash12(gCoord + vec2(29.7, fFrame * 19.3)) - 0.5
  );
  float grainWeight = smoothstep(0.01, 0.14, luma) * mix(1.25, 0.35, clamp(luma * 1.2, 0.0, 1.0)) + 0.22;
  vec3 grain = (vec3(g1 * 0.80) + chromaGrain * 0.22) * (0.050 * uGrainLevel * grainWeight);
  col += grain;

  float flicker = 1.0 + (hash12(vec2(fFrame, 2.7)) - 0.5) * 0.016 * uGrainLevel;
  float scratchX = hash12(vec2(fFrame * 0.5, 91.3));
  float scratch = smoothstep(0.0012, 0.0, abs(uv.x - scratchX)) * step(0.91, hash12(vec2(fFrame, 4.1))) * 0.036 * uGrainLevel;
  col = col * flicker + vec3(scratch * 0.78, scratch * 0.70, scratch * 0.56);

  if (uBloodScreen > 0.005) {
    float a = atan(uv.y - 0.5, uv.x - 0.5);
    float j = 0.09 * sin(a * 7.0 + 1.2) + 0.05 * sin(a * 13.0 - 2.4);
    float bEdge = smoothstep(0.34, 0.86, length((uv - 0.5) * vec2(1.12, 1.0)) + j);
    col = mix(col, vec3(0.16, 0.006, 0.008), bEdge * uBloodScreen * 0.88);
  }
  oCol = vec4(clamp(col, 0.0, 1.0), 1.0);
}`

// --- Compact Mat4 Math ---
export function mat4Identity() {
  const m = new Float32Array(16)
  m[0] = m[5] = m[10] = m[15] = 1
  return m
}
export function mat4Mul(a, b) {
  const o = new Float32Array(16)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
  return o
}
export function mat4Perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far)
  const o = new Float32Array(16)
  o[0] = f / aspect
  o[5] = f
  o[10] = (far + near) * nf
  o[11] = -1
  o[14] = 2 * far * near * nf
  return o
}
export function mat4LookAt(eye, target, up = [0, 1, 0]) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2]
  let l = Math.hypot(zx, zy, zz) || 1
  zx /= l; zy /= l; zz /= l
  let xx = up[1] * zz - up[2] * zy
  let xy = up[2] * zx - up[0] * zz
  let xz = up[0] * zy - up[1] * zx
  l = Math.hypot(xx, xy, xz) || 1
  xx /= l; xy /= l; xz /= l
  const yx = zy * xz - zz * xy
  const yy = zz * xx - zx * xz
  const yz = zx * xy - zy * xx
  const o = new Float32Array(16)
  o[0] = xx; o[1] = yx; o[2] = zx
  o[4] = xy; o[5] = yy; o[6] = zy
  o[8] = xz; o[9] = yz; o[10] = zz
  o[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2])
  o[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2])
  o[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2])
  o[15] = 1
  return o
}
export function mat4Transform(x, y, z, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx) {
  const cy = Math.cos(yaw), syw = Math.sin(yaw)
  const cp = Math.cos(pitch), sp = Math.sin(pitch)
  const cr = Math.cos(roll), sr = Math.sin(roll)
  const m00 = (cy * cr + syw * sp * sr) * sx
  const m10 = cp * sr * sx
  const m20 = (-syw * cr + cy * sp * sr) * sx
  const m01 = (-cy * sr + syw * sp * cr) * sy
  const m11 = cp * cr * sy
  const m21 = (syw * sr + cy * sp * cr) * sy
  const m02 = syw * cp * sz
  const m12 = -sp * sz
  const m22 = cy * cp * sz
  return new Float32Array([m00, m10, m20, 0, m01, m11, m21, 0, m02, m12, m22, 0, x, y, z, 1])
}
export function projectPoint(vp, p) {
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]
  const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]
  const z = vp[2] * p[0] + vp[6] * p[1] + vp[10] * p[2] + vp[14]
  const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]
  if (w <= 0.001) return null
  return [x / w, y / w, z / w]
}

async function inflateRaw(b64) {
  const bin = atob(b64)
  const raw = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i)
  const ds = new DecompressionStream('deflate-raw')
  const w = ds.writable.getWriter()
  w.write(raw)
  w.close()
  return new Uint8Array(await new Response(ds.readable).arrayBuffer())
}

function compileProg(gl, vsSrc, fsSrc) {
  const compile = (type, src) => {
    const sh = gl.createShader(type)
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh))
    return sh
  }
  const p = gl.createProgram()
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc))
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
  return p
}

function createSolidTex(gl, r, g, b) {
  const t = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, 255]))
  return t
}

function loadTex(gl, tex, logicalPath, repeat) {
  if (!hasAsset(logicalPath)) return
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
  }
  img.src = asset(logicalPath)
}

function createVolumetricCone(gl) {
  const segs = 28
  const topR = 0.25, botR = 1.44, h = 1.50
  const verts = [], idx = []
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2
    const ca = Math.cos(a), sa = Math.sin(a)
    const ny = (botR - topR) / Math.hypot(h, botR - topR)
    const nr = h / Math.hypot(h, botR - topR)
    verts.push(topR * ca, 0, topR * sa, ca * nr, ny, sa * nr, 1.0)
    verts.push(botR * ca, -h, botR * sa, ca * nr, ny, sa * nr, 0.0)
  }
  for (let i = 0; i < segs; i++) {
    const k = i * 2
    idx.push(k, k + 1, k + 3, k, k + 3, k + 2)
  }
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  const vbo = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0)
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12)
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24)
  const ebo = gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  return { vao, count: idx.length }
}

function createParticles(gl) {
  const data = new Float32Array(68 * 4)
  let seed = 1337
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 48; i++) {
    const ang = rnd() * Math.PI * 2
    const rad = Math.sqrt(rnd()) * 1.05
    data[i * 4 + 0] = Math.cos(ang) * rad
    data[i * 4 + 1] = rnd() * 1.05
    data[i * 4 + 2] = Math.sin(ang) * rad
    data[i * 4 + 3] = 0
  }
  for (let i = 48; i < 68; i++) {
    data[i * 4 + 0] = 0.37 + (rnd() - 0.5) * 0.04
    data[i * 4 + 1] = (i - 48) / 20
    data[i * 4 + 2] = 0.35 + (rnd() - 0.5) * 0.04
    data[i * 4 + 3] = 1
  }
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  const vbo = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0)
  gl.bindVertexArray(null)
  return { vao, count: 68 }
}

function createBloodBurst(gl) {
  const count = 120
  const data = new Float32Array(count * 4)
  let seed = 42071
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < count; i++) {
    const isMist = i >= 76
    const fwd = isMist ? 0.38 + rnd() * 1.55 : 1.15 + rnd() * 3.45
    const spread = isMist ? 0.92 : 0.68
    const latX = (rnd() - 0.5) * 2.0 * spread * fwd * 0.54
    const latY = (rnd() - 0.34) * 2.0 * spread * fwd * 0.44
    const sVal = isMist ? 0.65 + rnd() * 0.34 : rnd() * 0.62
    data[i * 4] = fwd
    data[i * 4 + 1] = latX
    data[i * 4 + 2] = latY
    data[i * 4 + 3] = sVal
  }
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  const vbo = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0)
  gl.bindVertexArray(null)
  return { vao, count }
}

export async function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
  if (!gl) throw Error('当前浏览器不支持 WebGL2')

  const pShadow = compileProg(gl, SHADOW_VS, SHADOW_FS)
  const pMain = compileProg(gl, MAIN_VS, MAIN_FS)
  const pGlass = compileProg(gl, GLASS_VS, GLASS_FS)
  const pCone = compileProg(gl, CONE_VS, CONE_FS)
  const pPart = compileProg(gl, PART_VS, PART_FS)
  const pBlood = compileProg(gl, BLOOD_VS, BLOOD_FS)
  const pBloom = compileProg(gl, POST_VS, BLOOM_FS)
  const pPost = compileProg(gl, POST_VS, POST_FS)

  const loc = (p, s) => Object.fromEntries(s.split(' ').map((n) => [n, gl.getUniformLocation(p, n)]))
  const uS = loc(pShadow, 'uLightVP uModel uSkinned uBones')
  const uM = loc(pMain, 'uVP uModel uLightVP uSkinned uBones uShadowMap uTexFelt uTexFeltNrm uTexWood uTexWoodNrm uTexCards uTexWall uTexWallNrm uTexLeather uTexLeatherNrm uTexHeroCol uTexHeroNrm uEye uSpotPos uSpotDir uSpotCol uSpotPower uFlashPos uFlashPower uCardCell uTint uTintMix uEmissiveBoost uNoShadow uBlood uBloodDir')
  const uG = loc(pGlass, 'uVP uModel uEye uSpotPos uSpotCol')
  const uC = loc(pCone, 'uVP uModel uEye uBeamCol uTime uIntensity')
  const uPt = loc(pPart, 'uVP uTime uSpotPos uSpotDir uDpr uBeamCol')
  const uBd = loc(pBlood, 'uVP uOrigin uDir uAge uDpr')
  const uBl = loc(pBloom, 'uTex uTexel uMode')
  const uPo = loc(pPost, 'uScene uDepth uBloom uRes uTime uGrainLevel uTension uFlash uDevil uBloodScreen')

  const allocDepthTex = (tex, w, h) => {
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  // Shadow Map FBO (1536x1536 for crisp rotated Poisson soft penumbras)
  const shadowSize = 1536
  const shadowTex = gl.createTexture()
  allocDepthTex(shadowTex, shadowSize, shadowSize)
  const shadowFbo = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0)
  gl.drawBuffers([gl.NONE])
  gl.readBuffer(gl.NONE)

  // True HDR Half-Float Scene FBO + Sampleable Depth Texture + Half-Res Separable Bloom Ping-Pong FBOs
  const hdrSupported = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
  const sceneFbo = gl.createFramebuffer()
  const sceneTex = gl.createTexture()
  const sceneDepthTex = gl.createTexture()
  const bloomFboA = gl.createFramebuffer()
  const bloomTexA = gl.createTexture()
  const bloomFboB = gl.createFramebuffer()
  const bloomTexB = gl.createTexture()
  let fboW = 0, fboH = 0, bloomW = 0, bloomH = 0

  function allocColorTex(tex, w, h, useHdr) {
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, useHdr ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, useHdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  function ensureFbo(w, h) {
    if (w === fboW && h === fboH) return
    fboW = w; fboH = h
    bloomW = Math.max(2, w >> 1); bloomH = Math.max(2, h >> 1)
    let useHdr = hdrSupported
    allocColorTex(sceneTex, w, h, useHdr)
    allocDepthTex(sceneDepthTex, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, sceneDepthTex, 0)
    if (useHdr && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      useHdr = false
      allocColorTex(sceneTex, w, h, false)
    }
    allocColorTex(bloomTexA, bloomW, bloomH, useHdr)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bloomTexA, 0)
    allocColorTex(bloomTexB, bloomW, bloomH, useHdr)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboB)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bloomTexB, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  // Scene & Hero Textures (boot + play PBR maps)
  const flatNrm = createSolidTex(gl, 128, 128, 255)
  const texFelt = createSolidTex(gl, 31, 41, 32)
  const texFeltNrm = createSolidTex(gl, 128, 128, 255)
  const texWood = createSolidTex(gl, 36, 25, 18)
  const texWoodNrm = createSolidTex(gl, 128, 128, 255)
  const texCards = createSolidTex(gl, 180, 160, 128)
  const texWall = createSolidTex(gl, 42, 34, 28)
  const texWallNrm = createSolidTex(gl, 128, 128, 255)
  const texLeather = createSolidTex(gl, 54, 26, 20)
  const texLeatherNrm = createSolidTex(gl, 128, 128, 255)

  loadTex(gl, texFelt, 'boot/felt_albedo.webp', true)
  loadTex(gl, texFeltNrm, 'play/felt_nrm.webp', true)
  loadTex(gl, texWood, 'boot/wood_albedo.webp', true)
  loadTex(gl, texWoodNrm, 'play/wood_nrm.webp', true)
  loadTex(gl, texCards, 'boot/cards_atlas.webp', false)
  loadTex(gl, texWall, 'play/wall_col.webp', true)
  loadTex(gl, texWallNrm, 'play/wall_nrm.webp', true)
  loadTex(gl, texLeather, 'play/leather_col.webp', true)
  loadTex(gl, texLeatherNrm, 'play/leather_nrm.webp', true)

  // Per-hero Meshy PBR textures (loaded on demand from resources/play/)
  const heroTex = {}
  const heroPaths = {
    char_fox: ['play/char_fox_col.webp', 'play/char_fox_nrm.webp', [140, 72, 46]],
    char_bull: ['play/char_bull_col.webp', 'play/char_bull_nrm.webp', [52, 46, 42]],
    char_hound: ['play/char_hound_col.webp', 'play/char_hound_nrm.webp', [68, 78, 60]],
    char_boar: ['play/char_boar_col.webp', 'play/char_boar_nrm.webp', [104, 62, 56]],
    revolver_hero: ['play/revolver_col.webp', 'play/revolver_nrm.webp', [64, 68, 76]],
  }
  for (const [k, [cp, np, fb]] of Object.entries(heroPaths)) {
    const cTex = createSolidTex(gl, fb[0], fb[1], fb[2])
    const nTex = createSolidTex(gl, 128, 128, 255)
    loadTex(gl, cTex, cp, false)
    loadTex(gl, nTex, np, false)
    heroTex[k] = { col: cTex, nrm: nTex }
  }

  // Decode baked v2 meshes (with optional 12-bone joints & skin channels)
  const raw = await inflateRaw(MESH_DATA_B64)
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  let o = 0
  const matCount = dv.getUint16(o, true); o += 2
  const mats = []
  for (let i = 0; i < matCount; i++) {
    mats.push([
      raw[o++] / 255, raw[o++] / 255, raw[o++] / 255,
      raw[o++] / 255, raw[o++] / 255, raw[o++] / 255, raw[o++],
    ])
  }
  const meshCount = dv.getUint16(o, true); o += 2
  const meshes = {}
  const rigs = {}
  for (let m = 0; m < meshCount; m++) {
    const flags = raw[o++]
    const isSkinned = Boolean(flags & 1)
    const f = []
    for (let k = 0; k < 10; k++) { f.push(dv.getFloat32(o, true)); o += 4 }
    const [minX, minY, minZ, sx, sy, sz, minU, minV, su, sv] = f
    const vc = dv.getUint16(o, true); o += 2
    const tc = dv.getUint16(o, true); o += 2
    let joints = null
    if (isSkinned) {
      joints = []
      for (let j = 0; j < 12; j++) {
        joints.push([dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)])
        o += 12
      }
      rigs[MESH_KEYS[m]] = joints
    }
    const chCount = isSkinned ? 11 : 8
    const ch = []
    for (let c = 0; c < chCount; c++) {
      const sl = raw.subarray(o, o + vc); o += vc
      if (c < 7) for (let i = 1; i < vc; i++) sl[i] = (sl[i] + sl[i - 1]) & 255
      ch.push(sl)
    }
    // Interleaved 18 floats = 72 bytes/vert: pos(3), norm(3), uv(2), col(3), pbr(4), skin(3)
    const vbuf = new Float32Array(vc * 18)
    for (let i = 0; i < vc; i++) {
      const b = i * 18
      vbuf[b + 0] = minX + (ch[0][i] / 255) * sx
      vbuf[b + 1] = minY + (ch[1][i] / 255) * sy
      vbuf[b + 2] = minZ + (ch[2][i] / 255) * sz
      let ox = (ch[3][i] / 255) * 2 - 1
      let oy = (ch[4][i] / 255) * 2 - 1
      let nz = 1 - Math.abs(ox) - Math.abs(oy)
      let nx = ox, ny = oy
      if (nz < 0) {
        nx = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1)
        ny = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1)
      }
      const nl = Math.hypot(nx, ny, nz) || 1
      vbuf[b + 3] = nx / nl; vbuf[b + 4] = ny / nl; vbuf[b + 5] = nz / nl
      vbuf[b + 6] = minU + (ch[5][i] / 255) * su
      vbuf[b + 7] = minV + (ch[6][i] / 255) * sv
      const mp = mats[ch[7][i]] || mats[0]
      vbuf[b + 8] = mp[0]; vbuf[b + 9] = mp[1]; vbuf[b + 10] = mp[2]
      vbuf[b + 11] = mp[3]; vbuf[b + 12] = mp[4]; vbuf[b + 13] = mp[5]; vbuf[b + 14] = mp[6]
      vbuf[b + 15] = isSkinned ? ch[8][i] : 0
      vbuf[b + 16] = isSkinned ? ch[9][i] : 0
      vbuf[b + 17] = isSkinned ? ch[10][i] / 255 : 1
    }
    const ibuf = new Uint16Array(tc * 3)
    let prev = 0
    for (let i = 0; i < tc * 3; i++) {
      let zz = 0, shift = 0
      while (true) {
        const byte = raw[o++]
        zz |= (byte & 127) << shift
        if (!(byte & 128)) break
        shift += 7
      }
      prev += (zz & 1) ? -(zz >>> 1) - 1 : (zz >>> 1)
      ibuf[i] = prev
    }
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const vbo = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    gl.bufferData(gl.ARRAY_BUFFER, vbuf, gl.STATIC_DRAW)
    const stride = 72
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12)
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24)
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, stride, 32)
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, stride, 44)
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 3, gl.FLOAT, false, stride, 60)
    const ebo = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ibuf, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    meshes[MESH_KEYS[m]] = { vao, count: ibuf.length, isSkinned }
  }

  const cone = createVolumetricCone(gl)
  const particles = createParticles(gl)
  const bloodBurst = createBloodBurst(gl)
  const postVao = gl.createVertexArray()

  return {
    gl,
    rigs,
    renderFrame(frame) {
      const dpr = Math.min(window.devicePixelRatio || 1, Math.min(canvas.clientWidth, canvas.clientHeight) <= 520 ? 1.5 : 1.75)
      const w = Math.max(2, Math.floor(canvas.clientWidth * dpr))
      const h = Math.max(2, Math.floor(canvas.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ensureFbo(w, h)

      const lightVP = mat4Mul(
        mat4Perspective(1.42, 1.0, 0.32, 6.2),
        mat4LookAt(frame.spotPos, [frame.spotPos[0] + frame.spotDir[0], frame.spotPos[1] + frame.spotDir[1], frame.spotPos[2] + frame.spotDir[2]], [0, 0, -1]),
      )

      // --- PASS 1: Shadow Depth (with live GPU skinning!) ---
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo)
      gl.viewport(0, 0, shadowSize, shadowSize)
      gl.enable(gl.DEPTH_TEST)
      gl.depthMask(true)
      gl.disable(gl.BLEND)
      gl.enable(gl.CULL_FACE)
      gl.cullFace(gl.FRONT)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.useProgram(pShadow)
      gl.uniformMatrix4fv(uS.uLightVP, false, lightVP)
      for (const item of frame.drawList) {
        if (!item.castShadow || item.glass) continue
        const m = meshes[item.mesh]
        if (!m) continue
        gl.uniformMatrix4fv(uS.uModel, false, item.model)
        const sk = Boolean(m.isSkinned && item.bones)
        gl.uniform1f(uS.uSkinned, sk ? 1 : 0)
        if (sk) gl.uniformMatrix4fv(uS.uBones, false, item.bones)
        gl.bindVertexArray(m.vao)
        gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0)
      }

      // --- PASS 2: Main Lit PBR + IBL + Soft Shadows ---
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo)
      gl.viewport(0, 0, w, h)
      gl.cullFace(gl.BACK)
      gl.disable(gl.CULL_FACE)
      gl.clearColor(0.008, 0.012, 0.016, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

      gl.useProgram(pMain)
      const bindT = (unit, t, locU) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(locU, unit) }
      bindT(0, shadowTex, uM.uShadowMap)
      bindT(1, texFelt, uM.uTexFelt)
      bindT(2, texFeltNrm, uM.uTexFeltNrm)
      bindT(3, texWood, uM.uTexWood)
      bindT(4, texWoodNrm, uM.uTexWoodNrm)
      bindT(5, texCards, uM.uTexCards)
      bindT(6, texWall, uM.uTexWall)
      bindT(7, texWallNrm, uM.uTexWallNrm)
      bindT(8, texLeather, uM.uTexLeather)
      bindT(9, texLeatherNrm, uM.uTexLeatherNrm)
      gl.uniform1i(uM.uTexHeroCol, 10)
      gl.uniform1i(uM.uTexHeroNrm, 11)

      gl.uniformMatrix4fv(uM.uVP, false, frame.vp)
      gl.uniformMatrix4fv(uM.uLightVP, false, lightVP)
      gl.uniform3fv(uM.uEye, frame.eye)
      gl.uniform3fv(uM.uSpotPos, frame.spotPos)
      gl.uniform3fv(uM.uSpotDir, frame.spotDir)
      gl.uniform3fv(uM.uSpotCol, frame.spotCol)
      gl.uniform1f(uM.uSpotPower, frame.spotPower)
      gl.uniform3fv(uM.uFlashPos, frame.flashPos)
      gl.uniform1f(uM.uFlashPower, frame.flashPower)
      gl.uniform4fv(uM.uBlood, frame.bloodStains)
      gl.uniform2fv(uM.uBloodDir, frame.bloodDirs)

      for (const item of frame.drawList) {
        if (item.glass) continue
        const m = meshes[item.mesh]
        if (!m) continue
        const ht = heroTex[item.mesh]
        if (ht) {
          gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, ht.col)
          gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D, ht.nrm)
        } else {
          gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D, flatNrm)
        }
        gl.uniformMatrix4fv(uM.uModel, false, item.model)
        const sk = Boolean(m.isSkinned && item.bones)
        gl.uniform1f(uM.uSkinned, sk ? 1 : 0)
        gl.uniformMatrix4fv(uM.uBones, false, sk ? item.bones : IDENTITY_BONES)
        gl.uniform2fv(uM.uCardCell, item.cardCell || [3, 1])
        gl.uniform3fv(uM.uTint, item.tint || [1, 1, 1])
        gl.uniform1f(uM.uTintMix, item.tintMix || 0)
        gl.uniform1f(uM.uEmissiveBoost, item.emissive || 0)
        gl.uniform1f(uM.uNoShadow, item.noShadow ? 1 : 0)
        gl.bindVertexArray(m.vao)
        gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0)
      }

      // --- PASS 3A: Translucent Crystal Whisky Glasses (Alpha Blended) ---
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      gl.depthMask(false)
      gl.useProgram(pGlass)
      gl.uniformMatrix4fv(uG.uVP, false, frame.vp)
      gl.uniform3fv(uG.uEye, frame.eye)
      gl.uniform3fv(uG.uSpotPos, frame.spotPos)
      gl.uniform3fv(uG.uSpotCol, frame.spotCol)
      for (const item of frame.drawList) {
        if (!item.glass) continue
        const m = meshes[item.mesh]
        if (!m) continue
        gl.uniformMatrix4fv(uG.uModel, false, item.model)
        gl.bindVertexArray(m.vao)
        gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0)
      }

      // --- PASS 3B: Subtle Volumetric Spotlight Cone & Curled Smoke/Dust ---
      gl.blendFunc(gl.ONE, gl.ONE)
      gl.useProgram(pCone)
      gl.uniformMatrix4fv(uC.uVP, false, frame.vp)
      gl.uniformMatrix4fv(uC.uModel, false, frame.coneModel)
      gl.uniform3fv(uC.uEye, frame.eye)
      gl.uniform3fv(uC.uBeamCol, frame.spotCol)
      gl.uniform1f(uC.uTime, frame.time)
      gl.uniform1f(uC.uIntensity, frame.beamIntensity)
      gl.bindVertexArray(cone.vao)
      gl.drawElements(gl.TRIANGLES, cone.count, gl.UNSIGNED_SHORT, 0)

      gl.useProgram(pPart)
      gl.uniformMatrix4fv(uPt.uVP, false, frame.vp)
      gl.uniform1f(uPt.uTime, frame.time)
      gl.uniform3fv(uPt.uSpotPos, frame.spotPos)
      gl.uniform3fv(uPt.uSpotDir, frame.spotDir)
      gl.uniform1f(uPt.uDpr, dpr)
      gl.uniform3fv(uPt.uBeamCol, frame.spotCol)
      gl.bindVertexArray(particles.vao)
      gl.drawArrays(gl.POINTS, 0, particles.count)

      // --- PASS 3C: Ballistic 3D Gunshot Blood Splatter Burst ---
      if (frame.bloodAge >= 0 && frame.bloodAge < 1.45) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
        gl.useProgram(pBlood)
        gl.uniformMatrix4fv(uBd.uVP, false, frame.vp)
        gl.uniform3fv(uBd.uOrigin, frame.bloodOrigin)
        gl.uniform3fv(uBd.uDir, frame.bloodDir)
        gl.uniform1f(uBd.uAge, frame.bloodAge)
        gl.uniform1f(uBd.uDpr, dpr)
        gl.bindVertexArray(bloodBurst.vao)
        gl.drawArrays(gl.POINTS, 0, bloodBurst.count)
      }

      // --- PASS 4A/4B: Half-Res Separable HDR Cinema Bloom ---
      gl.disable(gl.DEPTH_TEST)
      gl.disable(gl.BLEND)
      gl.useProgram(pBloom)
      gl.bindVertexArray(postVao)
      gl.viewport(0, 0, bloomW, bloomH)
      gl.uniform2f(uBl.uTexel, 1 / bloomW, 1 / bloomH)

      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboA)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneTex)
      gl.uniform1i(uBl.uTex, 0)
      gl.uniform1i(uBl.uMode, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomFboB)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bloomTexA)
      gl.uniform1i(uBl.uMode, 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      // --- PASS 4C: SSAO + Optical Bokeh DoF + True HDR Bloom + Plan A Cinema Grading ---
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, w, h)
      gl.useProgram(pPost)
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneTex)
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneDepthTex)
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, bloomTexB)
      gl.uniform1i(uPo.uScene, 0)
      gl.uniform1i(uPo.uDepth, 1)
      gl.uniform1i(uPo.uBloom, 2)
      gl.uniform2f(uPo.uRes, w, h)
      gl.uniform1f(uPo.uTime, frame.time)
      gl.uniform1f(uPo.uGrainLevel, frame.grainLevel)
      gl.uniform1f(uPo.uTension, frame.tension)
      gl.uniform1f(uPo.uFlash, frame.screenFlash)
      gl.uniform1f(uPo.uDevil, frame.devilGlow)
      gl.uniform1f(uPo.uBloodScreen, frame.bloodScreen || 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      gl.depthMask(true)
      gl.bindVertexArray(null)
    },
  }
}
