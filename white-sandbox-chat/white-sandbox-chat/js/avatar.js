// 귀여운 2~2.5등신 SD(치비) 미니미 아바타
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { prepareStaticRig } from './rig-static.js';
import { loadVrm, disposeVrm, createVrmAnimator } from './vrm-avatar.js';
import { getFileMeta } from './library.js';
import { avatarModel, avatarUrl, loadModel, fitModel, isCustomId, customAvatarUrl, isSharedId, sharedAvatarUrl } from './assets.js';
import { createPoseState, stepPose, vrmBoneRig, guessBoneRig, mergeFrames } from './posing.js';
import { emoteById, emoteFrame, sitFrame, lieFrame } from './emotes.js';
import { createFacePlane } from './facecam.js';
import { tr } from './i18n.js';

export const AVATAR_COLORS = [
  '#3a3f4d', '#2f3559', '#9b7e6b', '#e2d4c5', '#f3f2f6', '#cfd8e8',
  '#ffb8cc', '#ffd1b3', '#f6e3a4', '#b3e6c9', '#9ed4f8', '#c7bef7',
];
export const EAR_TYPES = [
  { id: 'none', label: tr('없음') }, { id: 'cat', label: tr('고양이') }, { id: 'bunny', label: tr('토끼') },
  { id: 'bear', label: tr('곰') }, { id: 'mouse', label: tr('쥐') }, { id: 'fox', label: tr('여우') },
];
export const ACC_TYPES = [
  { id: 'none', label: tr('없음') }, { id: 'hairpin', label: tr('실핀') }, { id: 'glasses', label: tr('동그란 안경') },
  { id: 'chick', label: tr('병아리') }, { id: 'ribbon', label: tr('리본') }, { id: 'beanie', label: tr('비니') },
  { id: 'sprout', label: tr('새싹') }, { id: 'flower', label: tr('꽃') }, { id: 'cap', label: tr('캡모자') },
];
export const DEFAULT_PROFILE = { nickname: '', color: '#3a3f4d', ears: 'none', acc: 'hairpin', model: 'mini' };

// .glb 캐릭터를 맞출 기준 키(m). 미니미 전체 높이와 비슷하게 맞춰 맵 비율이 어긋나지 않게 해요.
const GLB_TARGET_H = 1.35;

// 점프: 기존(1.525m) 대비 60% 높이(0.915m). 실제 Y 이동은 room.js 의 물리가 담당하고,
// 아바타는 찌그러짐(squash) 연출만 해요. 예전 버전 클라이언트(y 를 보내지 않음)는 legacy 바운스로 보여 줘요.
export const GRAVITY = 16;
export const JUMP_PEAK = 0.915;
export const JUMP_V = Math.sqrt(2 * GRAVITY * JUMP_PEAK);
const NECK_Y = 0.55; // 미니미 고개 회전 중심
const TRACK_STALE_MS = 1200;

const SKIN = 0xfff4ee;
const INK = 0x20212a;
const geoCache = new Map();
function geo(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}

// 부드러운 안티앨리어싱 셀(툰) 셰이딩 램프: 계단 현상 없이 맑은 일러스트 톤 유지
let _toonGrad = null;
function toonGradient() {
  if (_toonGrad) return _toonGrad;
  const n = 64;
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    let r, g, b;
    if (t < 0.36) { r = 226; g = 224; b = 236; }
    else if (t < 0.44) {
      const k = (t - 0.36) / 0.08;
      r = 226 + 22 * k; g = 224 + 23 * k; b = 236 + 16 * k;
    } else if (t < 0.72) { r = 248; g = 247; b = 252; }
    else if (t < 0.8) {
      const k = (t - 0.72) / 0.08;
      r = 248 + 7 * k; g = 247 + 8 * k; b = 252 + 3 * k;
    } else { r = 255; g = 255; b = 255; }
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  _toonGrad = tex;
  return tex;
}

// 고해상도 수채화 볼터치 텍스처 (캐시 공유)
let _blushTex = null;
function blushTexture() {
  if (_blushTex) return _blushTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 64, 14, 128, 64, 118);
  grad.addColorStop(0, 'rgba(252, 158, 184, 0.82)');
  grad.addColorStop(0.58, 'rgba(252, 168, 192, 0.48)');
  grad.addColorStop(1, 'rgba(252, 168, 192, 0)');
  g.save();
  g.translate(128, 64); g.scale(1, 0.52); g.translate(-128, -64);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  g.restore();
  // 레퍼런스 5·6번 감성의 섬세한 빗금 블러시 포인트
  g.strokeStyle = 'rgba(232, 108, 144, 0.42)';
  g.lineWidth = 4;
  g.lineCap = 'round';
  for (const x of [98, 124, 150]) {
    g.beginPath(); g.moveTo(x - 6, 76); g.lineTo(x + 7, 52); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  _blushTex = t;
  return t;
}

// 고해상도 치비 눈동자 텍스처 (큰 무광 버튼아이 감성 유지 + 상단 음영·하단 은은한 광채)
function makeEyeTexture(fillColor, S) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const dark = '#' + fillColor.clone().multiplyScalar(0.68).getHexString();
  const base = '#' + fillColor.getHexString();
  const glow = '#' + fillColor.clone().lerp(new THREE.Color(0xffffff), 0.32).getHexString();
  // 외곽 잉크 링
  g.fillStyle = '#1b1c25';
  g.beginPath(); g.ellipse(128, 128, 118, 124, 0, 0, Math.PI * 2); g.fill();
  // 내부 홍채 세로 그라데이션
  const ig = g.createLinearGradient(0, 28, 0, 228);
  ig.addColorStop(0, dark);
  ig.addColorStop(0.55, base);
  ig.addColorStop(1, glow);
  g.fillStyle = ig;
  g.beginPath(); g.ellipse(128, 130, 96, 102, 0, 0, Math.PI * 2); g.fill();
  // 아래쪽 은은한 반사 초승달 (귀엽고 맑은 인상)
  g.fillStyle = 'rgba(255, 255, 255, 0.16)';
  g.beginPath(); g.ellipse(128, 184, 54, 24, 0, 0, Math.PI * 2); g.fill();
  // 절제된 작은 상단 캐치라이트 (무광 일러스트 감성 유지)
  g.fillStyle = 'rgba(255, 255, 255, 0.52)';
  g.beginPath(); g.ellipse(98, 92, 16, 18, -0.25, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.28)';
  g.beginPath(); g.arc(154, 162, 7, 0, Math.PI * 2); g.fill();
  return S.tex(c);
}

// 고해상도 헤어 엔젤링(천사링) + 잔결 텍스처
function makeHairTexture(hairColor, S) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const base = '#' + hairColor.getHexString();
  const hi = '#' + hairColor.clone().lerp(new THREE.Color(0xffffff), 0.24).getHexString();
  const lo = '#' + hairColor.clone().multiplyScalar(0.88).getHexString();
  const bg = g.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, hi);
  bg.addColorStop(0.35, base);
  bg.addColorStop(1, lo);
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 512);
  // 은은한 세로 머릿결 스트랜드
  for (let i = 0; i < 64; i++) {
    const x = (i / 64) * 512;
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.04)';
    g.fillRect(x, 0, 4, 512);
  }
  // 부드러운 애니메 엔젤링 하이라이트 밴드
  const halo = g.createLinearGradient(0, 145, 0, 225);
  halo.addColorStop(0, 'rgba(255,255,255,0)');
  halo.addColorStop(0.45, 'rgba(255,255,255,0.16)');
  halo.addColorStop(0.55, 'rgba(255,255,255,0.16)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = halo;
  g.fillRect(0, 145, 512, 80);
  return S.tex(c);
}

// 고해상도 오버사이즈 니트/셔츠 원단 질감 텍스처
function makeOutfitTexture(topColor, S) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const hsl = {}; topColor.getHSL(hsl);
  const isLight = hsl.l > 0.65;
  g.fillStyle = '#' + topColor.getHexString();
  g.fillRect(0, 0, 512, 512);
  // 세로 골지 니트 / 코튼 미세 직조
  const step = isLight ? 16 : 12;
  for (let x = 0; x < 512; x += step) {
    g.fillStyle = isLight ? 'rgba(40,42,54,0.028)' : 'rgba(255,255,255,0.032)';
    g.fillRect(x, 0, 2, 512);
    g.fillStyle = isLight ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    g.fillRect(x + 2, 0, 2, 512);
  }
  // 미세 가로 스티치 결
  for (let y = 0; y < 512; y += 14) {
    g.fillStyle = isLight ? 'rgba(0,0,0,0.015)' : 'rgba(255,255,255,0.014)';
    g.fillRect(0, y, 512, 1);
  }
  // 밑단 은은한 음영
  const hem = g.createLinearGradient(0, 420, 0, 512);
  hem.addColorStop(0, 'rgba(0,0,0,0)');
  hem.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = hem;
  g.fillRect(0, 420, 512, 92);
  const t = S.tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });

