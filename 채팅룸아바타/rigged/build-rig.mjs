// 미쿠 T포즈 정적 메쉬 → 뼈대 + 스킨 가중치 + Idle/Run 애니메이션이 들어간 glb 로 변환
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import fs from 'node:fs';

const SRC = process.argv[2];
const OUT = process.argv[3];
if (!SRC || !OUT) {
  console.error('Usage: node build-rig.mjs <input.glb> <output.glb>');
  process.exit(1);
}
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(SRC);
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const meshNode = root.listNodes().find((n) => n.getMesh());
const prim = meshNode.getMesh().listPrimitives()[0];

// ── 좌표 변환: 원본(앞=+x, 좌우=z, 키 -1..1) → glTF 표준(앞=+Z, 위=+Y, 발바닥 y=0, 키 1.6)
const S = 0.8, CX = 0.13;
const T = ([x, y, z]) => [-z * S, (y + 1) * S, (x - CX) * S];

// ── 관절 위치 (원본 좌표에서 측정, s = 원본 z 부호. 원본 +z = 캐릭터 오른쪽 = 새 좌표 -X)
const J = {};
const def = (name, parent, p) => { J[name] = { name, parent, pOld: p, p: T(p) }; };
def('Hips', null, [0.14, 0.0, 0]);
def('Spine', 'Hips', [0.14, 0.17, 0]);
def('Chest', 'Spine', [0.17, 0.36, 0]);
def('Neck', 'Chest', [0.13, 0.62, 0]);
def('Head', 'Neck', [0.12, 0.70, 0]);
const END = { Head: [0.12, 1.0, 0] };
for (const [S_, s] of [['R', 1], ['L', -1]]) {
  def(`Clavicle${S_}`, 'Chest', [0.14, 0.59, 0.04 * s]);
  def(`UpperArm${S_}`, `Clavicle${S_}`, [0.10, 0.585, 0.155 * s]);
  def(`LowerArm${S_}`, `UpperArm${S_}`, [0.09, 0.57, 0.41 * s]);
  def(`Hand${S_}`, `LowerArm${S_}`, [0.095, 0.55, 0.635 * s]);
  END[`Hand${S_}`] = [0.095, 0.565, 0.75 * s];
  def(`UpperLeg${S_}`, 'Hips', [0.13, -0.03, 0.10 * s]);
  def(`LowerLeg${S_}`, `UpperLeg${S_}`, [0.078, -0.47, 0.152 * s]);
  def(`Foot${S_}`, `LowerLeg${S_}`, [0.07, -0.86, 0.166 * s]);
  END[`Foot${S_}`] = [0.24, -0.985, 0.17 * s];
  const tail = [[-0.06, 0.86, 0.19], [-0.11, 0.54, 0.225], [-0.13, 0.24, 0.33], [-0.18, -0.02, 0.42], [-0.175, -0.3, 0.41]];
  tail.forEach((p, i) => def(`Tail${S_}${i}`, i ? `Tail${S_}${i - 1}` : 'Head', [p[0], p[1], p[2] * s]));
  END[`Tail${S_}4`] = [-0.17, -0.56, 0.33 * s];
}
const names = Object.keys(J);
const idx = Object.fromEntries(names.map((n, i) => [n, i]));
// 각 뼈의 선분(머리→자식 관절, 원본 좌표)
const childOf = {};
for (const n of names) if (J[n].parent && !childOf[J[n].parent]) childOf[J[n].parent] = n;
childOf.Chest = 'Neck'; childOf.Hips = 'Spine';
const seg = names.map((n) => [J[n].pOld, END[n] || J[childOf[n]].pOld]);

