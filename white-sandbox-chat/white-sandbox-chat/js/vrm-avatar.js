// VRM 아바타(.vrm) 지원
// - @pixiv/three-vrm 으로 읽어 사람 뼈대(humanoid) · 스프링 본(머리카락·치마 흔들림) · 표정(눈 깜빡임)을 사용
// - VRM 파일에는 보통 애니메이션이 없어서, 사람 뼈대에 서 있기(Idle) / 달리기 동작을 코드로 입혀요
// - three-vrm 은 .vrm 을 처음 쓸 때만 내려받아요 (일반 사용자는 영향 없음)
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { tr } from './i18n.js';

let libP = null;
const lib = () => (libP ||= import('@pixiv/three-vrm'));

/** blob URL 의 .vrm 을 읽어 VRM 인스턴스를 돌려줘요. VRM 이 아니면 에러 */
export async function loadVrm(url, timeoutMs = 60000) {
  const { VRMLoaderPlugin, VRMUtils } = await lib();
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout: vrm')), timeoutMs);
    loader.load(url, (g) => { clearTimeout(timer); resolve(g); }, undefined, (e) => { clearTimeout(timer); reject(e instanceof Error ? e : new Error('vrm load failed')); });
  });
  const vrm = gltf.userData.vrm;
  if (!vrm) throw new Error(tr('VRM 정보가 없는 파일이에요'));
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons?.(gltf.scene);
  VRMUtils.rotateVRM0(vrm); // VRM 0.x 는 뒤(-Z)를 보고 있어서 앞(+Z)으로 돌려요
  vrm.scene.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
  });
  return { vrm, VRMUtils };
}

export async function disposeVrm(vrm) {
  if (!vrm) return;
  const { VRMUtils } = await lib();
  VRMUtils.deepDispose(vrm.scene);
}

// ── 사람 뼈대 애니메이션 ──────────────────────────────────────────
// 회전 규칙(VRM 1.0 기준, 앞=+Z, 캐릭터 오른쪽=-X): 각 뼈의 기본 자세(T포즈)에서
//  팔 내리기: 오른팔 +z / 왼팔 -z,  다리 앞으로: -x,  무릎 굽힘: +x,  팔꿈치 앞으로 굽힘: 오른 +y / 왼 -y
// VRM 0.x 의 정규화 뼈대는 반대(앞=-Z)라서 x·z 회전 부호를 뒤집어요.
const BONES = {
  hips: 'hips', spine: 'spine', chest: 'chest', upperChest: 'upperChest', neck: 'neck', head: 'head',
  rShoulder: 'rightShoulder', lShoulder: 'leftShoulder', rUpperArm: 'rightUpperArm', lUpperArm: 'leftUpperArm',
  rLowerArm: 'rightLowerArm', lLowerArm: 'leftLowerArm', rHand: 'rightHand', lHand: 'leftHand',
  rUpperLeg: 'rightUpperLeg', lUpperLeg: 'leftUpperLeg', rLowerLeg: 'rightLowerLeg', lLowerLeg: 'leftLowerLeg',
  rFoot: 'rightFoot', lFoot: 'leftFoot',
};

function idlePose(t) {
  const ph = (t / 4) * Math.PI * 2;
  const s = Math.sin;
  const roll = 0.018 * s(ph);
  return {
    hipsPos: [0.008 * s(ph), -0.004 + 0.003 * s(2 * ph), 0],
    hips: [0, 0, roll],
    spine: [0.01 + 0.012 * s(2 * ph), 0, -roll * 0.6],
    chest: [0.012 * s(2 * ph + 0.6), 0, -roll * 0.4],
    neck: [0.02, 0, 0],
    head: [-0.02 + 0.025 * s(2 * ph + 1.3), 0.07 * s(ph + 0.8), 0.02 * s(ph)],
    rShoulder: [0, 0, 0.14], lShoulder: [0, 0, -0.14],
    rUpperArm: [-0.05, 0.25, 1.2 + 0.012 * s(2 * ph)], lUpperArm: [-0.05, -0.25, -1.2 - 0.012 * s(2 * ph)],
    rLowerArm: [0, 0.3 + 0.03 * s(2 * ph + 0.5), 0], lLowerArm: [0, -0.3 - 0.03 * s(2 * ph + 0.5), 0],
    rHand: [0, 0.1, 0.12], lHand: [0, -0.1, -0.12],
    rUpperLeg: [-0.01, 0, -roll], lUpperLeg: [-0.01, 0, -roll],
    rLowerLeg: [0.02, 0, 0], lLowerLeg: [0.02, 0, 0],
    rFoot: [-0.01, 0, 0], lFoot: [-0.01, 0, 0],
  };
}