function shade(hex, f) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * 1.04), Math.max(0, Math.min(1, hsl.l * f)));
  return c;
}
function mixHex(a, b, t) {
  return new THREE.Color(a).lerp(new THREE.Color(b), t);
}

// 헤어 컬러에 어울리는 오버사이즈 니트/셔츠 코디 자동 조합 (레거시 파스텔 컬러도 자연스럽게 대응)
function outfitPalette(hairHex) {
  const hair = new THREE.Color(hairHex || DEFAULT_PROFILE.color);
  const hsl = {};
  hair.getHSL(hsl);
  const lum = 0.2126 * hair.r + 0.7152 * hair.g + 0.0722 * hair.b;
  const warm = hsl.h < 0.16 || hsl.h > 0.85;
  const eyeFill = mixHex(0x282a34, hair, lum > 0.45 ? 0.24 : 0.12);
  // 짙은 차콜·흑발: 산뜻한 화이트 오버사이즈 셔츠 + 다크 타이 (레퍼런스 2번 느낌, 옆머리 대비 극대화)
  if (lum < 0.09 && hsl.s < 0.32) {
    return { hair, top: new THREE.Color(0xf6f4f0), topTrim: new THREE.Color(0xe2dfd9), collar: new THREE.Color(0xffffff), tie: new THREE.Color(0x3a3f4d), pants: new THREE.Color(0x2c2e39), shoe: new THREE.Color(0x23252f), eyeFill };
  }
  // 딥 네이비·어두운 유채색: 슬레이트 가디건 + 화이트 카라 + 라벤더 타이 (레퍼런스 7번)
  if (lum < 0.16) {
    return { hair, top: new THREE.Color(0x464b5d), topTrim: new THREE.Color(0x353949), collar: new THREE.Color(0xfaf8f5), tie: new THREE.Color(0xb8a4dc), pants: new THREE.Color(0x2a2c38), shoe: new THREE.Color(0x22232c), eyeFill };
  }
  // 코코아·브라운: 차콜 오버사이즈 니트 (레퍼런스 8번)
  if (lum < 0.42) {
    return { hair, top: new THREE.Color(0x343640), topTrim: new THREE.Color(0x272932), collar: new THREE.Color(0xfbf9f5), tie: mixHex(hair, 0xffffff, 0.35), pants: new THREE.Color(0x282a33), shoe: new THREE.Color(0x21222b), eyeFill };
  }
  // 밀크티·화이트·파스텔 헤어: 따뜻한 차콜/코코아 니트 + 화이트 카라 + 헤어 컬러 포인트 리본/타이
  const top = warm ? new THREE.Color(0x3d3836) : new THREE.Color(0x333746);
  return {
    hair,
    top,
    topTrim: shade(top, 0.8),
    collar: new THREE.Color(0xfbf9f6),
    tie: mixHex(hair, 0x333746, 0.25),
    pants: new THREE.Color(0x2a2c36),
    shoe: new THREE.Color(0x22232c),
    eyeFill,
  };
}

const sphere = (r, w = 32, h = 24) => geo(`s${r}_${w}_${h}`, () => new THREE.SphereGeometry(r, w, h));
const capsule = (r, l) => geo(`c${r}_${l}`, () => new THREE.CapsuleGeometry(r, l, 10, 18));
const cone = (r, h, s = 20) => geo(`k${r}_${h}_${s}`, () => new THREE.ConeGeometry(r, h, s));
const cyl = (rt, rb, h, s = 24) => geo(`y${rt}_${rb}_${h}_${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
const box = (w, h, d) => geo(`b${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d));

// 볼이 통통하고 턱이 부드러운 고해상도 치비 두상 지오메트리
function chibiHeadGeo() {
  return geo('chibi_head_hq', () => {
    const g = new THREE.SphereGeometry(HEAD_R, 48, 36);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ny = y / HEAD_R; // -1..1
      // 아래 볼쪽을 살짝 넓히고 턱 끝은 둥글게 모아 SD 일러스트 윤곽 완성
      const cheek = ny < 0 ? 1 + 0.085 * Math.sin(-ny * Math.PI) : 1;
      const chin = ny < -0.55 ? 1 - (-ny - 0.55) * 0.16 : 1;
      x *= 1.06 * cheek * chin;
      y *= 0.94;
      z *= 0.94 * (ny < -0.25 ? 0.96 : 1);
      pos.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  });
}

// 끝이 부드럽게 뾰족해지는 앞머리/옆머리 가닥 지오메트리 (뿌리는 돔 안으로 자연스럽게 매립)
function hairStrandGeo(w, h, d, curve = 0.04) {
  return geo(`hs3_${w}_${h}_${d}_${curve}`, () => {
    const g = new THREE.CylinderGeometry(w * 0.42, w * 0.04, h, 12, 14, false);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = 0.5 - y / h; // 0(뿌리) -> 1(끝)
      const bulge = t < 0.25 ? 0.72 + t * 1.12 : Math.sin(t * Math.PI) * 0.55 + (1 - t) * 0.45;
      x *= bulge * 1.18;
      // 뿌리 쪽은 뒤(-z)로 자연스럽게 감겨 정수리 돔 안에 묻히고, 중간~끝만 앞으로 곡선 형성
      const rootTuck = t < 0.28 ? -(0.28 - t) * 0.24 : 0;
      z = z * (d / Math.max(0.01, w)) + Math.sin(t * Math.PI) * curve + rootTuck;
      pos.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  });
}

// 부드럽게 물결치는 풍성한 펌 뒷머리 커튼 (어깨선 기장 · 둥근 스캘럽 물결 밑단 + S컬 웨이브 볼륨)
function permCurtainGeo() {
  return geo('perm_curtain_hq', () => {
    const h = 0.33;
    // Three.js Cylinder: theta=0 -> +Z(앞), theta=PI -> -Z(뒤). 뒤쪽 반원만 감싸고 openEnded=true로 밑단 평면 캡 제거
    const g = new THREE.CylinderGeometry(HEAD_R * 1.03, HEAD_R * 1.16, h, 48, 18, true, Math.PI * 0.48, Math.PI * 1.04);
    g.translate(0, -h / 2, 0); // 루트(y=0) 피벗으로 회전 시 전체 뒷머리가 부드럽게 찰랑임
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = Math.max(0, Math.min(1, -y / h)); // 0(위) -> 1(아래)
      const ang = Math.atan2(x, -z); // 0 = 정중앙 뒤(-Z), ±PI/2 = 양옆
      // 수평 물결 주름(펌 웨이브) + 세로 S컬 볼륨 + 바깥쪽으로 살짝 말리는 C컬 끝단
      const radialWave = 1 + Math.sin(t * Math.PI * 2.1) * 0.085 * t + Math.cos(ang * 5) * 0.055 * t + t * t * 0.09;
      // 뾰족하지 않고 몽글몽글한 웨이브 밑단 (스캘럽)
      const hemScallop = Math.cos(ang * 4.5) * 0.032 * t * t;
      x *= radialWave;
      z *= radialWave;
      y -= hemScallop;
      pos.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  });
}

// 몽글몽글한 S컬/C컬 웨이브 펌 컬(끝이 뾰족하지 않고 둥근 쿠션 펌 가닥)
function permCurlGeo(w, h, d, waveX = 0.03, waveZ = 0.035, flipOut = 0) {
  return geo(`pcurl_hq_${w}_${h}_${d}_${waveX}_${waveZ}_${flipOut}`, () => {
    const g = new THREE.CapsuleGeometry(w * 0.42, Math.max(0.05, h - w * 0.84), 12, 18);
    g.translate(0, -h / 2, 0); // 루트(y=0) 기준
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = Math.max(0, Math.min(1, -y / h));
      // 펌 마디의 푹신한 볼륨감 + 끝은 둥글게 말려 올라가는 C컬
      const puff = 0.88 + 0.18 * Math.sin(t * Math.PI * 2.0);
      const sx = x * puff * 1.1;
      const sz = z * (d / Math.max(0.01, w)) * puff;
      const curlX = Math.sin(t * Math.PI * 1.9) * waveX * Math.pow(t, 0.75) + t * t * flipOut;
      const curlZ = -Math.sin(t * Math.PI * 1.8) * waveZ * Math.pow(t, 0.8) - t * t * 0.035;
      pos.setXYZ(i, sx + curlX, y, sz + curlZ);
    }
    g.computeVertexNormals();
    return g;
  });
}