function segDist(p, [a, b]) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const L = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  let t = L ? (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L : 0;
  t = Math.max(0, Math.min(1, t));
  const d = [ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t];
  return Math.hypot(d[0], d[1], d[2]);
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ── 정점별 스킨 가중치
const posA = prim.getAttribute('POSITION').getArray();
const norA = prim.getAttribute('NORMAL').getArray();
const N = posA.length / 3;
const joints = new Uint8Array(N * 4);
const weights = new Uint16Array(N * 4);
const counts = {};
const armPoly = (s) => [J[`UpperArm${s}`].pOld, J[`LowerArm${s}`].pOld, J[`Hand${s}`].pOld, END[`Hand${s}`]];

for (let i = 0; i < N; i++) {
  const p = [posA[i * 3], posA[i * 3 + 1], posA[i * 3 + 2]];
  const [x, y, z] = p;
  const S_ = z >= 0 ? 'R' : 'L';
  const az = Math.abs(z);
  let cands; let region;
  const backLimit = (y > -0.05 && y < 0.22) ? -0.088 : -0.065;
  const poly = armPoly(S_);
  const armD = Math.min(segDist(p, [poly[0], poly[1]]), segDist(p, [poly[1], poly[2]]), segDist(p, [poly[2], poly[3]]));
  // 팔(소매 포함)은 x 0.03~0.15 에 모여 있고, 같은 높이의 머리카락은 x < 0 (뒤쪽)이에요
  const isArm = az > 0.14 && x > 0.005 && y > 0.44 && y < 0.70 && armD < 0.1;
  if ((x < backLimit && az > 0.11 && y < 0.82) || (!isArm && x < 0.005 && az > 0.15 && y > 0.2 && y < 0.82)) {
    region = 'tail';
    cands = [0, 1, 2, 3, 4].map((k) => `Tail${S_}${k}`);
    if (y > 0.55) cands.push('Head');
  } else if (y >= 0.655 && !isArm) {
    region = 'head';
    cands = ['Neck', 'Head', `Tail${S_}0`, 'Chest'];
  } else if (isArm) {
    region = 'arm';
    cands = ['Chest', `Clavicle${S_}`, `UpperArm${S_}`, `LowerArm${S_}`, `Hand${S_}`];
  } else if (y < -0.03) {
    region = 'leg';
    cands = ['Hips', `UpperLeg${S_}`, `LowerLeg${S_}`, `Foot${S_}`];
  } else if (y < 0.22) {
    region = 'skirt';
    cands = ['Hips', 'Spine'];
  } else {
    region = 'torso';
    cands = ['Hips', 'Spine', 'Chest', 'Neck', 'ClavicleR', 'ClavicleL', 'UpperArmR', 'UpperArmL'];
  }
  counts[region] = (counts[region] || 0) + 1;
  // 거리 기반 가중치 (가까운 뼈일수록 크게, 관절 근처에서는 자연스럽게 섞임)
  let ws = cands.map((n) => { const d = segDist(p, seg[idx[n]]); return [idx[n], 1 / Math.pow(d + 0.012, 4)]; });
  if (region === 'skirt') {
    // 치마는 골반을 따라가되, 아래쪽은 같은 쪽 허벅지를 조금 따라가요
    const sum = ws.reduce((a, b) => a + b[1], 0);
    ws = ws.map(([j, w]) => [j, w / sum]);
    const f = 0.42 * smooth(0.16, -0.03, y);
    const r = smooth(-0.11, 0.11, z); // 원본 +z = R
    ws = ws.map(([j, w]) => [j, w * (1 - f)]);
    ws.push([idx.UpperLegR, f * r], [idx.UpperLegL, f * (1 - r)]);
  }
  ws.sort((a, b) => b[1] - a[1]);
  ws = ws.slice(0, 4);
  const tot = ws.reduce((a, b) => a + b[1], 0) || 1;
  let acc = 0;
  const q = ws.map(([j, w]) => [j, Math.round((w / tot) * 65535)]);
  for (const e of q) acc += e[1];
  q[0][1] += 65535 - acc; // 합계를 정확히 1로
  for (let k = 0; k < 4; k++) {
    joints[i * 4 + k] = q[k] ? q[k][0] : 0;
    weights[i * 4 + k] = q[k] ? q[k][1] : 0;
  }
}
console.log('regions', counts);

// ── 정점·노멀 좌표 변환 (구움)
const newPos = new Float32Array(N * 3), newNor = new Float32Array(N * 3);
for (let i = 0; i < N; i++) {
  const t = T([posA[i * 3], posA[i * 3 + 1], posA[i * 3 + 2]]);
  newPos.set(t, i * 3);
  newNor.set([-norA[i * 3 + 2], norA[i * 3 + 1], norA[i * 3]], i * 3);
}
prim.getAttribute('POSITION').setArray(newPos);
prim.getAttribute('NORMAL').setArray(newNor);
prim.setAttribute('JOINTS_0', doc.createAccessor('joints').setType('VEC4').setArray(joints).setBuffer(buffer));
prim.setAttribute('WEIGHTS_0', doc.createAccessor('weights').setType('VEC4').setArray(weights).setNormalized(true).setBuffer(buffer));
meshNode.setScale([1, 1, 1]).setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setName('Miku');

// ── 뼈대 노드
const scene = root.listScenes()[0];
const armature = doc.createNode('Armature');
scene.addChild(armature);
const nodes = {};
for (const n of names) {
  const j = J[n];
  const parentP = j.parent ? J[j.parent].p : [0, 0, 0];
  nodes[n] = doc.createNode(n).setTranslation([j.p[0] - parentP[0], j.p[1] - parentP[1], j.p[2] - parentP[2]]);
  (j.parent ? nodes[j.parent] : armature).addChild(nodes[n]);
}
const ibm = new Float32Array(names.length * 16);
names.forEach((n, i) => {
  const p = J[n].p;
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16);
});
const skin = doc.createSkin('MikuSkin').setSkeleton(nodes.Hips)
  .setInverseBindMatrices(doc.createAccessor('ibm').setType('MAT4').setArray(ibm).setBuffer(buffer));
