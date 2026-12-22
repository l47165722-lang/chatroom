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
  '#ffb3c7', '#ff9aa2', '#ffc8a8', '#ffd59e', '#fff09e', '#bdf2c0',
  '#9fd8cf', '#a8e6ff', '#9db8ff', '#c7c2ff', '#e5c7ff', '#ffffff',
];
export const EAR_TYPES = [
  { id: 'none', label: tr('없음') }, { id: 'cat', label: tr('고양이') }, { id: 'bunny', label: tr('토끼') },
  { id: 'bear', label: tr('곰') }, { id: 'mouse', label: tr('쥐') }, { id: 'fox', label: tr('여우') },
];
export const ACC_TYPES = [
  { id: 'none', label: tr('없음') }, { id: 'ribbon', label: tr('리본') }, { id: 'beanie', label: tr('비니') },
  { id: 'sprout', label: tr('새싹') }, { id: 'flower', label: tr('꽃') }, { id: 'cap', label: tr('캡모자') },
];
export const DEFAULT_PROFILE = { nickname: '', color: '#a8e6ff', ears: 'cat', acc: 'ribbon', model: 'mini' };

// .glb 캐릭터를 맞출 기준 키(m). 미니미 전체 높이와 비슷하게 맞춰 맵 비율이 어긋나지 않게 해요.
const GLB_TARGET_H = 1.35;

// 점프: 최고점 약 1.5m → 블록 1칸(1m)은 한 번에 올라가요. 실제 Y 이동은 room.js 의 물리가 담당하고,
// 아바타는 찌그러짐(squash) 연출만 해요. 예전 버전 클라이언트(y 를 보내지 않음)는 legacy 바운스로 보여 줘요.
export const GRAVITY = 16;
export const JUMP_PEAK = 1.525;
export const JUMP_V = Math.sqrt(2 * GRAVITY * JUMP_PEAK);
const NECK_Y = 0.55; // 미니미 고개 회전 중심
const TRACK_STALE_MS = 1200;

const SKIN = 0xfff1e6;
const geoCache = new Map();
function geo(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}
function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, ...opts });
}
function mesh(g, m, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}
function shade(hex, f) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), Math.max(0, Math.min(1, hsl.l * f)));
  return c;
}

const sphere = (r, w = 24, h = 18) => geo(`s${r}_${w}`, () => new THREE.SphereGeometry(r, w, h));
const capsule = (r, l) => geo(`c${r}_${l}`, () => new THREE.CapsuleGeometry(r, l, 6, 12));
const cone = (r, h, s = 16) => geo(`k${r}_${h}_${s}`, () => new THREE.ConeGeometry(r, h, s));

// 머리 중심 높이 / 반지름 (머리가 전체의 절반 가까이 → 2~2.5등신)
const HEAD_Y = 0.8;
const HEAD_R = 0.34;

function buildEars(type, color) {
  const g = new THREE.Group();
  const c = mat(color);
  const inner = mat(0xffc9d6);
  const add = (o) => { g.add(o); return o; };
  if (type === 'cat' || type === 'fox') {
    const h = type === 'fox' ? 0.24 : 0.18;
    for (const s of [-1, 1]) {
      const e = add(mesh(cone(0.1, h, 4), c, s * 0.19, HEAD_Y + 0.27, 0));
      e.rotation.set(0, Math.PI / 4, s * -0.35);
      const i = add(mesh(cone(0.055, h * 0.7, 4), inner, s * 0.185, HEAD_Y + 0.26, 0.03));
      i.rotation.set(0, Math.PI / 4, s * -0.35);
      if (type === 'fox') {
        const tip = add(mesh(cone(0.04, 0.07, 4), mat(0xffffff), s * 0.235, HEAD_Y + 0.37, 0));
        tip.rotation.copy(e.rotation);
      }
    }
  } else if (type === 'bunny') {
    for (const s of [-1, 1]) {
      const e = add(mesh(capsule(0.06, 0.26), c, s * 0.12, HEAD_Y + 0.44, -0.02));
      e.rotation.z = s * -0.18;
      e.scale.set(1, 1, 0.6);
      const i = add(mesh(capsule(0.032, 0.2), inner, s * 0.12, HEAD_Y + 0.44, 0.02));
      i.rotation.z = s * -0.18;
      i.scale.set(1, 1, 0.4);
    }
  } else if (type === 'bear') {
    for (const s of [-1, 1]) {
      add(mesh(sphere(0.1), c, s * 0.24, HEAD_Y + 0.24, -0.02)).scale.set(1, 1, 0.6);
      add(mesh(sphere(0.05), inner, s * 0.24, HEAD_Y + 0.24, 0.03)).scale.set(1, 1, 0.4);
    }
  } else if (type === 'mouse') {
    for (const s of [-1, 1]) {
      add(mesh(sphere(0.15), c, s * 0.3, HEAD_Y + 0.22, -0.04)).scale.set(1, 1, 0.3);
      add(mesh(sphere(0.09), inner, s * 0.3, HEAD_Y + 0.22, -0.0)).scale.set(1, 1, 0.25);
    }
  }
  return g;
}