// 바보털(아호게) 곡선 지오메트리
function ahogeGeo() {
  return geo('ahoge_hq', () => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.04, 0.11, 0.01),
      new THREE.Vector3(0.11, 0.075, 0.025),
    );
    const g = new THREE.TubeGeometry(curve, 20, 0.017, 10, false);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = Math.min(1, Math.max(0, x / 0.11));
      const p = curve.getPoint(t);
      const taper = 1 - t * 0.72;
      pos.setXYZ(i, p.x + (x - p.x) * taper, p.y + (y - p.y) * taper, p.z + (z - p.z) * taper);
    }
    g.computeVertexNormals();
    return g;
  });
}

// 머리 중심 높이 / 반지름 (머리가 전체의 절반 가까이 → 2~2.5등신)
const HEAD_Y = 0.85;
const HEAD_R = 0.33;

// 빌드 단위 재질·텍스처 추적기 (프로필 변경/해제 시 누수 방지)
function makeStyleKit() {
  const ownMats = [];
  const ownTexs = [];
  const track = (m) => { ownMats.push(m); return m; };
  const tex = (canvas) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    ownTexs.push(t);
    return t;
  };
  const toon = (color, opts = {}) => track(new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), ...opts }));
  const basic = (color, opts = {}) => track(new THREE.MeshBasicMaterial({ color, ...opts }));
  const std = (color, opts = {}) => track(new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0, ...opts }));

  // 본체 + 잉크 외곽선(BackSide) 쌍 생성 (셀 셰이딩 아바타는 self-shadow 밴딩 방지를 위해 receiveShadow=false)
  function part(parent, g, m, x = 0, y = 0, z = 0, o = {}) {
    const { sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, pad = 0.013, cast = true } = o;
    const obj = new THREE.Mesh(g, m);
    obj.position.set(x, y, z);
    obj.scale.set(sx, sy, sz);
    obj.rotation.set(rx, ry, rz);
    obj.castShadow = cast;
    obj.receiveShadow = false;
    parent.add(obj);
    if (pad > 0) {
      g.computeBoundingBox();
      const bb = g.boundingBox;
      const bw = Math.max(0.04, (bb.max.x - bb.min.x) * Math.abs(sx));
      const bh = Math.max(0.04, (bb.max.y - bb.min.y) * Math.abs(sy));
      const bd = Math.max(0.04, (bb.max.z - bb.min.z) * Math.abs(sz));
      const ol = new THREE.Mesh(g, OUTLINE_MAT);
      ol.scale.set(1 + (pad * 2) / bw, 1 + (pad * 2) / bh, 1 + (pad * 2) / bd);
      ol.castShadow = false;
      ol.receiveShadow = false;
      obj.add(ol);
    }
    return obj;
  }

  return {
    toon, basic, std, tex, part,
    dispose() {
      ownMats.forEach((m) => m.dispose()); ownMats.length = 0;
      ownTexs.forEach((t) => t.dispose()); ownTexs.length = 0;
    },
  };
}

function buildHair(head, pal, S) {
  const hairTex = makeHairTexture(pal.hair, S);
  const hairCrownM = S.toon(0xffffff, { map: hairTex });
  const hairM = S.toon(pal.hair);
  const hairBackM = S.toon(shade(pal.hair, 0.94));
  const hairDeepM = S.toon(shade(pal.hair, 0.89));

  // 1) 볼륨감 있는 고해상도 정수리 + 은은한 엔젤링 헤어 돔
  const crownGeo = geo('hair_crown_hq', () => new THREE.SphereGeometry(HEAD_R + 0.038, 48, 28, 0, Math.PI * 2, 0, Math.PI * 0.57));
  S.part(head, crownGeo, hairCrownM, 0, HEAD_Y + 0.022, -0.014, { sx: 1.07, sy: 1.0, sz: 1.02, rx: -0.14, pad: 0.015 });

  // 2) 뒤통수 하단 숏 캡 (오직 뒤쪽 -Z 반원만 감싸 얼굴은 절대 가리지 않음 · Sphere phi=1.5*PI 가 -Z)
  const napeGeo = geo('hair_nape_hq', () => new THREE.SphereGeometry(HEAD_R + 0.032, 36, 20, Math.PI * 1.02, Math.PI * 0.96, Math.PI * 0.36, Math.PI * 0.4));
  S.part(head, napeGeo, hairBackM, 0, HEAD_Y + 0.008, -0.015, { sx: 1.05, sy: 0.96, sz: 1.01, pad: 0.014 });

  // 3) 어깨선 기장의 풍성하고 몽글몽글한 웨이브 펌 뒷머리 (등·의상·팔다리가 귀엽게 드러나며 동적으로 찰랑임)
  const backHair = new THREE.Group();
  backHair.position.set(0, HEAD_Y - 0.03, -0.035);
  const curtainM = S.toon(shade(pal.hair, 0.94), { side: THREE.DoubleSide });
  S.part(backHair, permCurtainGeo(), curtainM, 0, 0, 0, { sx: 1.02, sy: 1, sz: 0.95, pad: 0.014 });
  head.add(backHair);

  // 웨이브 펌의 입체적인 S컬/C컬 볼륨 레이어 (뭉쳐서 부드럽게 흔들리는 쿠션 컬 5다발)
  const permSpecs = [
    // 양옆 바깥쪽으로 귀엽게 말리는 C컬 사이드 웨이브 (앞모습에서도 살짝 보이는 포인트!)
    { x: -0.305, y: HEAD_Y - 0.075, z: -0.075, w: 0.16, h: 0.28, d: 0.12, wx: -0.024, wz: 0.026, flip: -0.06, rx: 0.08, ry: -0.45, rz: -0.08, m: hairM, p: 0.0 },
    { x: 0.305, y: HEAD_Y - 0.075, z: -0.075, w: 0.16, h: 0.28, d: 0.12, wx: 0.024, wz: 0.026, flip: 0.06, rx: 0.08, ry: 0.45, rz: 0.08, m: hairM, p: 1.1 },
    // 뒤쪽 좌우 풍성한 S컬 펌 다발
    { x: -0.175, y: HEAD_Y - 0.085, z: -0.235, w: 0.21, h: 0.305, d: 0.145, wx: -0.032, wz: 0.034, flip: -0.032, rx: 0.14, ry: -0.22, rz: -0.04, m: hairBackM, p: 2.2 },
    { x: 0.175, y: HEAD_Y - 0.085, z: -0.235, w: 0.21, h: 0.305, d: 0.145, wx: 0.032, wz: 0.034, flip: 0.032, rx: 0.14, ry: 0.22, rz: 0.04, m: hairBackM, p: 3.3 },
    // 중앙 푹신한 메인 웨이브 컬
    { x: 0.0, y: HEAD_Y - 0.09, z: -0.285, w: 0.225, h: 0.315, d: 0.15, wx: 0.028, wz: 0.038, flip: 0.0, rx: 0.16, ry: 0, rz: 0, m: hairDeepM, p: 4.4 },
  ];
  const permLocks = permSpecs.map((sp) => {
    const piv = new THREE.Group();
    piv.position.set(sp.x, sp.y, sp.z);
    piv.rotation.set(sp.rx, sp.ry, sp.rz);
    S.part(piv, permCurlGeo(sp.w, sp.h, sp.d, sp.wx, sp.wz, sp.flip), sp.m, 0, 0, 0, { pad: 0.013 });
    head.add(piv);
    return { g: piv, baseRx: sp.rx, baseRz: sp.rz, phaseOff: sp.p };
  });

  // 4) 레이어드 앞머리 (5가닥): 뿌리는 돔 안에 매끈하게 숨고 끝부분만 V자 시스루 뱅으로 눈 위를 덮음
  const bangs = [
    { x: 0.0, y: HEAD_Y + 0.078, z: 0.285, w: 0.135, h: 0.21, d: 0.046, rx: -0.22, ry: 0, rz: 0.05 },
    { x: -0.115, y: HEAD_Y + 0.082, z: 0.265, w: 0.13, h: 0.205, d: 0.044, rx: -0.22, ry: -0.32, rz: 0.12 },
    { x: 0.115, y: HEAD_Y + 0.082, z: 0.265, w: 0.13, h: 0.205, d: 0.044, rx: -0.22, ry: 0.32, rz: -0.12 },
    { x: -0.22, y: HEAD_Y + 0.072, z: 0.215, w: 0.125, h: 0.24, d: 0.044, rx: -0.18, ry: -0.66, rz: 0.15 },
    { x: 0.22, y: HEAD_Y + 0.072, z: 0.215, w: 0.125, h: 0.24, d: 0.044, rx: -0.18, ry: 0.66, rz: -0.15 },
  ];
  for (const b of bangs) {
    S.part(head, hairStrandGeo(b.w, b.h, b.d, 0.026), hairM, b.x, b.y, b.z, { rx: b.rx, ry: b.ry, rz: b.rz, pad: 0.009 });
  }

  // 5) 얼굴선을 감싸는 옆머리 2가닥 (끝이 부드럽게 감기는 웨이브 톤)
  for (const s of [-1, 1]) {
    S.part(head, hairStrandGeo(0.115, 0.42, 0.06, 0.028), hairM, s * 0.312, HEAD_Y - 0.105, 0.138, {
      rx: 0.06, ry: s * 0.4, rz: s * -0.05, pad: 0.012,
    });
  }

  // 6) 정수리 바보털(아호게)
  const ahoge = new THREE.Group();
  ahoge.position.set(0.01, HEAD_Y + HEAD_R + 0.032, 0.01);
  S.part(ahoge, ahogeGeo(), hairM, 0, 0, 0, { pad: 0.008 });
  head.add(ahoge);
  return { ahoge, backHair, permLocks };
}

