// 포즈 프레임: 모션 트래킹 · 이모트가 만드는 '목표 자세'를 아바타 종류(미니미 · VRM · 일반 .glb)에 맞게 적용해요.
//
// 좌표계(아바타 기준): +Z = 앞, +Y = 위, +X = 아바타의 왼쪽.
// 프레임 형식 (모든 항목은 선택):
//   head, torso            : THREE.Quaternion  — 기본 자세 대비 회전 (아바타 기준)
//   lua, lla, rua, rla     : THREE.Vector3     — 왼/오른 위팔·아래팔이 가리키는 방향 (단위 벡터)
//   lul, lll, rul, rll     : THREE.Vector3     — 왼/오른 허벅지·정강이 방향
//   face                   : { blinkL, blinkR, jaw, smile } 0..1
//   fingers                : { l: [엄지..새끼 5개], r: [...] } 굽힘 0..1
import * as THREE from 'three';

export const QUAT_PARTS = ['head', 'torso'];
export const DIR_PARTS = ['lua', 'lla', 'rua', 'rla', 'lul', 'lll', 'rul', 'rll'];
const FACE_KEYS = ['blinkL', 'blinkR', 'jaw', 'smile'];

// ---------------------------------------------------------------- 부드럽게 따라가는 상태
export function createPoseState() {
  const s = { q: {}, v: {}, w: {}, face: { blinkL: 0, blinkR: 0, jaw: 0, smile: 0 }, faceW: 0, fingers: { l: [0, 0, 0, 0, 0], r: [0, 0, 0, 0, 0] }, fingW: 0 };
  for (const p of QUAT_PARTS) { s.q[p] = new THREE.Quaternion(); s.w[p] = 0; }
  for (const p of DIR_PARTS) { s.v[p] = new THREE.Vector3(0, -1, 0); s.w[p] = 0; }
  return s;
}

/** target 쪽으로 cur 를 부드럽게 옮겨요. target 에 없는 부위는 가중치가 0 으로 줄어 원래 애니메이션으로 돌아가요. */
export function stepPose(s, target, dt, speed = 12) {
  const k = 1 - Math.exp(-speed * dt);
  const kOff = 1 - Math.exp(-speed * 0.5 * dt);
  for (const p of QUAT_PARTS) {
    const t = target?.[p];
    if (t) {
      if (s.w[p] < 0.01) s.q[p].copy(t); else s.q[p].slerp(t, k);
      s.w[p] += (1 - s.w[p]) * k;
    } else s.w[p] += (0 - s.w[p]) * kOff;
  }
  for (const p of DIR_PARTS) {
    const t = target?.[p];
    if (t) {
      if (s.w[p] < 0.01) s.v[p].copy(t); else s.v[p].lerp(t, k).normalize();
      s.w[p] += (1 - s.w[p]) * k;
    } else s.w[p] += (0 - s.w[p]) * kOff;
  }
  const f = target?.face;
  for (const key of FACE_KEYS) s.face[key] += ((f ? f[key] || 0 : 0) - s.face[key]) * k;
  s.faceW += ((f ? 1 : 0) - s.faceW) * k;
  const fg = target?.fingers;
  for (const side of ['l', 'r']) for (let i = 0; i < 5; i++) s.fingers[side][i] += ((fg?.[side]?.[i] || 0) - s.fingers[side][i]) * k;
  s.fingW += ((fg ? 1 : 0) - s.fingW) * k;
  return s;
}

export const poseActive = (s) => QUAT_PARTS.some((p) => s.w[p] > 0.01) || DIR_PARTS.some((p) => s.w[p] > 0.01) || s.faceW > 0.01 || s.fingW > 0.01;

// 여러 프레임을 합쳐요 (뒤에 오는 프레임이 같은 부위를 덮어써요)
export function mergeFrames(...frames) {
  const out = {};
  for (const f of frames) {
    if (!f) continue;
    for (const k of Object.keys(f)) if (f[k] != null) out[k] = f[k];
  }
  return out;
}

// ---------------------------------------------------------------- 뼈대 리그 (VRM 정규화 뼈대 · 일반 .glb 뼈대 공용)
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _hq = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const IDENT = new THREE.Quaternion();