function buildAccessory(type, color) {
  const g = new THREE.Group();
  const add = (o) => { g.add(o); return o; };
  if (type === 'ribbon') {
    const red = mat(0xff6f91);
    const x = -0.2, y = HEAD_Y + 0.25, z = 0.08;
    for (const s of [-1, 1]) {
      const b = add(mesh(cone(0.07, 0.13, 12), red, x + s * 0.07, y, z));
      b.rotation.z = s * Math.PI / 2;
    }
    add(mesh(sphere(0.04), red, x, y, z));
  } else if (type === 'beanie') {
    const knit = mat(shade(color, 0.82));
    const hat = add(mesh(geo('beanie', () => new THREE.SphereGeometry(HEAD_R + 0.025, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2.3)), knit, 0, HEAD_Y + 0.02, 0));
    hat.rotation.x = -0.12;
    add(mesh(geo('brim', () => new THREE.TorusGeometry(HEAD_R - 0.02, 0.045, 10, 32)), mat(0xffffff), 0, HEAD_Y + 0.12, -0.02)).rotation.x = Math.PI / 2 - 0.12;
    add(mesh(sphere(0.07), mat(0xffffff), 0, HEAD_Y + HEAD_R + 0.07, -0.04));
  } else if (type === 'sprout') {
    const green = mat(0x7ccf7a);
    add(mesh(geo('stem', () => new THREE.CylinderGeometry(0.012, 0.016, 0.14, 6)), green, 0, HEAD_Y + HEAD_R + 0.06, 0));
    for (const s of [-1, 1]) {
      const leaf = add(mesh(sphere(0.06), green, s * 0.06, HEAD_Y + HEAD_R + 0.14, 0));
      leaf.scale.set(1.3, 0.5, 0.8);
      leaf.rotation.z = s * 0.4;
    }
  } else if (type === 'flower') {
    const petal = mat(0xffe27a), center = mat(0xff9f43);
    const x = 0.2, y = HEAD_Y + 0.24, z = 0.12;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(mesh(sphere(0.04), petal, x + Math.cos(a) * 0.05, y + Math.sin(a) * 0.05, z)).scale.set(1, 1, 0.5);
    }
    add(mesh(sphere(0.035), center, x, y, z + 0.01));
  } else if (type === 'cap') {
    const c = mat(shade(color, 0.75));
    add(mesh(geo('cap', () => new THREE.SphereGeometry(HEAD_R + 0.02, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2.6)), c, 0, HEAD_Y + 0.04, 0));
    const brim = add(mesh(geo('capbrim', () => new THREE.CylinderGeometry(0.2, 0.2, 0.03, 24, 1, false, -Math.PI / 2, Math.PI)), c, 0, HEAD_Y + 0.15, 0.2));
    brim.rotation.x = 0.15;
    add(mesh(sphere(0.03), mat(0xffffff), 0, HEAD_Y + HEAD_R + 0.04, 0));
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
  g.position.set(0.04, HEAD_Y + HEAD_R + 0.04, -0.02);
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
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.07, depthWrite: false }));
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
    // 이전 파츠 제거
    while (bob.children.length) bob.remove(bob.children[0]);
    const color = p.color || DEFAULT_PROFILE.color;
    const body = mat(color);
    const dark = mat(shade(color, 0.8));
    const skin = mat(SKIN);

    // 다리 (엉덩이 피벗)
    parts.legs = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.1, 0.2, 0);
      const leg = mesh(capsule(0.075, 0.06), dark, 0, -0.1, 0);
      pivot.add(leg);
      const foot = mesh(sphere(0.08), mat(0xffffff), 0, -0.16, 0.03);
      foot.scale.set(1, 0.6, 1.25);
      pivot.add(foot);
      bob.add(pivot);
      return pivot;
    });
    // 몸통 (통통한 달걀형)
    const torso = mesh(sphere(0.23), body, 0, 0.37, 0);
    torso.scale.set(1, 1.02, 0.9);
    bob.add(torso);
    const belly = mesh(sphere(0.15), mat(0xffffff, { roughness: 0.8 }), 0, 0.34, 0.1);
    belly.scale.set(1, 1, 0.55);
    bob.add(belly);
    // 팔 (어깨 피벗)
    parts.arms = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.2, 0.48, 0);
      const arm = mesh(capsule(0.06, 0.1), body, s * 0.04, -0.09, 0);
      arm.rotation.z = s * 0.45;
      pivot.add(arm);
      const hand = mesh(sphere(0.06), skin, s * 0.085, -0.17, 0);
      pivot.add(hand);
      bob.add(pivot);
      return pivot;
    });
    // 작은 백팩
    const pack = new THREE.Group();
    const bag = mesh(geo('bag', () => new THREE.CapsuleGeometry(0.11, 0.06, 6, 12)), dark, 0, 0, 0);
    bag.scale.set(1.15, 1, 0.6);
    pack.add(bag);
    const flap = mesh(geo('flap', () => new THREE.SphereGeometry(0.11, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2)), mat(shade(color, 0.68)), 0, 0.04, 0);
    flap.scale.set(1.2, 0.7, 0.66);
    pack.add(flap);
    const buckle = mesh(geo('buckle', () => new THREE.BoxGeometry(0.05, 0.04, 0.02)), mat(0xffffff), 0, 0.01, 0.07);
    pack.add(buckle);
    pack.position.set(0, 0.4, -0.2);
    pack.rotation.x = 0.1;
    bob.add(pack);
    for (const s of [-1, 1]) {
      const strap = mesh(geo('strap', () => new THREE.TorusGeometry(0.13, 0.014, 6, 16, Math.PI)), mat(shade(color, 0.68)), s * 0.12, 0.42, -0.02);
      strap.rotation.y = Math.PI / 2;
      bob.add(strap);
    }

    // 머리
    const head = new THREE.Group();
    parts.head = head;
    const skull = mesh(sphere(HEAD_R, 32, 24), skin, 0, HEAD_Y, 0);
    skull.scale.set(1.06, 0.96, 1);
    head.add(skull);
    // 앞머리/후드 느낌의 컬러 캡 (아바타 컬러)
    const hood = mesh(geo('hood', () => new THREE.SphereGeometry(HEAD_R + 0.012, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.42)), body, 0, HEAD_Y + 0.0, -0.015);
    hood.scale.set(1.07, 1, 1.02);
    hood.rotation.x = -0.32;
    head.add(hood);
    // 눈 + 하이라이트
    const eyeM = mat(0x2b2b35, { roughness: 0.3 });
    const hiM = new THREE.MeshBasicMaterial({ color: 0xffffff });
    parts.eyes = [-1, 1].map((s) => {
      const e = mesh(sphere(0.048, 16, 12), eyeM, s * 0.115, HEAD_Y - 0.02, HEAD_R - 0.03);
      e.scale.set(0.9, 1.15, 0.6);
      e.castShadow = false;
      head.add(e);
      const h = new THREE.Mesh(sphere(0.016, 8, 6), hiM);
      h.position.set(s * 0.115 + 0.015, HEAD_Y + 0.005, HEAD_R + 0.0);
      head.add(h);
      return e;
    });
    // 볼터치
    const blush = new THREE.MeshBasicMaterial({ color: 0xff9db5, transparent: true, opacity: 0.75 });
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(sphere(0.055, 16, 10), blush);
      c.position.set(s * 0.2, HEAD_Y - 0.09, HEAD_R - 0.09);
      c.scale.set(1.1, 0.6, 0.4);
      c.rotation.y = s * 0.5;
      head.add(c);
    }
    // 웃는 입
    const mouth = new THREE.Mesh(geo('mouth', () => new THREE.TorusGeometry(0.03, 0.009, 6, 14, Math.PI)), mat(0x7a3b3b));
    mouth.position.set(0, HEAD_Y - 0.1, HEAD_R - 0.015);
    mouth.rotation.z = Math.PI;
    head.add(mouth);
    parts.mouth = mouth;

    head.add(buildEars(p.ears, color));
    head.add(buildAccessory(p.acc, color));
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
      parts.mouth.scale.y = Math.max(parts.mouth.scale.y, 1 + f.jaw * 3 * k);
      parts.mouth.scale.x = 1 + f.smile * 0.6 * k;
    } else parts.mouth.scale.x = 1;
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

    // 눈 깜빡임
    blinkT -= dt;
    const blink = blinkT < 0.12 && blinkT > 0 ? 0.15 : 1;
    if (blinkT < 0) blinkT = 2.5 + Math.random() * 3;
    for (const e of parts.eyes) e.scale.y = 1.15 * blink;

    // 말하기: 입 벌림 + 펄스 링
    parts.mouth.scale.y = speaking ? 1 + Math.abs(Math.sin(idleT * 18)) * 1.4 : 1;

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
      face.dispose();
    },
  }));
}
