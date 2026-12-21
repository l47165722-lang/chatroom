// 뼈대(스킨)가 없는 "T자 포즈 사람 모델"에 걷기 모션을 주는 보조 모듈
// - 모델을 분석해 앞쪽(+Z)을 바라보게 돌리고
// - 정점 셰이더에서 다리·팔·머리카락을 부위별로 휘어 아이들(팔 내림)/걷기 포즈를 만들어요.
// 스켈레톤이 있거나 사람 모양(팔 벌린 포즈)이 아니면 null 을 돌려주고, 기존 방식(통통 걷기)을 그대로 써요.
import * as THREE from 'three';

const GLSL = /* glsl */ `
uniform vec3 wsO; uniform float wsScale; uniform vec3 wsAxF; uniform vec3 wsAxA;
uniform float wsWalk; uniform float wsPhase; uniform float wsTime;
vec2 wsRot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
// q = (앞뒤 f, 높이 h, 좌우 a): 키를 1 로 맞춘 좌표. f 가 +면 앞쪽
void wsBend(inout vec3 pos, inout vec3 nor) {
  vec3 d = pos - wsO;
  vec3 q = vec3(dot(d, wsAxF), d.y, dot(d, wsAxA)) / wsScale;
  vec3 n = vec3(dot(nor, wsAxF), nor.y, dot(nor, wsAxA));
  vec3 q0 = q;
  float s = sin(wsPhase) * wsWalk;
  float side = smoothstep(-0.012, 0.012, q0.z) * 2.0 - 1.0;   // 한쪽 +1 / 반대쪽 -1
  float aa = abs(q0.z);

  // ── 팔: 어깨를 축으로 아래로 내려(T포즈 해제) 두고, 걸을 때 다리와 반대로 흔들어요
  // 어깨 근처는 넓게 천천히 휘어서(여러 뼈가 나눠 맡는 것처럼) 겨드랑이·어깨가 늘어나지 않게 해요
  float armW = smoothstep(0.085, 0.24, aa) * smoothstep(0.56, 0.70, q0.y) * (1.0 - smoothstep(0.84, 0.92, q0.y))
             * smoothstep(-0.115, -0.098, q0.x);
  if (armW > 0.0) {
    float lower = 1.36 * armW;
    float swing = -s * 0.55 * side * armW;
    vec2 piv = vec2(0.745, 0.085);                 // (h, |a|) 어깨
    vec2 r = wsRot(vec2(q0.y, aa) - piv, lower);  // 바깥(+a) 방향 → 아래(-h)
    vec2 fh = wsRot(vec2(q0.x, r.x), swing);      // (f, 어깨 기준 높이) 앞뒤 흔들기
    q.x = fh.x; q.y = piv.x + fh.y; q.z = side * (piv.y + r.y);
    vec2 nr = wsRot(vec2(n.y, abs(n.z)), lower);
    float nz = nr.y * sign(n.z + 1e-6);
    vec2 nf = wsRot(vec2(n.x, nr.x), swing);
    n = vec3(nf.x, nf.y, nz);
  }

  // ── 다리: 엉덩이 축으로 앞뒤 스윙, 뒤로 가는 다리는 무릎을 접어요
  float legW = smoothstep(0.495, 0.37, q0.y) * (1.0 - smoothstep(0.10, 0.14, aa)) * smoothstep(-0.075, -0.055, q0.x);
  if (legW > 0.0) {
    float ang = s * 0.62 * side * legW;
    float bend = -max(0.0, -s * side) * 0.7 * legW;
    vec2 hip = vec2(0.0, 0.49);
    vec2 kn = vec2(0.0, 0.25 - 0.49);
    float kw = smoothstep(0.30, 0.20, q0.y);
    vec2 r = q0.xy - hip;
    vec2 thigh = wsRot(r, ang);
    vec2 shin = wsRot(kn, ang) + wsRot(r - kn, ang + bend);
    vec2 res = mix(thigh, shin, kw);
    q.x = res.x + hip.x; q.y = res.y + hip.y;
    n.xy = wsRot(n.xy, ang + bend * kw);
  }

  // ── 뒤로 늘어진 머리카락: 걸음에 맞춰 살랑살랑
  float hairW = smoothstep(-0.085, -0.115, q0.x) * smoothstep(0.9, 0.55, q0.y) * smoothstep(0.04, 0.09, aa) * (1.0 - armW);
  if (hairW > 0.0) {
    float k = (0.9 - q0.y) * hairW;
    q.x += (sin(wsPhase * 0.5 + q0.y * 5.0) * 0.03 * wsWalk + sin(wsTime * 1.4 + q0.y * 4.0 + side) * 0.006) * k;
    q.z += side * sin(wsTime * 1.1 + q0.y * 3.0) * 0.004 * k;
  }

  pos = wsO + (q.x * wsAxF + vec3(0.0, q.y, 0.0) + q.z * wsAxA) * wsScale;
  nor = normalize(n.x * wsAxF + vec3(0.0, n.y, 0.0) + n.z * wsAxA);
}
`;