/**
 * bones: { head, neck, spine, chest, lua, lla, lhand, rua, rla, rhand, lul, lll, lfoot, rul, rll, rfoot } (없는 뼈는 생략)
 * holder: 아바타 기준 좌표계가 되는 노드 (앞 = +Z)
 * 기본 자세(rest)의 회전과 '다음 뼈를 향한 방향'을 기억해 두고, 목표 방향과의 차이만큼 돌려요.
 */
export function createBoneRig(holder, bones, { fingers = null, flip = 1 } = {}) {
  holder.updateMatrixWorld(true);
  holder.getWorldQuaternion(_hq).invert();
  const rest = new Map();
  // 기본 자세의 로컬 회전 (애니메이션이 없는 뼈가 이전 프레임 자세에 누적되지 않도록 매 프레임 되돌릴 때 사용)
  const restLocal = new Map();
  for (const n of [...Object.values(bones), ...(fingers ? [...fingers.l, ...fingers.r].flat() : [])]) if (n) restLocal.set(n, n.quaternion.clone());
  const frameQ = (node, out) => { node.getWorldQuaternion(out); return out.premultiply(_hq); };
  const framePos = (node, out) => holder.worldToLocal(node.getWorldPosition(out));
  const CHILD = { lua: 'lla', lla: 'lhand', rua: 'rla', rla: 'rhand', lul: 'lll', lll: 'lfoot', rul: 'rll', rll: 'rfoot', spine: 'chest', chest: 'neck', neck: 'head' };
  for (const [key, node] of Object.entries(bones)) {
    if (!node) continue;
    const r = { q: frameQ(node, new THREE.Quaternion()), dir: null };
    const child = bones[CHILD[key]] || node.children.find((c) => c.isBone || c.isObject3D);
    if (child) {
      const d = framePos(child, new THREE.Vector3()).sub(framePos(node, _a));
      if (d.lengthSq() > 1e-8) r.dir = d.normalize();
    }
    rest.set(key, r);
  }

  function setTarget(key, targetFrameQ, w) {
    const node = bones[key];
    if (!node || w < 0.001) return;
    const parent = node.parent;
    if (parent) { parent.updateWorldMatrix(true, false); parent.getWorldQuaternion(_pq).premultiply(_hq); } else _pq.identity();
    _q2.copy(_pq).invert().multiply(targetFrameQ);
    node.quaternion.slerp(_q2, Math.min(1, w));
  }
  function setDir(key, dir, w) {
    const r = rest.get(key);
    if (!r?.dir || !dir) return;
    _q.setFromUnitVectors(r.dir, dir).multiply(r.q);
    setTarget(key, _q, w);
  }
  function setRot(key, q, w) {
    const r = rest.get(key);
    if (!r) return;
    _q.copy(q).multiply(r.q);
    setTarget(key, _q, w);
  }

  return {
    has: (k) => !!bones[k],
    /** 모든 뼈를 기본 자세로 (애니메이션 믹서 전에 호출하면 믹서가 움직이지 않는 뼈도 깔끔하게 유지돼요) */
    reset() { for (const [n, q] of restLocal) n.quaternion.copy(q); },
    /** 상태(stepPose 결과)를 뼈대에 적용. 애니메이션이 먼저 돌고 난 뒤에 호출하세요. */
    apply(s, { legs = true } = {}) {
      holder.updateWorldMatrix(true, false);
      holder.getWorldQuaternion(_hq).invert();
      if (s.w.torso > 0.01) {
        _q.slerpQuaternions(IDENT, s.q.torso, 0.5);
        setRot('spine', _q, s.w.torso);
        setRot('chest', s.q.torso, s.w.torso);
      }
      if (s.w.head > 0.01) {
        if (bones.neck) { _q.slerpQuaternions(IDENT, s.q.head, 0.35); setRot('neck', _q, s.w.head); }
        setRot('head', s.q.head, s.w.head);
      }
      for (const k of ['lua', 'lla', 'rua', 'rla']) if (s.w[k] > 0.01) setDir(k, s.v[k], s.w[k]);
      if (legs) for (const k of ['lul', 'lll', 'rul', 'rll']) if (s.w[k] > 0.01) setDir(k, s.v[k], s.w[k]);
      if (fingers) applyFingers(fingers, s, flip, restLocal);
    },
    // 얼굴 평면을 붙일 때 쓰는 머리 정보 (holder 기준 위치·회전)
    headFrame(outPos, outQ) {
      const h = bones.head;
      if (!h) return false;
      holder.updateWorldMatrix(true, false);
      holder.getWorldQuaternion(_hq).invert();
      h.updateWorldMatrix(true, false);
      framePos(h, outPos);
      if (outQ) { frameQ(h, outQ); const r = rest.get('head'); if (r) outQ.multiply(_q2.copy(r.q).invert()); }
      return true;
    },
  };
}