function buildEars(type, pal, S) {
  const g = new THREE.Group();
  const c = S.toon(pal.hair);
  const inner = S.toon(mixHex(pal.hair, 0x262630, 0.45));
  const pinkIn = S.toon(0xf8bfd0);
  if (type === 'cat' || type === 'fox') {
    const h = type === 'fox' ? 0.28 : 0.23;
    const r = type === 'fox' ? 0.12 : 0.135;
    for (const s of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(s * 0.225, HEAD_Y + 0.345, 0.02);
      ear.rotation.set(0.08, s * -0.14, s * -0.34);
      S.part(ear, cone(r, h, 4), c, 0, 0, 0, { ry: Math.PI / 4, sz: 0.54, pad: 0.015 });
      S.part(ear, cone(r * 0.56, h * 0.64, 4), type === 'cat' ? inner : pinkIn, 0, -0.018, 0.03, { ry: Math.PI / 4, sz: 0.34, pad: 0, cast: false });
      if (type === 'fox') {
        S.part(ear, cone(r * 0.42, h * 0.32, 4), S.toon(0xffffff), 0, h * 0.34, 0, { ry: Math.PI / 4, sz: 0.54, pad: 0.01 });
      }
      g.add(ear);
    }
  } else if (type === 'bunny') {
    for (const s of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(s * 0.14, HEAD_Y + 0.48, -0.01);
      ear.rotation.z = s * -0.18;
      S.part(ear, capsule(0.064, 0.25), c, 0, 0, 0, { sz: 0.55, pad: 0.014 });
      S.part(ear, capsule(0.034, 0.19), pinkIn, 0, 0, 0.028, { sz: 0.35, pad: 0, cast: false });
      g.add(ear);
    }
  } else if (type === 'bear') {
    for (const s of [-1, 1]) {
      S.part(g, sphere(0.11, 18, 14), c, s * 0.26, HEAD_Y + 0.31, 0, { sz: 0.55, pad: 0.014 });
      S.part(g, sphere(0.058, 14, 10), pinkIn, s * 0.26, HEAD_Y + 0.31, 0.036, { sz: 0.35, pad: 0, cast: false });
    }
  } else if (type === 'mouse') {
    for (const s of [-1, 1]) {
      S.part(g, sphere(0.15, 20, 14), c, s * 0.31, HEAD_Y + 0.29, -0.02, { sz: 0.32, pad: 0.014 });
      S.part(g, sphere(0.09, 16, 10), pinkIn, s * 0.31, HEAD_Y + 0.29, 0.016, { sz: 0.25, pad: 0, cast: false });
    }
  }
  return g;
}

function buildAccessory(type, pal, S) {
  const g = new THREE.Group();
  if (type === 'hairpin') {
    // 레퍼런스 시그니처: 오른쪽 옆머리 위 두 줄 화이트 실핀 (앞에서 또렷하게 보임)
    const clip = S.toon(0xffffff);
    const holder = new THREE.Group();
    holder.position.set(0.285, HEAD_Y + 0.055, 0.235);
    holder.rotation.set(-0.08, 0.56, 0.22);
    S.part(holder, box(0.125, 0.024, 0.02), clip, 0, 0.023, 0, { pad: 0.008 });
    S.part(holder, box(0.125, 0.024, 0.02), clip, 0, -0.023, 0, { pad: 0.008 });
    g.add(holder);
  } else if (type === 'glasses') {
    // 레퍼런스 시그니처: 얇은 동그란 안경 + 은은한 파스텔 틴트 렌즈
    const frameM = S.basic(INK);
    const lensM = S.basic(0xaed3f8, { transparent: true, opacity: 0.3, depthWrite: false });
    const rimGeo = geo('glass_rim2', () => new THREE.TorusGeometry(0.092, 0.0068, 8, 28));
    const lensGeo = geo('glass_lens', () => new THREE.CircleGeometry(0.088, 24));
    const y = HEAD_Y - 0.048, z = 0.325;
    for (const s of [-1, 1]) {
      const side = new THREE.Group();
      side.position.set(s * 0.118, y, z);
      side.rotation.y = s * 0.14;
      S.part(side, rimGeo, frameM, 0, 0, 0, { pad: 0, cast: false });
      const lens = new THREE.Mesh(lensGeo, lensM);
      lens.position.z = -0.002;
      side.add(lens);
      g.add(side);
      // 안경다리
      S.part(g, box(0.009, 0.009, 0.19), frameM, s * 0.215, y + 0.01, z - 0.095, { pad: 0, cast: false });
    }
    // 코받침 브릿지
    S.part(g, box(0.058, 0.009, 0.009), frameM, 0, y + 0.01, z + 0.008, { pad: 0, cast: false });
  } else if (type === 'chick') {
    // 레퍼런스 1번 시그니처: 왼쪽 머리 위 동글동글한 노란 병아리
    const chick = new THREE.Group();
    chick.position.set(-0.23, HEAD_Y + 0.32, 0.155);
    chick.rotation.set(0.04, 0.28, 0.22);
    const yellow = S.toon(0xfff1a6);
    S.part(chick, sphere(0.102, 18, 14), yellow, 0, 0, 0, { sx: 1.08, sy: 0.94, sz: 0.96, pad: 0.013 });
    S.part(chick, cone(0.025, 0.044, 6), S.toon(0xffb454), 0, -0.006, 0.106, { rx: Math.PI / 2, pad: 0.006 });
    S.part(chick, sphere(0.013, 8, 6), S.basic(INK), -0.038, 0.018, 0.088, { pad: 0, cast: false });
    S.part(chick, sphere(0.013, 8, 6), S.basic(INK), 0.038, 0.018, 0.088, { pad: 0, cast: false });
    S.part(chick, sphere(0.035, 10, 8), yellow, -0.092, -0.01, 0.0, { sx: 0.55, sy: 0.85, sz: 1.1, rz: 0.3, pad: 0.008 });
    g.add(chick);
  } else if (type === 'ribbon') {
    const red = S.toon(0xf57c9c);
    const x = -0.23, y = HEAD_Y + 0.28, z = 0.19;
    const rib = new THREE.Group();
    rib.position.set(x, y, z);
    rib.rotation.set(0.05, -0.3, 0.3);
    for (const s of [-1, 1]) {
      S.part(rib, cone(0.062, 0.115, 10), red, s * 0.06, 0, 0, { rz: s * Math.PI / 2, sz: 0.55, pad: 0.01 });
    }
    S.part(rib, sphere(0.035, 12, 8), red, 0, 0, 0.01, { pad: 0.009 });
    g.add(rib);
  } else if (type === 'beanie') {
    const knit = S.toon(shade(pal.top, 1.15));
    const hatGeo = geo('beanie2', () => new THREE.SphereGeometry(HEAD_R + 0.052, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2.25));
    S.part(g, hatGeo, knit, 0, HEAD_Y + 0.04, -0.01, { rx: -0.14, pad: 0.015 });
    S.part(g, geo('brim2', () => new THREE.TorusGeometry(HEAD_R + 0.015, 0.046, 10, 32)), S.toon(0xf8f7f4), 0, HEAD_Y + 0.14, -0.02, { rx: Math.PI / 2 - 0.14, pad: 0.012 });
    S.part(g, sphere(0.072, 16, 12), S.toon(0xf8f7f4), 0, HEAD_Y + HEAD_R + 0.1, -0.04, { pad: 0.012 });
  } else if (type === 'sprout') {
    const green = S.toon(0x82cf7a);
    S.part(g, cyl(0.012, 0.016, 0.13, 6), green, 0, HEAD_Y + HEAD_R + 0.09, 0, { pad: 0.007 });
    for (const s of [-1, 1]) {
      S.part(g, sphere(0.058, 14, 10), green, s * 0.058, HEAD_Y + HEAD_R + 0.16, 0, { sx: 1.3, sy: 0.48, sz: 0.8, rz: s * 0.4, pad: 0.009 });
    }
  } else if (type === 'flower') {
    const petal = S.toon(0xffe685), center = S.toon(0xffa452);
    const fl = new THREE.Group();
    fl.position.set(0.23, HEAD_Y + 0.27, 0.21);
    fl.rotation.set(-0.1, 0.35, -0.2);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      S.part(fl, sphere(0.038, 12, 8), petal, Math.cos(a) * 0.048, Math.sin(a) * 0.048, 0, { sz: 0.48, pad: 0.008 });
    }
    S.part(fl, sphere(0.032, 12, 8), center, 0, 0, 0.012, { pad: 0.007 });
    g.add(fl);
  } else if (type === 'cap') {
    const c = S.toon(pal.top);
    S.part(g, geo('cap2', () => new THREE.SphereGeometry(HEAD_R + 0.048, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2.55)), c, 0, HEAD_Y + 0.06, -0.01, { pad: 0.014 });
    S.part(g, geo('capbrim2', () => new THREE.CylinderGeometry(0.21, 0.21, 0.03, 24, 1, false, -Math.PI / 2, Math.PI)), c, 0, HEAD_Y + 0.17, 0.21, { rx: 0.14, pad: 0.01 });
    S.part(g, sphere(0.028, 10, 8), S.toon(0xffffff), 0, HEAD_Y + HEAD_R + 0.07, 0, { pad: 0.007 });
  }
  return g;
}