function runPose(ph) {
  const s = Math.sin, c = Math.cos;
  const sR = s(ph), sL = s(ph + Math.PI);
  const knee = (p) => 0.28 + 1.15 * Math.pow(Math.max(0, c(p + 0.35)), 2);
  return {
    hipsPos: [0, -0.045 * c(ph) ** 2 - 0.02, 0],
    hips: [0.05, 0.14 * sR, 0.03 * c(2 * ph)],
    spine: [0.06, -0.08 * sR, 0],
    chest: [0.06 + 0.02 * c(2 * ph), -0.14 * sR, 0],
    neck: [-0.04, 0.08 * sR, 0],
    head: [-0.04 - 0.015 * c(2 * ph), 0.06 * sR, 0],
    rShoulder: [0.08 * sR, 0, 0.18], lShoulder: [0.08 * sL, 0, -0.18],
    rUpperArm: [0.6 * sR - 0.05, 0.25, 1.25], lUpperArm: [0.6 * sL - 0.05, -0.25, -1.25],
    rLowerArm: [0, 1.25 - 0.2 * sR, 0], lLowerArm: [0, -(1.25 - 0.2 * sL), 0],
    rHand: [0, 0, 0.15], lHand: [0, 0, -0.15],
    rUpperLeg: [-0.62 * sR - 0.16, 0, 0], lUpperLeg: [-0.62 * sL - 0.16, 0, 0],
    rLowerLeg: [knee(ph), 0, 0], lLowerLeg: [knee(ph + Math.PI), 0, 0],
    rFoot: [0.25 * sR - 0.2 * Math.max(0, -sR), 0, 0], lFoot: [0.25 * sL - 0.2 * Math.max(0, -sL), 0, 0],
  };
}

/** VRM 에 서 있기/달리기 동작 · 눈 깜빡임을 입히는 애니메이터 */
export function createVrmAnimator(vrm, THREE) {
  const flip = vrm.meta?.metaVersion === '0' ? -1 : 1;
  const nodes = {};
  for (const [k, name] of Object.entries(BONES)) nodes[k] = vrm.humanoid?.getNormalizedBoneNode(name) || null;
  const hipsRest = nodes.hips ? nodes.hips.position.clone() : null;
  // 엉덩이 들썩임 크기를 엉덩이 높이에 맞춰요 (위 수치는 엉덩이 높이 0.8 기준)
  const scale = hipsRest && hipsRest.y > 0.2 ? hipsRest.y / 0.8 : 1;
  const qx = new THREE.Quaternion(), qy = new THREE.Quaternion(), qz = new THREE.Quaternion();
  const ax = new THREE.Vector3(1, 0, 0), ay = new THREE.Vector3(0, 1, 0), az = new THREE.Vector3(0, 0, 1);
  let blinkT = 2 + Math.random() * 3, blinkV = 0;

  function setRot(node, x, y, z) {
    // 적용 순서: z → y → x (부모 축 기준) — 리깅 스크립트와 같은 규칙
    qx.setFromAxisAngle(ax, x * flip);
    qy.setFromAxisAngle(ay, y);
    qz.setFromAxisAngle(az, z * flip);
    node.quaternion.copy(qx).multiply(qy).multiply(qz);
  }

  // post: 기본 동작을 입힌 뒤 vrm.update 직전에 호출 (트래킹 · 이모트 덮어쓰기용)
  return function update(dt, walk, phase, time, post) {
    const a = idlePose(time), b = runPose(phase);
    for (const k of Object.keys(BONES)) {
      const n = nodes[k];
      if (!n || !a[k]) continue;
      const pa = a[k], pb = b[k];
      setRot(n, pa[0] + (pb[0] - pa[0]) * walk, pa[1] + (pb[1] - pa[1]) * walk, pa[2] + (pb[2] - pa[2]) * walk);
    }
    if (nodes.hips && hipsRest) {
      const pa = a.hipsPos, pb = b.hipsPos;
      nodes.hips.position.set(
        hipsRest.x + (pa[0] + (pb[0] - pa[0]) * walk) * scale * flip,
        hipsRest.y + (pa[1] + (pb[1] - pa[1]) * walk) * scale,
        hipsRest.z,
      );
    }
    // 눈 깜빡임
    blinkT -= dt;
    if (blinkT < 0) { blinkV = 1; blinkT = 2.5 + Math.random() * 3.5; }
    blinkV = Math.max(0, blinkV - dt * 7);
    vrm.expressionManager?.setValue('blink', Math.sin(Math.min(1, blinkV) * Math.PI));
    post?.();
    vrm.update(dt);
  };
}