// 손가락: 정규화 뼈대(VRM)는 기본 자세 축이 월드 축과 같아서, 손바닥 쪽으로 굽히는 축이 정해져 있어요.
// fingers = { l: [[thumb bones], [index bones], ...], r: [...] }
const _fq = new THREE.Quaternion(), _ax = new THREE.Vector3();
function applyFingers(fingers, s, flip, restLocal) {
  for (const side of ['l', 'r']) {
    const sign = side === 'l' ? -1 : 1;
    fingers[side]?.forEach((chain, i) => {
      const curl = s.fingers[side][i] * s.fingW;
      if (!chain) return;
      for (const b of chain) {
        if (!b) continue;
        const r = restLocal.get(b);
        if (r) b.quaternion.copy(r);
        if (curl < 0.001) continue;
        if (i === 0) _ax.set(0, sign, 0); else _ax.set(0, 0, sign * flip);
        _fq.setFromAxisAngle(_ax, curl * (i === 0 ? 0.6 : 1.2));
        b.quaternion.multiply(_fq);
      }
    });
  }
}

// VRM 정규화 뼈대 → 리그
export function vrmBoneRig(vrm, holder) {
  const g = (n) => vrm.humanoid?.getNormalizedBoneNode(n) || null;
  const bones = {
    head: g('head'), neck: g('neck'), spine: g('spine'), chest: g('upperChest') || g('chest'),
    lua: g('leftUpperArm'), lla: g('leftLowerArm'), lhand: g('leftHand'),
    rua: g('rightUpperArm'), rla: g('rightLowerArm'), rhand: g('rightHand'),
    lul: g('leftUpperLeg'), lll: g('leftLowerLeg'), lfoot: g('leftFoot'),
    rul: g('rightUpperLeg'), rll: g('rightLowerLeg'), rfoot: g('rightFoot'),
  };
  const F = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
  const seg = (f) => (f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']);
  const fingers = { l: F.map((f) => seg(f).map((p) => g(`left${f}${p}`))), r: F.map((f) => seg(f).map((p) => g(`right${f}${p}`))) };
  const flip = vrm.meta?.metaVersion === '0' ? -1 : 1;
  return createBoneRig(holder, bones, { fingers, flip });
}

// 일반 .glb: 흔한 뼈 이름(Mixamo · KayKit · Blender 기본 등)으로 찾아요. 못 찾으면 null
export function guessBoneRig(model, holder) {
  const all = [];
  model.traverse((o) => { if (o.isBone) all.push(o); });
  if (all.length < 4) return null;
  const norm = (n) => n.toLowerCase().replace(/^mixamorig:?/, '').replace(/[\s_.:-]/g, '');
  const find = (...res) => {
    for (const re of res) {
      const b = all.find((o) => re.test(norm(o.name)));
      if (b) return b;
    }
    return null;
  };
  const side = (s) => (s === 'l' ? '(l|left)' : '(r|right)');
  const limb = (s, part) => new RegExp(`^(${side(s)}${part}|${part}${side(s)})$`);
  const bones = {
    head: find(/^head$/, /head$/),
    neck: find(/^neck$/),
    spine: find(/^spine$/, /^spine0?1$/),
    chest: find(/^(upperchest|chest|spine2|spine02)$/),
    lua: find(limb('l', 'upperarm'), limb('l', 'arm')),
    lla: find(limb('l', 'lowerarm'), limb('l', 'forearm')),
    lhand: find(limb('l', 'hand'), limb('l', 'wrist')),
    rua: find(limb('r', 'upperarm'), limb('r', 'arm')),
    rla: find(limb('r', 'lowerarm'), limb('r', 'forearm')),
    rhand: find(limb('r', 'hand'), limb('r', 'wrist')),
    lul: find(limb('l', 'upperleg'), limb('l', 'upleg'), limb('l', 'thigh')),
    lll: find(limb('l', 'lowerleg'), limb('l', 'leg'), limb('l', 'shin'), limb('l', 'calf')),
    lfoot: find(limb('l', 'foot')),
    rul: find(limb('r', 'upperleg'), limb('r', 'upleg'), limb('r', 'thigh')),
    rll: find(limb('r', 'lowerleg'), limb('r', 'leg'), limb('r', 'shin'), limb('r', 'calf')),
    rfoot: find(limb('r', 'foot')),
  };
  if (!bones.head && !bones.lua) return null;
  return createBoneRig(holder, bones);
}

// ---------------------------------------------------------------- 네트워크 전송 (DataChannel)
// 72바이트 고정: Int16 × 36 = [버전, 플래그, head(4), torso(4), lua, lla, rua, rla (3×4), face(4), 손가락 L(5), R(5)]
export const POSE_BYTES = 72;
const POSE_VER = 1;
const F_HEAD = 1, F_TORSO = 2, F_LARM = 4, F_RARM = 8, F_FACE = 16, F_LFING = 32, F_RFING = 64;
const Q = 32767;
const clamp1 = (v) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

export function encodePose(f) {
  const a = new Int16Array(36);
  a[0] = POSE_VER;
  let flags = 0, i = 2;
  const put = (v) => { a[i++] = Math.round(clamp1(v) * Q); };
  const putQ = (q, flag) => { if (q) { flags |= flag; put(q.x); put(q.y); put(q.z); put(q.w); } else i += 4; };
  const putV = (v) => { if (v) { put(v.x); put(v.y); put(v.z); } else i += 3; };
  putQ(f.head, F_HEAD);
  putQ(f.torso, F_TORSO);
  if (f.lua && f.lla) flags |= F_LARM;
  putV(flags & F_LARM ? f.lua : null); putV(flags & F_LARM ? f.lla : null);
  if (f.rua && f.rla) flags |= F_RARM;
  putV(flags & F_RARM ? f.rua : null); putV(flags & F_RARM ? f.rla : null);
  if (f.face) { flags |= F_FACE; put(f.face.blinkL); put(f.face.blinkR); put(f.face.jaw); put(f.face.smile); } else i += 4;
  for (const [side, flag] of [['l', F_LFING], ['r', F_RFING]]) {
    const arr = f.fingers?.[side];
    if (Array.isArray(arr) && arr.length === 5) { flags |= flag; arr.forEach(put); } else i += 5;
  }
  a[1] = flags;
  return a.buffer;
}

/** 받은 데이터 검증 + 복원. 형식이 하나라도 어긋나면 null */
export function decodePose(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength !== POSE_BYTES) return null;
  const a = new Int16Array(buf);
  if (a[0] !== POSE_VER) return null;
  const flags = a[1];
  if (flags < 0 || flags > 127) return null;
  let i = 2;
  const get = () => a[i++] / Q;
  const out = {};
  const getQ = (flag) => {
    if (!(flags & flag)) { i += 4; return null; }
    const q = new THREE.Quaternion(get(), get(), get(), get());
    const len = q.length();
    return len > 0.5 ? q.normalize() : null;
  };
  const getV = (on) => {
    if (!on) { i += 3; return null; }
    const v = new THREE.Vector3(get(), get(), get());
    return v.lengthSq() > 0.09 ? v.normalize() : null;
  };
  out.head = getQ(F_HEAD);
  out.torso = getQ(F_TORSO);
  out.lua = getV(flags & F_LARM); out.lla = getV(flags & F_LARM);
  out.rua = getV(flags & F_RARM); out.rla = getV(flags & F_RARM);
  if (!out.lua || !out.lla) out.lua = out.lla = null;
  if (!out.rua || !out.rla) out.rua = out.rla = null;
  if (flags & F_FACE) out.face = { blinkL: clamp01(get()), blinkR: clamp01(get()), jaw: clamp01(get()), smile: clamp01(get()) };
  else i += 4;
  const fing = {};
  for (const [side, flag] of [['l', F_LFING], ['r', F_RFING]]) {
    if (flags & flag) fing[side] = [get(), get(), get(), get(), get()].map(clamp01); else i += 5;
  }
  if (fing.l || fing.r) out.fingers = { l: fing.l || [0, 0, 0, 0, 0], r: fing.r || [0, 0, 0, 0, 0] };
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return out;
}