/** 사람 모양(팔 벌린 T포즈) 단일 정적 메쉬인지 살펴보고 걷기 리그를 만들어요. 아니면 null */
export function prepareStaticRig(model) {
  let skinned = false; const meshes = [];
  model.traverse((o) => { if (o.isSkinnedMesh) skinned = true; if (o.isMesh) meshes.push(o); });
  if (skinned || meshes.length !== 1) return null;
  const mesh = meshes[0];
  if (Array.isArray(mesh.material) || !mesh.geometry?.attributes?.position) return null;
  const pos = mesh.geometry.attributes.position;
  if (pos.count < 500) return null;
  // 메쉬 로컬 → 모델 로컬 변환이 크기·평행이동만 있어야 (회전이 있으면 포기)
  model.updateMatrixWorld(true);
  const rel = new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(mesh.matrixWorld);
  const e = rel.elements;
  const offDiag = Math.abs(e[1]) + Math.abs(e[2]) + Math.abs(e[4]) + Math.abs(e[6]) + Math.abs(e[8]) + Math.abs(e[9]);
  if (offDiag > 1e-4) return null;

  // 지오메트리 공간에서 분석
  const box = new THREE.Box3().setFromBufferAttribute(pos);
  const size = box.getSize(new THREE.Vector3());
  const H = size.y;
  if (!(H > 0)) return null;
  const armAxis = size.x > size.z ? 'x' : 'z';
  const faceAxis = armAxis === 'x' ? 'z' : 'x';
  const span = size[armAxis], depth = size[faceAxis];
  if (span / H < 0.55 || span / depth < 1.6 || H / depth < 1.4) return null; // 팔을 벌린 사람 모양이 아니에요

  const cArm = (box.min[armAxis] + box.max[armAxis]) / 2;
  // 몸통(다리 높이대)의 앞뒤 중심, 발끝 방향으로 "앞" 판정
  const step = Math.max(1, Math.floor(pos.count / 60000));
  let sumLeg = 0, nLeg = 0;
  for (let i = 0; i < pos.count; i += step) {
    const h = (pos.getY(i) - box.min.y) / H;
    const a = Math.abs((armAxis === 'x' ? pos.getX(i) : pos.getZ(i)) - cArm) / H;
    if (h > 0.12 && h < 0.40 && a < 0.12) { sumLeg += faceAxis === 'x' ? pos.getX(i) : pos.getZ(i); nLeg++; }
  }
  if (nLeg < 50) return null;
  const legC = sumLeg / nLeg;
  let toeMax = -Infinity, toeMin = Infinity;
  for (let i = 0; i < pos.count; i += step) {
    const h = (pos.getY(i) - box.min.y) / H;
    if (h > 0.05) continue;
    const f = (faceAxis === 'x' ? pos.getX(i) : pos.getZ(i)) - legC;
    if (f > toeMax) toeMax = f; if (f < toeMin) toeMin = f;
  }
  const faceSign = toeMax > -toeMin ? 1 : -1; // 발이 더 길게 뻗은 쪽이 앞

  // 모델 전체를 "앞 = +Z" 로 회전 (지오메트리 축 → 월드 축)
  // faceAxis=x,+ → y축 -90° / x,- → +90° / z,+ → 0 / z,- → 180°
  const ry = faceAxis === 'x' ? (faceSign > 0 ? -Math.PI / 2 : Math.PI / 2) : (faceSign > 0 ? 0 : Math.PI);
  model.rotation.y = ry;

  const axF = new THREE.Vector3(); axF[faceAxis] = faceSign;
  const axA = new THREE.Vector3(); axA[armAxis] = 1;
  const O = new THREE.Vector3(); O[faceAxis] = legC; O[armAxis] = cArm; O.y = box.min.y;

  const uniforms = {
    wsO: { value: O }, wsScale: { value: H }, wsAxF: { value: axF }, wsAxA: { value: axA },
    wsWalk: { value: 0 }, wsPhase: { value: 0 }, wsTime: { value: 0 },
  };
  const inject = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = GLSL + shader.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 wsPos = position; wsBend(wsPos, objectNormal);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 wsNoUse = normal; transformed = position; wsBend(transformed, wsNoUse);');
  };
  const depthInject = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = GLSL + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 wsNoUse = normal; transformed = position; wsBend(transformed, wsNoUse);');
  };
  mesh.material = mesh.material.clone(); // 아바타마다 따로 움직이도록 머티리얼을 분리
  mesh.material.onBeforeCompile = inject;
  mesh.material.customProgramCacheKey = () => 'wsbend-v1';
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depthMat.onBeforeCompile = depthInject;
  depthMat.customProgramCacheKey = () => 'wsbend-depth-v1';
  mesh.customDepthMaterial = depthMat;
  mesh.frustumCulled = false;

  return {
    set(walk, phase, time) { uniforms.wsWalk.value = walk; uniforms.wsPhase.value = phase; uniforms.wsTime.value = time; },
  };
}