for (const n of names) skin.addJoint(nodes[n]);
meshNode.setSkin(skin);

// ── 애니메이션
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qx = (r) => [Math.sin(r / 2), 0, 0, Math.cos(r / 2)];
const qy = (r) => [0, Math.sin(r / 2), 0, Math.cos(r / 2)];
const qz = (r) => [0, 0, Math.sin(r / 2), Math.cos(r / 2)];
// 회전 적용 순서: z → y → x (부모 축 기준으로 마지막이 x)
const rot = ({ x = 0, y = 0, z = 0 }) => qmul(qx(x), qmul(qy(y), qz(z)));

function makeClip(name, dur, fps, poseFn) {
  const anim = doc.createAnimation(name);
  const frames = Math.round(dur * fps);
  const times = new Float32Array(frames + 1);
  for (let f = 0; f <= frames; f++) times[f] = (f / frames) * dur;
  const input = doc.createAccessor(name + '_t').setType('SCALAR').setArray(times).setBuffer(buffer);
  const tracks = {};
  for (let f = 0; f <= frames; f++) {
    const ph = (f / frames) * Math.PI * 2;
    const pose = poseFn(ph);
    for (const [bone, v] of Object.entries(pose)) {
      if (bone === 'HipsPos') { (tracks.HipsPos ||= []).push(...v); continue; }
      (tracks[bone] ||= []).push(...rot(v));
    }
  }
  for (const [bone, arr] of Object.entries(tracks)) {
    const isPos = bone === 'HipsPos';
    const node = nodes[isPos ? 'Hips' : bone];
    const out = doc.createAccessor(`${name}_${bone}`).setType(isPos ? 'VEC3' : 'VEC4').setArray(new Float32Array(arr)).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(out).setInterpolation('LINEAR');
    anim.addSampler(sampler);
    anim.addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(isPos ? 'translation' : 'rotation').setSampler(sampler));
  }
  return anim;
}
const H0 = J.Hips.p;
const sin = Math.sin, cos = Math.cos;
const tails = (pose, fn) => { for (const S_ of ['R', 'L']) for (let k = 0; k < 5; k++) pose[`Tail${S_}${k}`] = fn(S_ === 'R' ? -1 : 1, k); };

