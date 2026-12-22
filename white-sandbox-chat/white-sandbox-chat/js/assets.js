// 외부 .glb 에셋 카탈로그 + 로더 + 리소스 해제 도우미
// 파일을 아래 경로에 넣기만 하면 자동으로 적용됩니다. 없거나 로딩에 실패하면 내장 폴백으로 대체돼요.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { isCustomId, getFileUrl } from './library.js';
import { tr } from './i18n.js';

export const AVATAR_BASE = 'public/models/avatars/';
export const MAP_BASE = 'public/models/maps/';

// ---------------------------------------------------------------- 아바타 카탈로그
// id 는 DB 보안 규칙(소문자/숫자/하이픈, 24자 이하)을 따라야 해요.
// animFiles: 캐릭터 파일에 애니메이션이 들어 있지 않은 팩(KayKit 등)용 공용 리그 애니메이션 파일(선택)
const KAYKIT_ANIMS = ['kaykit_rig_general.glb', 'kaykit_rig_movement.glb'];
export const AVATAR_MODELS = [
  { id: 'mini', label: tr('미니미'), builtin: true },
  { id: 'kaykit-knight', label: tr('기사'), pack: 'KayKit', file: 'kaykit_knight.glb', animFiles: KAYKIT_ANIMS },
  { id: 'kaykit-barbarian', label: tr('바바리안'), pack: 'KayKit', file: 'kaykit_barbarian.glb', animFiles: KAYKIT_ANIMS },
  { id: 'kaykit-mage', label: tr('마법사'), pack: 'KayKit', file: 'kaykit_mage.glb', animFiles: KAYKIT_ANIMS },
  { id: 'kaykit-rogue', label: tr('도적'), pack: 'KayKit', file: 'kaykit_rogue.glb', animFiles: KAYKIT_ANIMS },
  { id: 'kenney-a', label: tr('케니 A'), pack: 'Kenney', file: 'kenney_character_a.glb' },
  { id: 'kenney-b', label: tr('케니 B'), pack: 'Kenney', file: 'kenney_character_b.glb' },
  { id: 'kenney-c', label: tr('케니 C'), pack: 'Kenney', file: 'kenney_character_c.glb' },
  { id: 'quaternius-a', label: tr('쿼터니우스 A'), pack: 'Quaternius', file: 'quaternius_character_a.glb' },
  { id: 'quaternius-b', label: tr('쿼터니우스 B'), pack: 'Quaternius', file: 'quaternius_character_b.glb' },
];
export const avatarModel = (id) => AVATAR_MODELS.find((m) => m.id === id) || AVATAR_MODELS[0];
// 사용자가 직접 올린 .glb (이 브라우저에만 저장돼 있어요)
export { isCustomId };
export const customAvatarUrl = (id) => getFileUrl(id);
// 공유 저장소에 올린 아바타 (주인 uid + id 로만 주소를 만들어요)
export { isSharedId, sharedAvatarUrl } from './storage.js';
export const avatarUrl = (m, file = m.file) => AVATAR_BASE + file;

// ---------------------------------------------------------------- 맵 소품 키트
// 테마별로 "종류(kind) → .glb 파일들" 을 지정하면, 해당 종류의 내장 폴백 소품이 .glb 로 교체돼요.
// h: 모델을 맞출 높이(m). 여러 파일이면 위치마다 번갈아 사용합니다.
export const MAP_KITS = {
  forest: {
    pine: { files: ['forest/pine.glb'], h: 3.6 },
    oak: { files: ['forest/tree.glb'], h: 3.0 },
    rock: { files: ['forest/rock.glb'], h: 0.9 },
    logbench: { files: ['forest/log_bench.glb'], h: 0.75 },
    bush: { files: ['forest/bush.glb'], h: 0.7 },
    stump: { files: ['forest/stump.glb'], h: 0.5 },
  },
  city: {
    building: { files: ['city/building_a.glb', 'city/building_b.glb', 'city/building_c.glb'], h: 8 },
    lamp: { files: ['city/streetlight.glb'], h: 2.8 },
    bench: { files: ['city/bench.glb'], h: 0.9 },
    tree: { files: ['city/tree.glb'], h: 2.6 },
    car: { files: ['city/car.glb'], h: 1.2 },
  },
  ocean: {
    palm: { files: ['ocean/palm.glb'], h: 4.2 },
    parasol: { files: ['ocean/parasol.glb'], h: 2.2 },
    lounger: { files: ['ocean/lounger.glb'], h: 0.8 },
    rock: { files: ['ocean/rock.glb'], h: 1.0 },
  },
};

// ---------------------------------------------------------------- 로더
const loader = new GLTFLoader();
const cache = new Map(); // url -> Promise<gltf>

export function loadModel(url, timeoutMs = 20000) {
  if (cache.has(url)) return cache.get(url);
  const p = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout: ' + url)), timeoutMs);
    loader.load(url, (g) => { clearTimeout(timer); resolve(g); }, undefined, (e) => { clearTimeout(timer); reject(e instanceof Error ? e : new Error('load failed: ' + url)); });
  });
  cache.set(url, p);
  p.catch(() => {}); // 실패는 호출한 쪽에서 처리 (미처리 거부 경고 방지)
  return p;
}

// 파일이 실제로 있는지 가볍게 확인 (404/HTML 응답이면 없는 것으로 취급)
const probeCache = new Map();
export function probeFile(url) {
  if (!probeCache.has(url)) {
    probeCache.set(url, fetch(url, { method: 'HEAD', cache: 'no-cache' })
      .then((r) => r.ok && !(r.headers.get('content-type') || '').includes('text/html'))
      .catch(() => false));
  }
  return probeCache.get(url);
}

// 캐시된 원본 모델 해제 (맵 전환 시 호출)
export function forgetModels(urls) {
  for (const u of urls) {
    const p = cache.get(u);
    cache.delete(u);
    p?.then((g) => disposeObject(g.scene)).catch(() => {});
  }
}

// ---------------------------------------------------------------- 리소스 해제
export function disposeMaterial(m) {
  if (!m) return;
  for (const k in m) {
    const v = m[k];
    if (v && v.isTexture) v.dispose();
  }
  m.dispose?.();
}
export function disposeObject(root) {
  root?.traverse((o) => {
    o.geometry?.dispose?.();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(disposeMaterial);
    o.skeleton?.dispose?.();
  });
}

// 모델을 목표 높이로 맞추고, 발바닥을 y=0, 가로 중심을 원점으로 정렬한 홀더를 반환
export function fitModel(model, targetH) {
  const holder = new THREE.Group();
  holder.add(model);
  holder.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(holder);
  const size = box.getSize(new THREE.Vector3());
  const s = size.y > 1e-4 ? targetH / size.y : 1;
  model.scale.multiplyScalar(s);
  holder.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(holder);
  model.position.x -= (box.min.x + box.max.x) / 2;
  model.position.z -= (box.min.z + box.max.z) / 2;
  model.position.y -= box.min.y;
  holder.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(holder);
  const sz = box.getSize(new THREE.Vector3());
  return { holder, height: sz.y, width: sz.x, depth: sz.z };
}