const CROWN_STYLE = {
  host: { color: 0xffcf3f, emissive: 0x6b4a00, gem: 0xff4f7b },
  mod: { color: 0x3d82ff, emissive: 0x0a2a78, gem: 0xdff0ff },
};
function buildCrown(kind = 'host') {
  const g = new THREE.Group();
  const st = CROWN_STYLE[kind];
  const gold = new THREE.MeshStandardMaterial({ color: st.color, metalness: 0.65, roughness: 0.28, emissive: st.emissive, emissiveIntensity: 0.3 });
  const band = new THREE.Mesh(geo('crownband', () => new THREE.CylinderGeometry(0.11, 0.1, 0.07, 20, 1, true)), gold);
  band.material.side = THREE.DoubleSide;
  g.add(band);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const p = new THREE.Mesh(cone(0.028, 0.08, 6), gold);
    p.position.set(Math.cos(a) * 0.1, 0.07, Math.sin(a) * 0.1);
    g.add(p);
    const ball = new THREE.Mesh(sphere(0.016, 8, 6), gold);
    ball.position.set(Math.cos(a) * 0.1, 0.115, Math.sin(a) * 0.1);
    g.add(ball);
  }
  const gem = new THREE.Mesh(geo('gem', () => new THREE.OctahedronGeometry(0.03)), new THREE.MeshStandardMaterial({ color: st.gem, roughness: 0.15, metalness: 0.2 }));
  gem.position.set(0, 0.01, 0.105);
  g.add(gem);
  g.position.set(0.04, HEAD_Y + HEAD_R + 0.1, -0.02);
  g.rotation.z = -0.18;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export function createAvatar(profile = DEFAULT_PROFILE) {
  const root = new THREE.Group(); // 바닥 위치 · 회전
  const bob = new THREE.Group(); // 통통 튀는 몸
  root.add(bob);

  const parts = {};
  let curProfile = null;
  let styleKit = null;

  // 말할 때 바닥 펄스 링
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x35d08a, transparent: true, opacity: 0, depthWrite: false });
  const ringGeo = geo('ring', () => new THREE.RingGeometry(0.36, 0.43, 40).rotateX(-Math.PI / 2));
  const rings = [0, 1].map(() => {
    const r = new THREE.Mesh(ringGeo, ringMat.clone());
    r.position.y = 0.02;
    r.renderOrder = 2;
    root.add(r);
    return r;
  });
  // 동그란 접지 그림자 보조 (부드러운 느낌)
  const blob = new THREE.Mesh(geo('blob', () => new THREE.CircleGeometry(0.3, 24).rotateX(-Math.PI / 2)),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.08, depthWrite: false }));
  blob.position.y = 0.011;
  root.add(blob);

  // 방장 = 금색 왕관, 모더레이터 = 파란 왕관
  const crowns = { host: buildCrown('host'), mod: buildCrown('mod') };
  const crownList = Object.values(crowns);
  crownList.forEach((c) => { c.visible = false; });
  const crownMiniPos = crowns.host.position.clone();

  // .glb 모델 상태
  const glbRoot = new THREE.Group(); // 점프/뒤뚱 모션을 적용하는 컨테이너
  root.add(glbRoot);
  let glb = null; // { holder, model, mixer, idle, walk, cur, height, radius, bones, hipsY }
  let curModelId = null, modelToken = 0, modelState = 'mini';
  let ringBase = 1;
  const api = {};

  // 포즈(트래킹 · 이모트 · 앉기) / 얼굴 카메라 평면
  const pose = createPoseState();
  const face = createFacePlane();
  let trackFrame = null, trackAt = 0;
  let emote = null; // { id, t }
  let seat = null; // 'sit' | 'lie' | null
  const fx = { bounce: 0, sway: 0, spin: 0 };
  const setModelState = (st) => { modelState = st; api.onModelState?.(st); };

  function build(p) {
    while (bob.children.length) bob.remove(bob.children[0]);
    styleKit?.dispose();
    const S = styleKit = makeStyleKit();
    const pal = outfitPalette(p.color || DEFAULT_PROFILE.color);
    const skinM = S.toon(SKIN);
    const topM = S.toon(0xffffff, { map: makeOutfitTexture(pal.top, S) });
    const trimM = S.toon(pal.topTrim);
    const collarM = S.toon(pal.collar);
    const tieM = S.toon(pal.tie);
    const pantsM = S.toon(pal.pants);
    const shoeM = S.toon(pal.shoe);
    const sockM = S.toon(0xfaf8f5);
    const btnM = S.toon(mixHex(pal.top, 0xffffff, 0.45));

    // 다리 (엉덩이 피벗): 슬림한 치비 다리 + 흰 양말 + 스트랩 디테일 로퍼
    parts.legs = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.088, 0.22, 0);
      S.part(pivot, capsule(0.044, 0.085), pantsM, 0, -0.095, 0, { pad: 0.011 });
      S.part(pivot, cyl(0.042, 0.044, 0.04, 18), sockM, 0, -0.155, 0, { pad: 0.007 });
      S.part(pivot, sphere(0.062, 24, 18), shoeM, 0, -0.185, 0.025, { sx: 0.96, sy: 0.56, sz: 1.32, pad: 0.011 });
      S.part(pivot, box(0.072, 0.014, 0.024), trimM, 0, -0.165, 0.045, { pad: 0.004, cast: false });
      bob.add(pivot);
      return pivot;
    });

    // 몸통: 레퍼런스 특유의 좁은 어깨 + 아래로 퍼지는 오버사이즈 니트/셔츠 실루엣
    S.part(bob, cyl(0.138, 0.215, 0.32, 36), topM, 0, 0.37, 0, { sx: 1.02, sy: 1, sz: 0.82, pad: 0.014 });
    S.part(bob, sphere(0.145, 28, 20), topM, 0, 0.495, 0, { sx: 1.04, sy: 0.52, sz: 0.82, pad: 0.013 });
    // 밑단 시보리 + 셔츠 자락 느낌
    S.part(bob, cyl(0.212, 0.218, 0.048, 36), trimM, 0, 0.215, 0, { sx: 1.02, sy: 1, sz: 0.82, pad: 0.01 });

    // 카라 & 작은 리본/타이 + 앞단추 2개 디테일
    S.part(bob, cyl(0.078, 0.095, 0.055, 24), collarM, 0, 0.54, 0.005, { sz: 0.9, pad: 0.009 });
    for (const s of [-1, 1]) {
      S.part(bob, box(0.075, 0.062, 0.024), collarM, s * 0.052, 0.515, 0.12, { rx: -0.25, ry: s * 0.28, rz: s * -0.42, pad: 0.007 });
    }
    S.part(bob, box(0.036, 0.088, 0.022), tieM, 0, 0.455, 0.142, { rx: -0.18, pad: 0.006 });
    S.part(bob, sphere(0.022, 12, 10), tieM, 0, 0.5, 0.135, { sx: 1.15, sy: 0.85, sz: 0.7, pad: 0.005, cast: false });
    for (const [yBtn, zBtn] of [[0.36, 0.156], [0.29, 0.168]]) {
      S.part(bob, sphere(0.011, 10, 8), btnM, 0, yBtn, zBtn, { sz: 0.45, pad: 0.004, cast: false });
    }

    // 갸냘픈 치비 목
    S.part(bob, cyl(0.048, 0.054, 0.11, 20), skinM, 0, 0.565, 0, { pad: 0.009 });

    // 팔 (어깨 피벗): 소매 끝이 넓어지는 오버사이즈 모에소매 + 쪼끄만 손
    parts.arms = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.17, 0.495, 0);
      const sleeve = S.part(pivot, cyl(0.046, 0.068, 0.195, 22), topM, s * 0.04, -0.092, 0, { rz: s * 0.34, pad: 0.012 });
      S.part(sleeve, cyl(0.069, 0.071, 0.032, 22), trimM, 0, -0.092, 0, { pad: 0.007 });
      S.part(pivot, sphere(0.044, 20, 14), skinM, s * 0.08, -0.182, 0.008, { pad: 0.01 });
      bob.add(pivot);
      return pivot;
    });

    // 머리 그룹
    const head = new THREE.Group();
    parts.head = head;

    // 둥글고 볼살이 귀여운 고해상도 치비 두상 + 깔끔한 G펜 잉크 외곽선
    S.part(head, chibiHeadGeo(), skinM, 0, HEAD_Y, 0, { pad: 0.015 });
    // 양옆 작은 귀 (옆머리 사이로 살짝 보임)
    for (const s of [-1, 1]) {
      S.part(head, sphere(0.056, 20, 14), skinM, s * 0.33, HEAD_Y - 0.045, -0.02, { sx: 0.72, sy: 0.96, sz: 0.52, pad: 0.01 });
    }

    // 고해상도 페인팅 치비 눈동자 (레퍼런스의 크고 동그란 무광 감성 + 은은한 홍채 광채 + 섬세한 눈꼬리 속눈썹)
    const eyeTex = makeEyeTexture(pal.eyeFill, S);
    const eyeDiscGeo = geo('eye_disc_hq', () => new THREE.CircleGeometry(0.068, 36));
    const eyeMat = S.basic(0xffffff, { map: eyeTex, transparent: true });
    const lashMat = S.basic(INK);
    parts.eyes = [-1, 1].map((s) => {
      const eg = new THREE.Group();
      eg.position.set(s * 0.118, HEAD_Y - 0.048, 0.296);
      eg.rotation.y = s * 0.2;
      const disc = new THREE.Mesh(eyeDiscGeo, eyeMat);
      disc.scale.set(0.95, 1.07, 1);
      eg.add(disc);
      // 바깥쪽 위 작은 속눈썹 포인트
      const lash = new THREE.Mesh(box(0.026, 0.008, 0.006), lashMat);
      lash.position.set(s * 0.056, 0.042, 0.002);
      lash.rotation.z = s * 0.32;
      eg.add(lash);
      head.add(eg);
      return eg;
    });

    // 고해상도 수채화 그라데이션 + 빗금 핑크 볼터치
    const blushGeo = geo('blush_plane', () => new THREE.PlaneGeometry(0.135, 0.068));
    const blushM = S.basic(0xffffff, { map: blushTexture(), transparent: true, depthWrite: false });
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(blushGeo, blushM);
      c.position.set(s * 0.202, HEAD_Y - 0.115, 0.268);
      c.rotation.y = s * 0.44;
      c.renderOrder = 1;
      head.add(c);
    }

    // 아주 작고 미니멀한 점/타원 입 (말할 때 귀엽게 동그랗게 열림)
    const mouth = new THREE.Mesh(sphere(0.015, 16, 12), S.basic(0x28242c));
    mouth.position.set(0, HEAD_Y - 0.135, 0.303);
    mouth.scale.set(1.3, 0.72, 0.45);
    head.add(mouth);
    parts.mouth = mouth;

    // 레이어드 앞머리 · 옆머리 · 웨이브 펌 뒷머리 · 바보털
    const hair = buildHair(head, pal, S);
    parts.ahoge = hair.ahoge;
    parts.backHair = hair.backHair;
    parts.permLocks = hair.permLocks;

    // 동물 귀 & 장식
    head.add(buildEars(p.ears, pal, S));
    head.add(buildAccessory(p.acc, pal, S));

    // 목 위치를 중심으로 고개를 돌릴 수 있게 피벗으로 감싸요 (트래킹 · 끄덕이기)
    const headPivot = new THREE.Group();
    headPivot.position.y = NECK_Y;
    head.position.y = -NECK_Y;
    headPivot.add(head);
    parts.headPivot = headPivot;
    bob.add(headPivot);
    if (!glb) { attachCrownMini(); attachFaceMini(); }
  }

  function attachFaceMini() {
    parts.head.add(face.group);
    face.group.position.set(0, HEAD_Y - 0.01, HEAD_R + 0.05);
    face.group.quaternion.identity();
    face.group.scale.setScalar(0.5);
  }
  function attachFaceGlb() {
    glbRoot.add(face.group);
    face.group.scale.setScalar(Math.max(0.28, Math.min(0.55, glb.height * 0.27)));
    placeFaceGlb();
  }
  const _fp = new THREE.Vector3(), _fq = new THREE.Quaternion(), _fo = new THREE.Vector3();
  // .glb · .vrm: 머리 뼈가 있으면 그 위치·회전을 따라가고, 없으면 키 기준으로 놓아요
  function placeFaceGlb() {
    if (!glb || face.group.parent !== glbRoot) return;
    const h = glb.height;
    if (glb.bones?.headFrame(_fp, _fq)) {
      _fo.set(0, h * 0.06, h * 0.09).applyQuaternion(_fq);
      face.group.position.copy(_fp).add(_fo);
      face.group.quaternion.copy(_fq);
    } else {
      face.group.position.set(0, h * 0.84, Math.max(0.12, glb.radius * 0.6) + 0.06);
      face.group.quaternion.copy(pose.w.head > 0.01 ? _fq.identity().slerp(pose.q.head, pose.w.head) : _fq.identity());
    }
  }

  function attachCrownMini() {
    for (const c of crownList) {
      parts.head.add(c);
      c.position.copy(crownMiniPos);
      c.scale.setScalar(1);
    }
  }
  function attachCrownGlb() {
    for (const c of crownList) {
      glbRoot.add(c);
      c.position.set(0, glb.height + 0.02, 0);
      c.scale.setScalar(Math.max(0.75, Math.min(1.1, glb.radius / 0.5)));
    }
  }

  function clearGlb() {
    if (!glb) return;
    glb.mixer?.stopAllAction();
    glb.mixer?.uncacheRoot(glb.model);
    glbRoot.remove(glb.holder);
    if (glb.vrm) disposeVrm(glb.vrm).catch(() => {}); // VRM 은 아바타마다 따로 읽어서 직접 정리
    glb = null;
  }

  // 외부 .glb 로딩: 성공하면 교체, 실패하면 미니미 유지(폴백)
  // 엉덩이 높이(앉을 때 몸을 내리는 정도)
  function hipsHeight(node, holder) {
    if (!node) return 0;
    holder.updateMatrixWorld(true);
    return Math.max(0, holder.worldToLocal(node.getWorldPosition(new THREE.Vector3())).y);
  }

  async function loadGlb(id, fmtHint) {
    const token = ++modelToken;
    const custom = isCustomId(id);
    const shared = isSharedId(id);
    const info = custom || shared ? { custom: true } : avatarModel(id);
    if (!custom && !shared && (info.builtin || !info.file)) { showMini(); return; }
    setModelState('loading');
    try {
      let url, isVrm = false;
      if (shared) {
        // 공유 저장소: 주인 uid + 파일 id 로만 주소를 만들어요 (임의 URL 은 받지 않아요)
        const r = await sharedAvatarUrl(api.owner, id, fmtHint);
        if (!r) throw new Error(tr('공유 아바타를 불러올 수 없어요'));
        url = r.url; isVrm = r.fmt === 'vrm';
      } else {
        url = custom ? await customAvatarUrl(id) : avatarUrl(info);
        if (custom) isVrm = (await getFileMeta(id))?.fmt === 'vrm';
      }
      if (!url) throw new Error(tr('내 파일을 찾을 수 없어요 (이 기기에 저장된 파일만 보여요)'));
      if (token !== modelToken) return;
      if (isVrm) {
        const { vrm } = await loadVrm(url);
        if (token !== modelToken) { disposeVrm(vrm).catch(() => {}); return; }
        const fit = fitModel(vrm.scene, GLB_TARGET_H);
        clearGlb();
        glbRoot.add(fit.holder);
        glb = { holder: fit.holder, model: vrm.scene, vrm, vrmAnim: createVrmAnimator(vrm, THREE), rig: null, mixer: null, idle: null, walk: null, cur: null, height: fit.height, radius: Math.max(fit.width, fit.depth) / 2 };
        glb.bones = vrmBoneRig(vrm, fit.holder);
        glb.hipsY = hipsHeight(vrm.humanoid?.getNormalizedBoneNode('hips'), fit.holder);
        // T포즈 그대로 재면 팔 너비가 반지름이 돼서, 그림자 링 크기는 몸통 기준으로 제한
        glb.radius = Math.min(glb.radius, 0.45);
        bob.visible = false;
        attachCrownGlb();
        attachFaceGlb();
        ringBase = Math.max(0.9, Math.min(2.2, (glb.radius + 0.12) / 0.4));
        blob.scale.setScalar(ringBase);
        setModelState('ready');
        return;
      }
      const gltf = await loadModel(url, custom || shared ? 60000 : undefined);
      if (token !== modelToken) return;
      let clips = [...(gltf.animations || [])];
      for (const f of info.animFiles || []) {
        try { clips = clips.concat((await loadModel(avatarUrl(info, f))).animations || []); } catch { /* 공용 애니메이션 파일은 선택 사항 */ }
      }
      if (token !== modelToken) return;
      const model = cloneSkinned(gltf.scene);
      model.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
      });
      // 애니메이션·뼈대가 없는 T포즈 사람 모델이면 정점 셰이더로 걷기 모션을 만들어 줘요 (앞쪽도 +Z 로 맞춤)
      const rig = !clips.some((c) => /idle|walk|run/i.test(c.name)) ? prepareStaticRig(model) : null;
      const fit = fitModel(model, GLB_TARGET_H);
      clearGlb();
      glbRoot.add(fit.holder);
      glb = { holder: fit.holder, model, rig, mixer: null, idle: null, walk: null, cur: null, height: fit.height, radius: Math.max(fit.width, fit.depth) / 2 };
      glb.bones = rig ? null : guessBoneRig(model, fit.holder);
      if (glb.bones) {
        let hips = null;
        model.traverse((o) => { if (!hips && o.isBone && /hips|pelvis/i.test(o.name)) hips = o; });
        glb.hipsY = hipsHeight(hips, fit.holder);
      }
      const find = (re) => clips.find((c) => re.test(c.name));
      const idleClip = find(/idle/i) || null;
      const walkClip = find(/walk/i) || find(/run|sprint/i) || null;
      if (idleClip || walkClip) {
        glb.mixer = new THREE.AnimationMixer(model);
        if (idleClip) glb.idle = glb.mixer.clipAction(idleClip);
        if (walkClip) glb.walk = glb.mixer.clipAction(walkClip);
        glb.cur = glb.idle || glb.walk;
        glb.cur.play();
      }
      bob.visible = false;
      attachCrownGlb();
      attachFaceGlb();
      ringBase = Math.max(0.9, Math.min(2.2, (glb.radius + 0.12) / 0.4));
      blob.scale.setScalar(ringBase);
      setModelState('ready');
    } catch (e) {
      if (token !== modelToken) return;
      console.warn('[avatar] .glb 로딩 실패 → 미니미로 대체:', id, e?.message || e);
      showMini();
      setModelState('fallback');
    }
  }
  function showMini() {
    clearGlb();
    bob.visible = true;
    ringBase = 1;
    attachCrownMini();
    if (parts.head) attachFaceMini();
    if (modelState !== 'fallback') setModelState('mini');
  }

  function setProfile(p) {
    const key = `${p.color}|${p.ears}|${p.acc}`;
    if (curProfile !== key) {
      curProfile = key;
      build(p);
    }
    if (p.owner) api.owner = p.owner;
    const model = p.model || 'mini';
    if (model !== curModelId) {
      curModelId = model;
      modelState = 'mini';
      if (model === 'mini') { modelToken++; showMini(); } else loadGlb(model, p.mf); // 로딩 중에는 미니미를 보여줌
    }
  }
  setProfile(profile);

  // 애니메이션 상태
  let phase = 0, idleT = Math.random() * 10, walkAmt = 0;
  let jumpV = 0, jumpY = 0, squash = 0;
  let speaking = false, ringT = 0, blinkT = 2 + Math.random() * 3;

  // legacy(예전 클라이언트) 바운스: 실제 y 없이 몸만 튀어 올라요
  function stepLegacyJump(dt) {
    if (jumpY > 0 || jumpV > 0) {
      jumpY += jumpV * dt - 0.5 * GRAVITY * dt * dt; // 정확한 포물선(프레임 속도와 무관)
      jumpV -= GRAVITY * dt;
      if (jumpY <= 0) { jumpY = 0; jumpV = 0; squash = 0.22; }
    }
    squash += (0 - squash) * Math.min(1, dt * 9);
  }

  // 이번 프레임의 목표 포즈: 앉기/눕기 → 트래킹 → 이모트 순서로 덮어써요
  function targetFrame(dt) {
    let em = null;
    if (emote) {
      emote.t += dt;
      const def = emoteById(emote.id);
      if (!def || (def.dur > 0 && emote.t > def.dur)) emote = null;
      else em = emoteFrame(emote.id, emote.t, fx);
    }
    if (!em) { fx.bounce = 0; fx.sway = 0; fx.spin = 0; }
    if (trackFrame && performance.now() - trackAt > TRACK_STALE_MS) trackFrame = null;
    const base = seat === 'sit' ? sitFrame(idleT) : seat === 'lie' ? lieFrame(idleT) : null;
    // 앉아 있을 때 이모트(예: 손 흔들기)는 다리 자세는 건드리지 않아요
    if (em && seat && emote?.id !== 4) { delete em.lul; delete em.lll; delete em.rul; delete em.rll; }
    return mergeFrames(base, trackFrame, em);
  }

  const _mq = new THREE.Quaternion(), _md = new THREE.Vector3();
  const REST_ARM = [new THREE.Vector3(-0.085, -0.17, 0).normalize(), new THREE.Vector3(0.085, -0.17, 0).normalize()];
  const REST_LEG = new THREE.Vector3(0, -1, 0);
  // 미니미: 팔(어깨 피벗) · 다리(엉덩이 피벗) · 고개 · 표정
  function applyMini() {
    const w = pose.w;
    parts.headPivot.quaternion.identity();
    if (w.head > 0.01) parts.headPivot.quaternion.slerp(pose.q.head, w.head);
    if (w.torso > 0.01) bob.quaternion.multiply(_mq.identity().slerp(pose.q.torso, w.torso * 0.5));
    const arm = (i, ua, la) => {
      const k = Math.max(w[ua], w[la]);
      if (k < 0.01) return;
      _md.copy(pose.v[ua]).add(pose.v[la]).normalize();
      parts.arms[i].quaternion.slerp(_mq.setFromUnitVectors(REST_ARM[i], _md), k);
    };
    arm(0, 'rua', 'rla'); arm(1, 'lua', 'lla');
    const leg = (i, ul) => { if (w[ul] > 0.01) parts.legs[i].quaternion.slerp(_mq.setFromUnitVectors(REST_LEG, pose.v[ul]), w[ul]); };
    leg(0, 'rul'); leg(1, 'lul');
    if (pose.faceW > 0.01) {
      const f = pose.face, k = pose.faceW;
      parts.eyes[0].scale.y *= 1 - f.blinkR * 0.85 * k;
      parts.eyes[1].scale.y *= 1 - f.blinkL * 0.85 * k;
      parts.mouth.scale.y = Math.max(parts.mouth.scale.y, 0.72 + f.jaw * 2.4 * k);
      parts.mouth.scale.x = 1.3 + f.smile * 0.55 * k;
    } else parts.mouth.scale.x = 1.3;
  }
  // VRM 표정 (트래킹 중일 때만 덮어써요)
  function applyVrmFace() {
    const em = glb.vrm?.expressionManager;
    if (!em || pose.faceW < 0.01) return;
    const f = pose.face, k = pose.faceW;
    em.setValue('blink', em.getValue('blink') * (1 - k));
    em.setValue('blinkLeft', f.blinkL * k);
    em.setValue('blinkRight', f.blinkR * k);
    em.setValue('aa', Math.min(1, f.jaw * 1.4) * k);
    em.setValue('happy', f.smile * 0.7 * k);
  }

  function updateGlb(dt, moving) {
    stepLegacyJump(dt);
    stepPose(pose, targetFrame(dt), dt);

    if (!glb.vrm) glb.bones?.reset();
    if (glb.mixer) {
      // Idle ↔ Walk 크로스페이드
      const want = (moving && glb.walk) ? glb.walk : (glb.idle || glb.walk);
      if (want && want !== glb.cur) {
        want.reset().play();
        glb.cur.crossFadeTo(want, 0.2, false);
        glb.cur = want;
      }
      if (glb.cur === glb.walk && !glb.idle && !moving) glb.cur.timeScale = 0; else if (glb.cur) glb.cur.timeScale = 1;
      glb.mixer.update(dt);
    }
    // 애니메이션 클립이 없는 모델: 걸을 때 통통/뒤뚱으로 대체
    glb.rig?.set(walkAmt, phase, idleT);
    if (glb.vrmAnim) glb.vrmAnim(dt, walkAmt, phase, idleT, () => { glb.bones?.apply(pose); applyVrmFace(); });
    else glb.bones?.apply(pose);
    const plain = !glb.mixer && !glb.rig && !glb.vrm;
    const hop = plain ? Math.abs(Math.sin(phase)) * 0.06 * walkAmt : 0;
    // 뼈대를 못 찾은 모델은 이모트를 몸 전체 통통 · 기울기로 대신 보여 줘요
    const noRig = !glb.bones;
    glbRoot.position.y = hop + jumpY + fx.bounce * (noRig ? 1 : 0.4);
    glbRoot.rotation.z = (plain ? Math.sin(phase) * 0.09 * walkAmt : 0) + (noRig ? fx.sway : 0);
    glbRoot.rotation.y = noRig ? fx.spin : 0;
    glbRoot.scale.set(1 + squash * 0.35, 1 - squash * 0.45, 1 + squash * 0.35);
    blob.scale.setScalar(ringBase * (1 - Math.min(0.5, jumpY * 0.6)));
    placeFaceGlb();

    if (speaking) ringT += dt;
    rings.forEach((r, i) => {
      if (!speaking) { r.material.opacity *= 0.85; return; }
      const t = ((ringT * 0.9 + i * 0.5) % 1);
      r.scale.setScalar(ringBase * (1 + t * 1.1));
      r.material.opacity = 0.75 * (1 - t);
    });
    for (const c of crownList) if (c.visible) c.rotation.y += dt * 0.6;
  }

  // legacy=true: 예전 방식(몸만 튀어 오름). false: 실제 y 는 room 물리가 움직이고, 여기선 늘어나는 연출만
  function jump(legacy = false) {
    if (legacy) {
      if (jumpY > 0.001) return false;
      jumpV = JUMP_V;
    }
    squash = -0.25;
    return true;
  }
  function land(impact = 1) { squash = Math.max(squash, 0.22 * Math.max(0.3, Math.min(1.4, impact))); }

  function update(dt, moving) {
    idleT += dt;
    walkAmt += ((moving ? 1 : 0) - walkAmt) * Math.min(1, dt * 10);
    if (moving) phase += dt * 13;

    if (glb) { updateGlb(dt, moving); return; }

    // 아장아장 걷기: 다리/팔 스윙 + 좌우 뒤뚱 + 통통 튀기
    // (매 프레임 x·y·z 를 모두 다시 정해요: 아래 포즈 적용이 쿼터니언을 바꿔도 누적되지 않게)
    const sw = Math.sin(phase) * walkAmt;
    parts.legs[0].rotation.set(sw * 0.75, 0, 0);
    parts.legs[1].rotation.set(-sw * 0.75, 0, 0);
    parts.arms[0].rotation.set(-sw * 0.8, 0, -0.1 * walkAmt - Math.sin(idleT * 2) * 0.03);
    parts.arms[1].rotation.set(sw * 0.8, 0, 0.1 * walkAmt + Math.sin(idleT * 2) * 0.03);
    bob.rotation.set(0, 0, Math.sin(phase) * 0.09 * walkAmt);
    parts.head.rotation.z = -Math.sin(phase) * 0.05 * walkAmt;
    const hop = Math.abs(Math.sin(phase)) * 0.06 * walkAmt;

    // 점프 (legacy 바운스 + 찌그러짐 연출)
    stepLegacyJump(dt);
    const breath = Math.sin(idleT * 2.2) * 0.012 * (1 - walkAmt);
    bob.position.y = hop + jumpY + fx.bounce;
    bob.rotation.z += fx.sway;
    bob.scale.set(1 + squash * 0.5, 1 - squash * 0.6 + breath, 1 + squash * 0.5);
    blob.scale.setScalar(1 - Math.min(0.5, jumpY * 0.6));

    // 눈 깜빡임 + 바보털 & 웨이브 펌 뒷머리 동적 흔들림
    blinkT -= dt;
    const blink = blinkT < 0.12 && blinkT > 0 ? 0.12 : 1;
    if (blinkT < 0) blinkT = 2.5 + Math.random() * 3;
    for (const e of parts.eyes) e.scale.y = blink;
    if (parts.ahoge) parts.ahoge.rotation.z = Math.sin(idleT * 3.2) * 0.06 + sw * 0.14;
    if (parts.backHair || parts.permLocks) {
      const lift = walkAmt * (0.16 + Math.abs(Math.sin(phase)) * 0.09) + Math.min(0.35, jumpY * 0.28 + Math.max(0, -squash) * 0.45);
      const lagSw = Math.sin(phase - 0.55) * walkAmt;
      if (parts.backHair) {
        parts.backHair.rotation.x = lift * 0.8 + Math.sin(idleT * 1.9) * 0.025;
        parts.backHair.rotation.z = Math.sin(idleT * 2.1) * 0.035 - lagSw * 0.11;
      }
      if (parts.permLocks) {
        for (const l of parts.permLocks) {
          const breeze = Math.sin(idleT * 2.1 + l.phaseOff);
          const ripple = Math.cos(idleT * 1.7 + l.phaseOff * 0.8);
          l.g.rotation.x = l.baseRx + lift + ripple * 0.04;
          l.g.rotation.z = l.baseRz + breeze * 0.045 - lagSw * 0.13;
        }
      }
    }

    // 말하기: 입 벌림 + 펄스 링
    parts.mouth.scale.y = speaking ? 0.72 + Math.abs(Math.sin(idleT * 18)) * 1.4 : 0.72;

    // 트래킹 · 이모트 · 앉기 자세
    stepPose(pose, targetFrame(dt), dt);
    bob.rotation.y = fx.spin;
    applyMini();
    if (speaking) ringT += dt;
    rings.forEach((r, i) => {
      if (!speaking) { r.material.opacity *= 0.85; return; }
      const t = ((ringT * 0.9 + i * 0.5) % 1);
      r.scale.setScalar(1 + t * 1.1);
      r.material.opacity = 0.75 * (1 - t);
    });
    for (const c of crownList) if (c.visible) c.rotation.y += dt * 0.6;
  }

  return Object.defineProperties(api, Object.getOwnPropertyDescriptors({
    group: root,
    setProfile,
    setHost(v) { api.setRole(v ? 'host' : null); },
    setRole(role) { crowns.host.visible = role === 'host'; crowns.mod.visible = role === 'mod'; },
    setSpeaking(v) { speaking = !!v; },
    jump,
    land,
    get jumpY() { return jumpY; },
    // 트래킹 프레임 (내 카메라 또는 다른 사람이 DataChannel 로 보낸 값). null 이면 해제
    setTracking(frame) { trackFrame = frame || null; trackAt = performance.now(); },
    playEmote(id) { emote = emoteById(id) ? { id, t: 0 } : null; },
    stopEmote() { emote = null; },
    get emoteId() { return emote?.id || 0; },
    setSeat(mode) { seat = mode === 'sit' || mode === 'lie' ? mode : null; },
    get seat() { return seat; },
    // 앉을 때 몸을 내리는 높이 / 누울 때 띄우는 높이
    get sitDrop() { return glb ? (glb.bones && glb.hipsY ? glb.hipsY * 0.9 : 0) : 0.14; },
    get lieLift() { return glb ? Math.min(0.2, glb.radius * 0.4) : 0.2; },
    // 얼굴 카메라 평면
    setFace(video, opts) { face.setSource(video || null, opts); face.setVisible(!!video); },
    setFaceVisible(on) { face.setVisible(on); },
    tickFace(frame, every) { face.tick(frame, every); },
    get hasFace() { return face.active; },
    // 1인칭 시점의 눈높이
    get eyeHeight() { return glb ? glb.height * 0.93 : HEAD_Y + 0.05; },
    update,
    // .glb 는 바운딩 박스 높이 기준으로 말풍선/닉네임 위치가 올라와요
    get headHeight() { return glb ? glb.height + 0.32 : HEAD_Y + HEAD_R + 0.42; },
    get modelState() { return modelState; },
    dispose() {
      modelToken++;
      clearGlb();
      styleKit?.dispose();
      styleKit = null;
      face.dispose();
    },
  }));
}