// Idle: 숨쉬기 · 무게중심 살짝 이동 · 고개 · 머리카락 하늘하늘
makeClip('Idle', 4, 30, (ph) => {
  const roll = 0.018 * sin(ph);
  const pose = {
    HipsPos: [H0[0] + 0.008 * sin(ph), H0[1] - 0.004 + 0.003 * sin(2 * ph), H0[2]],
    Hips: { z: roll },
    Spine: { x: 0.01 + 0.012 * sin(2 * ph), z: -roll * 0.6 },
    Chest: { x: 0.012 * sin(2 * ph + 0.6), z: -roll * 0.4 },
    Neck: { x: 0.02 },
    Head: { y: 0.07 * sin(ph + 0.8), x: -0.02 + 0.025 * sin(2 * ph + 1.3), z: 0.02 * sin(ph) },
    ClavicleR: { z: 0.27 }, ClavicleL: { z: -0.27 },
    UpperArmR: { z: 1.36 + 0.01 * sin(2 * ph), y: 0.6, x: -0.04 }, UpperArmL: { z: -1.36 - 0.01 * sin(2 * ph), y: -0.6, x: -0.04 },
    LowerArmR: { y: 1.1 + 0.03 * sin(2 * ph + 0.5) }, LowerArmL: { y: -1.1 - 0.03 * sin(2 * ph + 0.5) },
    HandR: { z: 0.12, y: 0.1 }, HandL: { z: -0.12, y: -0.1 },
    UpperLegR: { z: -roll, x: -0.01 }, UpperLegL: { z: -roll, x: -0.01 },
    LowerLegR: { x: 0.02 }, LowerLegL: { x: 0.02 },
    FootR: { x: -0.01 }, FootL: { x: -0.01 },
  };
  tails(pose, (s, k) => ({ x: 0.015 + 0.025 * sin(ph - 0.5 * k), z: s * 0.035 * sin(ph - 0.6 * k + 0.4) - roll * (k ? 0.3 : 0) }));
  return pose;
});

// Run: 이동 속도(빠른 편)에 맞춘 가벼운 달리기 (발이 미끄러져 보이지 않게)
makeClip('Run', 0.56, 60, (ph) => {
  const sR = sin(ph), sL = sin(ph + Math.PI);
  const knee = (p) => 0.28 + 1.15 * Math.pow(Math.max(0, cos(p + 0.35)), 2);
  const pose = {
    HipsPos: [H0[0], H0[1] - 0.045 * cos(ph) ** 2 - 0.02, H0[2]],
    Hips: { y: 0.14 * sR, z: 0.03 * cos(2 * ph), x: 0.05 },
    Spine: { x: 0.06, y: -0.08 * sR },
    Chest: { x: 0.06 + 0.02 * cos(2 * ph), y: -0.14 * sR },
    Neck: { y: 0.08 * sR, x: -0.04 },
    Head: { y: 0.06 * sR, x: -0.04 - 0.015 * cos(2 * ph) },
    ClavicleR: { z: 0.2, x: 0.08 * sR }, ClavicleL: { z: -0.2, x: 0.08 * sL },
    UpperArmR: { z: 1.32, y: 0.25, x: 0.6 * sR - 0.05 }, UpperArmL: { z: -1.32, y: -0.25, x: 0.6 * sL - 0.05 },
    LowerArmR: { y: 1.25 - 0.2 * sR }, LowerArmL: { y: -(1.25 - 0.2 * sL) },
    HandR: { z: 0.15 }, HandL: { z: -0.15 },
    UpperLegR: { x: -0.62 * sR - 0.16 }, UpperLegL: { x: -0.62 * sL - 0.16 },
    LowerLegR: { x: knee(ph) }, LowerLegL: { x: knee(ph + Math.PI) },
    FootR: { x: 0.25 * sR - 0.2 * Math.max(0, -sR) }, FootL: { x: 0.25 * sL - 0.2 * Math.max(0, -sL) },
  };
  tails(pose, (s, k) => ({ x: (k ? 0.035 : 0.06) + 0.03 * sin(2 * ph - 0.7 * k), z: s * 0.012 + 0.03 * sin(ph - 0.6 * k) }));
  return pose;
});

await io.write(OUT, doc);
const st = fs.statSync(OUT);
console.log('wrote', OUT, (st.size / 1e6).toFixed(1) + 'MB', 'bones', names.length);
