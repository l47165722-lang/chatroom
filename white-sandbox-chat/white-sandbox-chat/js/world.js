// 챗룸 3D 월드: 복셀 바닥 타일 + 테마별 맵(화이트 · 숲 · 도시 · 바다) + 사용자 블록
// - 모든 테마는 외부 .glb 없이도 바로 예쁘게 보이는 내장 폴백 소품/지형/조명을 가지고 있어요.
// - public/models/maps/ 에 .glb 를 넣으면(assets.js 의 MAP_KITS) 같은 위치의 폴백 소품이 .glb 로 교체돼요.
// - 테마 전환/월드 종료 시 geometry · material · texture 를 모두 dispose 합니다.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { MAP_KITS, MAP_BASE, loadModel, forgetModels, disposeObject, fitModel } from './assets.js';
import { EXTRA_THEMES, EXTRA_ENV, createExtraTileColors, createExtraBuilders } from './world-maps.js';
import { makeHighResTileTextures, createPropTextureSet, makeFarGroundTexture } from './world-textures.js';
import { tr } from './i18n.js';

export const MAP_N = 28; // 28 x 28 타일
export const HALF = MAP_N / 2;
export const MAX_LEVEL = 4; // 블록을 쌓을 수 있는 층 수
export const MAX_BLOCKS = 600;
// 캐릭터 물리: 발 높이 기준. STEP 이하의 턱은 그냥 걸어 올라가고, 그보다 높은 면은 벽처럼 막아요.
export const STEP = 0.3;
export const BODY_H = 1.3; // 머리가 닿는 높이 (이보다 높이 떠 있는 블록 아래로는 지나갈 수 있어요)
export const MAX_Y = 12; // DB 규칙의 pos.y 상한과 같아요
export const THEMES = [
  { id: 'white', label: tr('화이트'), colors: ['#ffffff', '#dfe5ee'] },
  { id: 'forest', label: tr('숲'), colors: ['#9ad67f', '#2f8f4e'] },
  { id: 'city', label: tr('도시'), colors: ['#cfd6e0', '#5b6472'] },
  { id: 'ocean', label: tr('바다'), colors: ['#f3e2b3', '#3bbbe0'] },
  ...EXTRA_THEMES,
];
// 예전 방(plaza/garden/terrace)도 새 테마로 자연스럽게 매핑
const LEGACY = { plaza: 'white', terrace: 'white', garden: 'forest' };
export const normalizeTheme = (id) => LEGACY[id] || (THEMES.some((t) => t.id === id) ? id : 'white');
export const BLOCK_COLORS = ['#ffffff', '#e9ecf2', '#ffd6e0', '#ffe9b8', '#d4f5d6', '#cdeeff', '#ddd6ff', '#ffcfb3', '#bfe8df', '#2b2f3a'];

// 타일 인덱스(0..N-1) ↔ 월드 좌표 (타일 중심)
export const cellToWorld = (i) => i - HALF + 0.5;
export const worldToCell = (v) => Math.floor(v + HALF);

// 결정적 난수 (모든 접속자가 같은 맵을 보도록)
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ---------------------------------------------------------------- 테마 환경 (하늘 · 안개 · 조명)
const ENV = {
  white: { skyTop: '#ffffff', skyBot: '#ffffff', fog: '#ffffff', near: 28, far: 70, hemiSky: '#ffffff', hemiGround: '#f0f3f8', hemiI: 1.9, sun: '#fff8ef', sunI: 1.9, sunPos: [12, 22, 9], exposure: 1.0, base: '#ffffff', ground: null, roughness: 0.85 },
  forest: { skyTop: '#86c9ee', skyBot: '#e3f3d9', fog: '#d8ecd2', near: 20, far: 60, hemiSky: '#e3f4ff', hemiGround: '#7fa56a', hemiI: 1.45, sun: '#fff1cc', sunI: 2.1, sunPos: [-11, 20, 13], exposure: 1.0, base: '#5f9250', ground: '#8fc27a', roughness: 0.95 },
  city: { skyTop: '#76b0e4', skyBot: '#eaf1f8', fog: '#dde7f1', near: 26, far: 80, hemiSky: '#eaf3ff', hemiGround: '#9aa3b0', hemiI: 1.6, sun: '#fff6e6', sunI: 2.0, sunPos: [14, 24, 8], exposure: 1.0, base: '#4f5560', ground: '#a6aebb', roughness: 0.9 },
  ocean: { skyTop: '#46bdf2', skyBot: '#e4f7ff', fog: '#cdeefa', near: 24, far: 78, hemiSky: '#e0f6ff', hemiGround: '#f3dfae', hemiI: 1.7, sun: '#fff3d6', sunI: 2.2, sunPos: [10, 22, -12], exposure: 1.02, base: '#dcc78f', ground: null, roughness: 0.95 },
  ...EXTRA_ENV,
};

// 고해상도(1024x512) 하늘 텍스처: 부드러운 다단 그라데이션 + 태양 광채 + 구름/성운 디테일
function makeSky(top, bot, mid = null, id = 'white') {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  if (mid) {
    grad.addColorStop(0, top);
    grad.addColorStop(0.24, mid);
    grad.addColorStop(0.5, bot);
    grad.addColorStop(1, bot);
  } else {
    grad.addColorStop(0, top);
    grad.addColorStop(0.52, bot);
    grad.addColorStop(1, bot);
  }
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);

  const r = rng(id.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
  if (id === 'space') {
    // 은은한 성운 글로우 + 고해상도 미세 별빛
    for (const [cx, cy, rad, col] of [[240, 110, 210, 'rgba(92,168,255,0.14)'], [760, 145, 240, 'rgba(148,108,255,0.12)'], [520, 80, 180, 'rgba(84,216,245,0.09)']]) {
      const ng = g.createRadialGradient(cx, cy, 8, cx, cy, rad);
      ng.addColorStop(0, col); ng.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = ng; g.fillRect(0, 0, 1024, 512);
    }
    for (let i = 0; i < 220; i++) {
      const sx = r() * 1024, sy = r() * 300, sr = 0.6 + r() * 1.4;
      g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.65})`;
      g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill();
    }
  } else if (id !== 'white' && id !== 'studio') {
    // 부드러운 태양/노을 대기 광채
    const warm = id === 'camp' || id === 'rooftop' || id === 'autumn';
    const sx = warm ? 300 : 720, sy = warm ? 185 : 105;
    const sunG = g.createRadialGradient(sx, sy, 6, sx, sy, 220);
    sunG.addColorStop(0, warm ? 'rgba(255,214,162,0.34)' : 'rgba(255,252,240,0.28)');
    sunG.addColorStop(0.5, warm ? 'rgba(255,165,120,0.12)' : 'rgba(255,255,255,0.09)');
    sunG.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sunG; g.fillRect(0, 0, 1024, 512);

    // 몽글몽글한 고해상도 대기 구름
    const cloudCol = id === 'rooftop' ? 'rgba(180,196,232,0.09)'
      : id === 'camp' ? 'rgba(255,196,158,0.16)'
        : id === 'sakura' ? 'rgba(255,248,252,0.38)'
          : 'rgba(255,255,255,0.28)';
    for (let i = 0; i < 16; i++) {
      const cx = r() * 1024, cy = 48 + r() * 145, rx = 55 + r() * 95, ry = 14 + r() * 20;
      const cg = g.createRadialGradient(cx, cy, 4, cx, cy, rx);
      cg.addColorStop(0, cloudCol);
      cg.addColorStop(1, 'rgba(255,255,255,0)');
      g.save();
      g.translate(cx, cy); g.scale(1, ry / rx); g.translate(-cx, -cy);
      g.fillStyle = cg;
      g.fillRect(cx - rx, cy - rx, rx * 2, rx * 2);
      g.restore();
    }
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

// 소품 색·테마 기준 자동 PBR 질감 추론 (명시적 o.tex 가 있으면 그것을 최우선 적용)
const _tmpCol = new THREE.Color();
const _tmpHsl = {};
function inferPropTex(hex, themeId) {
  if (themeId === 'white') return 'marble';
  if (themeId === 'space') return 'metal';
  _tmpCol.set(hex);
  _tmpCol.getHSL(_tmpHsl);
  const { h, s, l } = _tmpHsl;
  if (themeId === 'snow' && l > 0.82 && s < 0.25) return 'snow';
  if (s < 0.14) return themeId === 'rooftop' || themeId === 'studio' ? 'metal' : 'stone';
  if (h >= 0.04 && h <= 0.14 && l > 0.14 && l < 0.72) return 'wood';
  if (h >= 0.18 && h <= 0.48) return 'foliage';
  if (themeId === 'sakura' && (h > 0.86 || h < 0.04) && l > 0.65) return 'foliage';
  if (themeId === 'autumn' && (h < 0.14 || h > 0.94) && s > 0.45) return 'foliage';
  if (themeId === 'studio' || themeId === 'rooftop' || themeId === 'camp' || themeId === 'desert' || themeId === 'ocean') return 'fabric';
  return 'stone';
}

// 고해상도(512x512) 수면 잔물결 범프 텍스처
function makeWaterBump(K) {
  const S = 512;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  const r = rng(4242);
  for (let i = 0; i < 160; i++) {
    const x = r() * S, y = r() * S, rx = 18 + r() * 44, ry = 8 + r() * 20;
    const gr = g.createRadialGradient(x, y, 2, x, y, rx);
    gr.addColorStop(0, r() > 0.5 ? 'rgba(215,215,215,0.32)' : 'rgba(48,48,48,0.28)');
    gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.save();
    g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y);
    g.fillStyle = gr; g.fillRect(x - rx, y - rx, rx * 2, rx * 2);
    g.restore();
  }
  const t = K.tex(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(14, 14);
  return t;
}

// ---------------------------------------------------------------- 소품 제작 도우미 (테마마다 새로 만들고 한꺼번에 해제)
function makeKit(maxAniso = 8, themeId = 'white') {
  const geos = new Map(), mats = new Map(), texSets = new Map();
  const ownGeo = [], ownMat = [], ownTex = [];
  const K = {
    geo(key, make) {
      if (!geos.has(key)) { const g = make(); geos.set(key, g); ownGeo.push(g); }
      return geos.get(key);
    },
    texSet(kind) {
      if (!texSets.has(kind)) texSets.set(kind, createPropTextureSet(K, kind, maxAniso));
      return texSets.get(kind);
    },
    mat(hex, o = {}) {
      const { tex, ...rest } = o;
      const autoTex = tex !== undefined
        ? tex
        : (!rest.map && !rest.emissive && !rest.transparent ? inferPropTex(hex, themeId) : 'none');
      const key = hex + '|' + autoTex + '|' + JSON.stringify(rest);
      if (!mats.has(key)) {
        const extra = {};
        if (autoTex && autoTex !== 'none') {
          const ts = K.texSet(autoTex);
          extra.map = ts.map;
          extra.bumpMap = ts.bump;
          extra.bumpScale = ts.bumpScale;
        }
        const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78, flatShading: true, ...extra, ...rest });
        mats.set(key, m); ownMat.push(m);
      }
      return mats.get(key);
    },
    track(m) { ownMat.push(m); return m; },
    trackGeo(g) { ownGeo.push(g); return g; },
    tex(canvas) {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, maxAniso);
      ownTex.push(t);
      return t;
    },
    mesh(geo, mat, x = 0, y = 0, z = 0, cast = true) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      return m;
    },
    // y 는 바닥 기준 (고해상도 세그먼트 기본값)
    box(p, w, h, d, x, y, z, color, o) {
      const m = K.mesh(K.geo('box', () => new THREE.BoxGeometry(1, 1, 1)), K.mat(color, o), x, y + h / 2, z);
      m.scale.set(w, h, d); p.add(m); return m;
    },
    cyl(p, rt, rb, h, x, y, z, color, seg = 14, o) {
      const s = seg < 12 && seg > 4 ? seg + 4 : seg;
      const m = K.mesh(K.geo(`cyl${rt}_${rb}_${s}`, () => new THREE.CylinderGeometry(rt, rb, 1, s)), K.mat(color, o), x, y + h / 2, z);
      m.scale.set(1, h, 1); p.add(m); return m;
    },
    cone(p, r, h, x, y, z, color, seg = 12, o) {
      const s = seg < 10 && seg > 4 ? seg + 4 : seg;
      const m = K.mesh(K.geo(`cone${s}`, () => new THREE.ConeGeometry(1, 1, s)), K.mat(color, o), x, y + h / 2, z);
      m.scale.set(r, h, r); p.add(m); return m;
    },
    ico(p, r, x, y, z, color, sx = 1, sy = 1, sz = 1, o) {
      const m = K.mesh(K.geo('ico', () => new THREE.IcosahedronGeometry(1, 0)), K.mat(color, o), x, y, z);
      m.scale.set(r * sx, r * sy, r * sz); p.add(m); return m;
    },
    sph(p, r, x, y, z, color, sx = 1, sy = 1, sz = 1, o) {
      const m = K.mesh(K.geo('sph_hq', () => new THREE.SphereGeometry(1, 24, 16)), K.mat(color, o), x, y, z);
      m.scale.set(r * sx, r * sy, r * sz); p.add(m); return m;
    },
    disposeAll() {
      ownGeo.forEach((g) => g.dispose());
      ownMat.forEach((m) => m.dispose());
      ownTex.forEach((t) => t.dispose());
      geos.clear(); mats.clear(); texSets.clear();
    },
  };
  return K;
}

// 고해상도 창문 텍스처(도시/루프탑 건물): 2배 해상도 + 창틀·블라인드·야간 자체 발광(emissiveMap)
function windowMaterial(K, cols, rows, wall, seed) {
  const cw = 48, ch = 56;
  const c = document.createElement('canvas');
  const ec = document.createElement('canvas');
  c.width = ec.width = Math.min(1024, cols * cw);
  c.height = ec.height = Math.min(2048, rows * ch);
  const g = c.getContext('2d');
  const eg = ec.getContext('2d');
  const r = rng(seed);
  g.fillStyle = wall; g.fillRect(0, 0, c.width, c.height);
  eg.fillStyle = '#000000'; eg.fillRect(0, 0, ec.width, ec.height);

  const w = c.width / cols, h = c.height / rows;
  // 미세 층간 외벽 몰딩 라인
  for (let j = 1; j < rows; j++) {
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.fillRect(0, j * h - 1, c.width, 2);
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const shop = j === rows - 1;
      const x = i * w + w * (shop ? 0.1 : 0.18), y = j * h + h * (shop ? 0.22 : 0.18);
      const ww = w * (shop ? 0.8 : 0.64), hh = h * (shop ? 0.72 : 0.6);
      // 창틀 프레임 & 아래 창턱
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x - 2, y - 2, ww + 4, hh + 4);
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(x - 2, y + hh + 1, ww + 4, 3);
      const lit = !shop && r() < 0.25;
      const grad = g.createLinearGradient(0, y, 0, y + hh);
      grad.addColorStop(0, lit ? '#fff3c4' : '#b2d5f0');
      grad.addColorStop(1, lit ? '#ffd36b' : '#6594bd');
      g.fillStyle = grad; g.fillRect(x, y, ww, hh);
      // 대각선 유리 반사광 + 창문 살(멀리언)
      g.fillStyle = 'rgba(255,255,255,0.15)';
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + ww * 0.55, y); g.lineTo(x, y + hh * 0.55); g.closePath(); g.fill();
      g.fillStyle = 'rgba(20,30,45,0.24)';
      g.fillRect(x + ww * 0.48, y, 2, hh);
      g.fillRect(x, y + hh * 0.48, ww, 2);
      if (lit) {
        eg.fillStyle = '#ffe599';
        eg.fillRect(x + 1, y + 1, ww - 2, hh - 2);
      }
    }
  }
  return K.track(new THREE.MeshStandardMaterial({
    map: K.tex(c),
    emissive: 0xffd782,
    emissiveMap: K.tex(ec),
    emissiveIntensity: 0.45,
    roughness: 0.72,
  }));
}

// ================================================================ 월드
// 그래픽 옵션(gfx): { shadows, dpr: '1' | '1.5' | 'auto', aa, effects, shadowSize } — settings.js 의 resolveGfx() 결과
const dprFor = (gfx) => (gfx?.dpr === '1' ? 1 : gfx?.dpr === '1.5' ? Math.min(1.5, window.devicePixelRatio || 1) : Math.min(window.devicePixelRatio || 1, 2.5));

// 가벼운 절차적 스튜디오 IBL 환경맵 (수면·유리·금속·도자기 표면의 자연스러운 반사광 제공)
function createEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0xdbe8f8);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(20, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xeef5ff, side: THREE.BackSide }),
  );
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(3.2, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff7e4 }));
  sunDisc.position.set(9, 12, 7);
  const fillDisc = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 10), new THREE.MeshBasicMaterial({ color: 0xcbe2ff }));
  fillDisc.position.set(-10, 6, -8);
  const floorDisc = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xbac4d4 }));
  floorDisc.position.y = -6;
  envScene.add(sky, sunDisc, fillDisc, floorDisc);
  const rt = pmrem.fromScene(envScene, 0.04);
  for (const m of [sky, sunDisc, fillDisc, floorDisc]) { m.geometry.dispose(); m.material.dispose(); }
  pmrem.dispose();
  return rt;
}

export function createWorld(container, initialTheme = 'white', { onLoading, gfx = null } = {}) {
  // 안티앨리어싱은 WebGL 컨텍스트를 만들 때만 정할 수 있어요 (바꾸면 다음 입장부터 적용)
  const renderer = new THREE.WebGLRenderer({ antialias: gfx ? !!gfx.aa : true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dprFor(gfx));
  renderer.shadowMap.enabled = gfx ? !!gfx.shadows : true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  container.appendChild(renderer.domElement);

  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy?.() || 4);
  const clampShadow = (n) => Math.min(n, renderer.capabilities.maxTextureSize || 4096);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, 28, 70);
  const envRT = createEnvMap(renderer);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.36;
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 260);

  const hemi = new THREE.HemisphereLight(0xffffff, 0xf0f3f8, 1.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff8ef, 1.9);
  sun.position.set(12, 22, 9);
  sun.castShadow = renderer.shadowMap.enabled;
  const initShadow = clampShadow(gfx?.shadowSize || 4096);
  sun.shadow.mapSize.set(initShadow, initShadow);
  const sc = sun.shadow.camera;
  sc.left = -HALF - 2; sc.right = HALF + 2; sc.top = HALF + 2; sc.bottom = -HALF - 2;
  sc.near = 1; sc.far = 70;
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.018;
  sun.shadow.radius = 3;
  scene.add(sun);

  // ---------- 바닥: 모듈형 복셀 타일 (테마마다 색만 바뀜) ----------
  const base = new THREE.Mesh(new THREE.BoxGeometry(MAP_N + 0.6, 0.6, MAP_N + 0.6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  base.position.y = -0.62;
  base.receiveShadow = true;
  scene.add(base);

  const tileMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.97, 0.3, 0.97), tileMat, MAP_N * MAP_N);
  tiles.receiveShadow = true;
  tiles.userData.kind = 'tile';
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  {
    const r0 = rng(7);
    let k = 0;
    for (let ix = 0; ix < MAP_N; ix++) for (let iz = 0; iz < MAP_N; iz++) {
      m4.makeTranslation(cellToWorld(ix), -0.15 - r0() * 0.012, cellToWorld(iz));
      tiles.setMatrixAt(k++, m4);
    }
  }
  scene.add(tiles);

  const grid = new THREE.GridHelper(MAP_N, MAP_N, 0xd9dee8, 0xe8ebf1);
  grid.position.y = 0.002;
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  scene.add(grid);

  const props = new THREE.Group(); // 클릭/충돌 대상 소품
  const decor = new THREE.Group(); // 장식(클릭이 통과함): 먼 풍경, 물, 꽃, 횡단보도 …
  scene.add(props, decor);
  const obstacles = []; // {minX,maxX,minZ,maxZ,minY,maxY} — maxY 는 소품의 실제 윗면 높이(바운딩 박스)
  const seats = []; // 앉기/눕기 자리 {x, z, rot, y, mode: 'sit' | 'lie'}

  // ---------- 테마 상태 ----------
  let theme = null;
  let K = null;
  let slots = [];
  let skyTex = null;
  let tileTex = null;
  let themeTick = null;
  let themeToken = 0;
  let kitUrls = [];
  let time = 0;

  const tileColor = {
    white(ix, iz, r, out) {
      const tone = (ix + iz) % 2 ? 1 : 0.972 + r() * 0.012;
      return out.setRGB(tone, tone, Math.min(1, tone + 0.008));
    },
    forest(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const onPath = Math.abs(x - 2.2 * Math.sin(z * 0.28)) < 1.05;
      if (onPath) return out.set(0xd8bd8d).offsetHSL(0, 0, (r() - 0.5) * 0.05);
      out.setHSL(0.27 + r() * 0.035, 0.5, 0.5 + r() * 0.045 + ((ix + iz) % 2 ? 0.015 : 0));
      return out;
    },
    city(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const d = Math.max(Math.abs(x), Math.abs(z));
      if (d < 6) { // 중앙 광장: 석재 체커
        const l = (ix + iz) % 2 ? 0.84 : 0.8;
        return out.setHSL(0.6, 0.08, l + r() * 0.015);
      }
      if (d < 8.1) return out.setHSL(0.6, 0.06, 0.72 + r() * 0.015); // 인도
      if (d < 11) { // 도로 + 점선 중앙선
        const along = Math.abs(x) >= Math.abs(z) ? z : x;
        const line = d > 9 && d < 10 && Math.abs(Math.floor(along)) % 2 === 0;
        return line ? out.set(0xf2d65a) : out.setHSL(0.62, 0.08, 0.26 + r() * 0.015);
      }
      return out.setHSL(0.6, 0.05, 0.7 + r() * 0.015); // 건물 부지
    },
    ocean(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const edge = HALF - Math.max(Math.abs(x), Math.abs(z));
      if (edge < 1.6) return out.setHSL(0.11, 0.42, 0.66 + r() * 0.03); // 젖은 모래
      out.setHSL(0.12 + r() * 0.012, 0.6, 0.8 + r() * 0.035 + ((ix + iz) % 2 ? 0.012 : 0));
      return out;
    },
    ...createExtraTileColors({ cellToWorld, HALF }),
  };

  function applyTheme(id) {
    const e = ENV[id];
    skyTex?.dispose();
    skyTex = makeSky(e.skyTop, e.skyBot, e.skyMid || null, id);
    scene.background = skyTex;
    scene.fog.color.set(e.fog); scene.fog.near = e.near; scene.fog.far = e.far;
    hemi.color.set(e.hemiSky); hemi.groundColor.set(e.hemiGround); hemi.intensity = e.hemiI;
    sun.color.set(e.sun); sun.intensity = e.sunI; sun.position.set(...e.sunPos);
    renderer.toneMappingExposure = e.exposure;
    base.material.color.set(e.base);
    tileTex?.dispose();
    tileTex = makeHighResTileTextures(id, maxAniso);
    tileMat.map = tileTex.map;
    tileMat.bumpMap = tileTex.bump;
    tileMat.bumpScale = tileTex.bumpScale;
    tileMat.roughnessMap = tileTex.rough;
    tileMat.roughness = e.roughness;
    tileMat.metalness = id === 'space' ? 0.18 : 0;
    tileMat.needsUpdate = true;
    grid.visible = id === 'white';
    const r0 = rng(11);
    let k = 0;
    for (let ix = 0; ix < MAP_N; ix++) for (let iz = 0; iz < MAP_N; iz++) tiles.setColorAt(k++, tileColor[id](ix, iz, r0, col));
    tiles.instanceColor.needsUpdate = true;
  }

  // ---------- 슬롯: 같은 위치에 폴백 소품(즉시) → .glb(로딩 후) ----------
  // 기본 소품이든 교체된 .glb 든 바운딩 박스로 실제 높이(minY~maxY)를 재요. noStand 소품(연못 등)은 올라설 수 없는 벽이에요.
  function obstacleFor(s) {
    s.group.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(s.group);
    const empty = bb.isEmpty();
    const minY = empty ? 0 : Math.max(0, bb.min.y);
    const maxY = s.noStand ? 99 : empty ? 1 : Math.max(minY + 0.05, bb.max.y);
    if (s.col) {
      const hw = s.col[0] / 2, hd = s.col[1] / 2, c = Math.abs(Math.cos(s.rot || 0)), sn = Math.abs(Math.sin(s.rot || 0));
      const ex = c * hw + sn * hd, ez = sn * hw + c * hd;
      return { minX: s.x - ex, maxX: s.x + ex, minZ: s.z - ez, maxZ: s.z + ez, minY, maxY };
    }
    return { minX: bb.min.x, maxX: bb.max.x, minZ: bb.min.z, maxZ: bb.max.z, minY, maxY };
  }
  // 슬롯 기준 로컬 위치(앞쪽 +z)를 월드 좌표로 바꿔 앉을 자리를 등록해요
  function addSeat(s, { y, z = 0, mode = 'sit' }) {
    const c = Math.cos(s.rot || 0), sn = Math.sin(s.rot || 0);
    seats.push({ x: s.x + sn * z, z: s.z + c * z, rot: s.rot || 0, y, mode });
  }
  function refreshObstacle(s) {
    if (!s.solid) return;
    const o = obstacleFor(s);
    if (s.ob) Object.assign(s.ob, o); else { s.ob = o; obstacles.push(o); }
  }
  function addSlot(spec, builders) {
    const s = { rot: 0, s: 1, v: 0, solid: true, deco: false, ...spec };
    s.idx = slots.filter((o) => o.kind === s.kind).length;
    s.group = new THREE.Group();
    builders[s.kind]?.(s.group, s, K);
    s.group.position.set(s.x, 0, s.z);
    s.group.rotation.y = s.rot;
    (s.deco ? decor : props).add(s.group);
    slots.push(s);
    refreshObstacle(s);
    return s;
  }

  async function loadKit(id, token) {
    const kit = MAP_KITS[id];
    if (!kit) return;
    const entries = Object.entries(kit).filter(([kind]) => slots.some((s) => s.kind === kind));
    if (!entries.length) return;
    for (const [, def] of entries) for (const f of def.files) kitUrls.push(MAP_BASE + f);
    onLoading?.(true);
    await Promise.all(entries.map(async ([kind, def]) => {
      const results = await Promise.allSettled(def.files.map((f) => loadModel(MAP_BASE + f)));
      if (token !== themeToken) return;
      const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
      if (!ok.length) return; // 파일이 없으면 폴백 소품 유지
      for (const s of slots.filter((o) => o.kind === kind)) {
        try {
          const model = cloneSkinned(ok[s.idx % ok.length].scene);
          model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          const fit = fitModel(model, s.h || def.h);
          s.group.clear(); // 폴백 메시는 키트가 한꺼번에 해제
          s.group.add(fit.holder);
          refreshObstacle(s);
        } catch (err) { console.warn('[map] 모델 적용 실패:', kind, err?.message); }
      }
    }));
    if (token === themeToken) onLoading?.(false);
  }

  function clearTheme() {
    for (const g of [props, decor]) {
      for (const c of [...g.children]) { g.remove(c); disposeObject(c); }
    }
    K?.disposeAll();
    K = null;
    forgetModels(kitUrls);
    kitUrls = [];
    slots = [];
    obstacles.length = 0;
    seats.length = 0;
    themeTick = null;
  }

  function setTheme(id) {
    id = normalizeTheme(id);
    if (id === theme) return false;
    themeToken++;
    onLoading?.(false);
    clearTheme();
    theme = id;
    K = makeKit(maxAniso, id);
    applyTheme(id);
    BUILD[id]();
    loadKit(id, themeToken);
    if (customGroup) setSceneryVisible(false); // 내 맵을 쓰는 중이면 테마 소품은 숨긴 채로 유지
    return true;
  }

  // ---------- 내 맵(.glb): 이 기기에서만 보이는 개인 설정 ----------
  const CUSTOM_SPAN = 30; // 가로 길이를 이 값에 맞춰요(걸을 수 있는 구역은 28x28)
  let customGroup = null, customUrl = null, customToken = 0;
  function setSceneryVisible(v) {
    props.visible = v; decor.visible = v; base.visible = v; tiles.visible = v;
    grid.visible = v && theme === 'white';
  }
  function clearCustom() {
    if (customGroup) { scene.remove(customGroup); disposeObject(customGroup); }
    if (customUrl) forgetModels([customUrl]);
    customGroup = null; customUrl = null;
  }
  // url 이 null 이면 방 기본 맵으로 되돌려요. 실패하면 예외를 던지고 기본 맵을 유지해요.
  async function setCustomMap(url) {
    const token = ++customToken;
    if (!url) { clearCustom(); setSceneryVisible(true); onLoading?.(false); return false; }
    onLoading?.(true);
    try {
      const gltf = await loadModel(url, 90000);
      if (token !== customToken) return false;
      const model = gltf.scene;
      model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      const holder = new THREE.Group();
      holder.add(model);
      holder.updateMatrixWorld(true);
      let box = new THREE.Box3().setFromObject(holder);
      const size = box.getSize(new THREE.Vector3());
      const span = Math.max(size.x, size.z);
      if (!(span > 1e-4) || !isFinite(span)) throw new Error(tr('모델 크기를 읽을 수 없어요'));
      model.scale.multiplyScalar(CUSTOM_SPAN / span);
      holder.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(holder);
      model.position.x -= (box.min.x + box.max.x) / 2;
      model.position.z -= (box.min.z + box.max.z) / 2;
      model.position.y -= box.min.y;
      clearCustom();
      customGroup = holder; customUrl = url;
      scene.add(holder);
      setSceneryVisible(false);
      return true;
    } catch (e) {
      if (token === customToken) forgetModels([url]);
      throw e;
    } finally {
      if (token === customToken) onLoading?.(false);
    }
  }

  // ======================= 테마별 소품 정의 =======================
  const W = 0xffffff, W2 = 0xf1f3f7, W3 = 0xe4e8ef, MINT = 0xe3f4ea, LEAF = 0xd5efdd, WOOD = 0xeadfd2, PINK = 0xffe3ea;

  // ---------- 화이트 ----------
  const whiteBuilders = {
    bench(g, s, K) {
      K.box(g, 2, 0.18, 0.7, 0, 0.32, 0, W); K.box(g, 0.5, 0.32, 0.6, -0.7, 0, 0, W3); K.box(g, 0.5, 0.32, 0.6, 0.7, 0, 0, W3); K.box(g, 2, 0.45, 0.14, 0, 0.5, -0.3, W2);
    },
    tree(g, s, K) {
      const z = s.s;
      K.box(g, 0.36, 1.1 * z, 0.36, 0, 0, 0, WOOD); K.box(g, 1.4 * z, 0.9 * z, 1.4 * z, 0, 1.0 * z, 0, s.v ? 0xeaf6ee : LEAF);
      K.box(g, 1.0 * z, 0.7 * z, 1.0 * z, 0, 1.85 * z, 0, MINT); K.box(g, 0.5 * z, 0.4 * z, 0.5 * z, 0, 2.5 * z, 0, W);
    },
    arch(g, s, K) {
      K.box(g, 0.8, 2.4, 0.8, -1.4, 0, 0, W); K.box(g, 0.8, 2.4, 0.8, 1.4, 0, 0, W); K.box(g, 3.8, 0.7, 0.9, 0, 2.4, 0, W2);
      K.box(g, 0.6, 0.3, 0.6, -1.4, 3.1, 0, W3); K.box(g, 0.6, 0.3, 0.6, 1.4, 3.1, 0, W3);
    },
    cubes(g, s, K) {
      const r = rng(s.v), pal = [W2, W3, PINK, MINT];
      K.box(g, 1, 1, 1, 0, 0, 0, W);
      K.box(g, 0.8, 0.8, 0.8, 0.95, 0, 0.2, pal[Math.floor(r() * 4)]);
      K.box(g, 0.6, 0.6, 0.6, 0.15, 1, 0.1, pal[Math.floor(r() * 4)]);
      K.box(g, 0.5, 0.5, 0.5, -0.6, 0, 0.6, pal[Math.floor(r() * 4)]);
    },
    planter(g, s, K) {
      K.box(g, 1.6, 0.5, 1.6, 0, 0, 0, W); K.box(g, 1.3, 0.3, 1.3, 0, 0.5, 0, LEAF);
      K.box(g, 0.4, 0.3, 0.4, -0.3, 0.8, 0.2, PINK); K.box(g, 0.35, 0.25, 0.35, 0.35, 0.8, -0.25, 0xfff2c4);
    },
    lamp(g, s, K) {
      K.box(g, 0.3, 1.8, 0.3, 0, 0, 0, W3);
      const l = K.box(g, 0.5, 0.5, 0.5, 0, 1.8, 0, 0xfffbea);
      l.material = K.track(new THREE.MeshStandardMaterial({ color: 0xfffbea, emissive: 0xfff1c2, emissiveIntensity: 0.6 }));
    },
    fountain(g, s, K) {
      K.box(g, 4, 0.4, 4, 0, 0, 0, W2); K.box(g, 3.4, 0.3, 3.4, 0, 0.1, 0, 0xdff2ff); K.box(g, 0.9, 1.2, 0.9, 0, 0, 0, W);
      K.box(g, 1.4, 0.25, 1.4, 0, 1.2, 0, W); K.box(g, 0.4, 0.5, 0.4, 0, 1.45, 0, 0xdff2ff);
    },
  };
  function buildWhite() {
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, whiteBuilders);
    P('fountain', 0, -6); P('arch', 0, 10.5); P('arch', 10.5, 0, Math.PI / 2); P('arch', -10.5, 0, Math.PI / 2);
    for (const [x, z, rot] of [[-4, -6, Math.PI / 2], [4, -6, -Math.PI / 2], [-6, 4, 0], [6, 4, 0]]) {
      const b = P('bench', x, z, rot);
      addSeat(b, { y: 0.5, z: 0.05 });
    }
    for (const [x, z] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) P('tree', x, z, 0, { s: 1.1, col: [0.8, 0.8] });
    for (const [x, z] of [[-6, -11], [6, -11], [-11, -5], [11, -5]]) P('lamp', x, z);
    P('cubes', -8, 8, 0, { v: 3 }); P('cubes', 8, 8, 0, { v: 9 });
    P('planter', -3, 7); P('planter', 3, 7);
    const farGrid = new THREE.GridHelper(140, 70, 0xeef0f4, 0xf3f4f7);
    farGrid.position.y = -0.92;
    decor.add(farGrid);
  }

  // 큰 지면(안개 속으로 이어지는 고해상도 반복 텍스처 지면)
  function farGround(color) {
    const ftex = makeFarGroundTexture(K, theme, maxAniso);
    const m = new THREE.Mesh(
      K.trackGeo(new THREE.CircleGeometry(320, 64).rotateX(-Math.PI / 2)),
      K.track(new THREE.MeshStandardMaterial({ color, map: ftex, roughness: 0.98 })),
    );
    m.position.y = -0.95;
    m.receiveShadow = true;
    decor.add(m);
  }
  function placeFree(r, pts, n, { span = 12.6, minR = 5.5, gap = 2.4, tries = 400, reject } = {}) {
    const out = [];
    for (let t = 0; t < tries && out.length < n; t++) {
      const x = (r() * 2 - 1) * span, z = (r() * 2 - 1) * span;
      if (Math.hypot(x, z) < minR) continue;
      if (reject?.(x, z)) continue;
      if (pts.some((p) => Math.hypot(p.x - x, p.z - z) < gap)) continue;
      const p = { x, z };
      pts.push(p); out.push(p);
    }
    return out;
  }

  // ---------- 숲 ----------
  const GREENS = [0x2f8f4e, 0x3aa35c, 0x4cb86c];
  const forestBuilders = {
    pine(g, s, K) {
      const z = s.s;
      K.cyl(g, 0.13 * z, 0.18 * z, 0.9 * z, 0, 0, 0, 0x7a5232, 7);
      K.cone(g, 1.3 * z, 1.35 * z, 0, 0.7 * z, 0, GREENS[0]);
      K.cone(g, 1.0 * z, 1.25 * z, 0, 1.5 * z, 0, GREENS[1]);
      K.cone(g, 0.68 * z, 1.1 * z, 0, 2.3 * z, 0, GREENS[2]);
    },
    oak(g, s, K) {
      const z = s.s;
      K.cyl(g, 0.17 * z, 0.24 * z, 1.3 * z, 0, 0, 0, 0x8a5a36, 7);
      K.ico(g, 1.0 * z, 0, 2.0 * z, 0, 0x57b45a, 1, 0.9, 1);
      K.ico(g, 0.72 * z, 0.62 * z, 1.65 * z, 0.2 * z, 0x6ccb68);
      K.ico(g, 0.7 * z, -0.6 * z, 1.75 * z, -0.3 * z, 0x4ea352);
    },
    rock(g, s, K) {
      const z = s.s;
      const a = K.ico(g, 0.55 * z, 0, 0.3 * z, 0, 0x9aa0a6, 1.1, 0.7, 0.9); a.rotation.y = s.v;
      const b = K.ico(g, 0.3 * z, 0.55 * z, 0.16 * z, 0.25 * z, 0x868c92, 1, 0.75, 1); b.rotation.y = s.v * 2;
    },
    logbench(g, s, K) {
      K.cyl(g, 0.3, 0.3, 0.38, -0.85, 0, 0, 0xb98a5a, 9); K.cyl(g, 0.3, 0.3, 0.38, 0.85, 0, 0, 0xb98a5a, 9);
      const log = K.cyl(g, 0.21, 0.21, 2.2, 0, 0, 0, 0x8a5a36, 9); log.rotation.z = Math.PI / 2; log.position.y = 0.55;
      K.cyl(g, 0.1, 0.1, 0.02, 1.1, 0, 0, 0xe0c093, 9).rotation.z = Math.PI / 2;
    },
    bush(g, s, K) {
      K.ico(g, 0.45 * s.s, 0, 0.35 * s.s, 0, 0x4caf50, 1.2, 0.85, 1.1); K.ico(g, 0.33 * s.s, 0.4 * s.s, 0.27 * s.s, 0.15, 0x5cc062); K.ico(g, 0.3 * s.s, -0.38 * s.s, 0.25 * s.s, -0.1, 0x3f9e46);
    },
    stump(g, s, K) {
      K.cyl(g, 0.3, 0.36, 0.42, 0, 0, 0, 0x8a5a36, 9); K.cyl(g, 0.27, 0.27, 0.02, 0, 0.42, 0, 0xe0c093, 9);
    },
    mushroom(g, s, K) {
      [[0, 0, 1], [0.28, 0.12, 0.7], [-0.2, 0.22, 0.55]].forEach(([x, z, k]) => {
        K.cyl(g, 0.045 * k, 0.06 * k, 0.2 * k, x, 0, z, 0xf4ecd8, 6);
        const cap = K.sph(g, 0.15 * k, x, 0.2 * k, z, 0xe5484d, 1, 0.65, 1);
        K.sph(g, 0.035 * k, x + 0.05 * k, 0.3 * k, z + 0.04 * k, 0xffffff);
        cap.castShadow = false;
      });
    },
    flowers(g, s, K) {
      const r = rng(s.v + 3), cols = [0xff8fb1, 0xffd45e, 0xffffff, 0xb79cff];
      for (let i = 0; i < 7; i++) {
        const x = (r() - 0.5) * 1.1, z = (r() - 0.5) * 1.1;
        K.cyl(g, 0.012, 0.012, 0.22, x, 0, z, 0x4caf50, 4);
        K.sph(g, 0.055, x, 0.25, z, cols[Math.floor(r() * cols.length)]);
      }
    },
    pond(g, s, K) {
      const w = K.mesh(K.geo('pond', () => new THREE.CylinderGeometry(2.0, 2.1, 0.05, 28)), K.mat(0x6ec6e8, { roughness: 0.2, transparent: true, opacity: 0.9, flatShading: false }), 0, 0.03, 0, false);
      g.add(w);
      K.cyl(g, 2.3, 2.3, 0.04, 0, 0, 0, 0xd8bd8d, 28);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.3;
        K.ico(g, 0.2 + (i % 3) * 0.06, Math.cos(a) * 2.15, 0.1, Math.sin(a) * 2.15, 0x9aa0a6, 1, 0.7, 1);
      }
      K.sph(g, 0.3, 0.6, 0.06, -0.4, 0x5cc062, 1, 0.1, 1); K.sph(g, 0.22, -0.7, 0.06, 0.5, 0x4caf50, 1, 0.1, 1);
    },
  };
  function buildForest() {
    farGround(ENV.forest.ground);
    const r = rng(42), pts = [{ x: 8.5, z: -8.5 }, { x: 0, z: -5 }, { x: -5, z: 1 }, { x: 5, z: 1 }];
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, forestBuilders);
    P('pond', 8.5, -8.5, 0, { col: [4.2, 4.2], noStand: true });
    for (const [x, z, rot] of [[0, -5, 0], [-5, 1, Math.PI / 2], [5, 1, -Math.PI / 2]]) addSeat(P('logbench', x, z, rot, { col: [2.3, 0.7] }), { y: 0.76, z: 0.05 });
    const onPath = (x, z) => Math.abs(x - 2.2 * Math.sin(z * 0.28)) < 1.9;
    for (const p of placeFree(r, pts, 22, { minR: 6, gap: 2.7, reject: onPath })) {
      const pine = r() > 0.42;
      const z = 0.8 + r() * 0.55;
      P(pine ? 'pine' : 'oak', p.x, p.z, r() * 6.28, { s: z, col: [0.7, 0.7] });
    }
    for (const p of placeFree(r, pts, 7, { minR: 5, gap: 2.4, reject: onPath })) P('rock', p.x, p.z, 0, { s: 0.8 + r() * 0.9, v: r() * 3, col: [1.1, 1.0] });
    for (const p of placeFree(r, pts, 3, { minR: 4.5, gap: 2.2 })) P('stump', p.x, p.z, 0, { col: [0.7, 0.7] });
    for (const p of placeFree(r, pts, 10, { minR: 3.5, gap: 1.6 })) P('bush', p.x, p.z, 0, { s: 0.8 + r() * 0.6, solid: false, deco: true });
    for (const p of placeFree(r, pts, 6, { minR: 3, gap: 1.3 })) P('mushroom', p.x, p.z, r() * 6, { solid: false, deco: true });
    for (const p of placeFree(r, pts, 9, { minR: 2.5, gap: 1.2 })) P('flowers', p.x, p.z, 0, { v: Math.floor(r() * 100), solid: false, deco: true });

    // 멀리 보이는 소나무 숲 + 언덕 (인스턴싱)
    const far = rng(5);
    const N = 70;
    const trunk = new THREE.InstancedMesh(K.trackGeo(new THREE.CylinderGeometry(0.25, 0.35, 1.6, 6)), K.mat(0x6b4a2e), N);
    const c1 = new THREE.InstancedMesh(K.trackGeo(new THREE.ConeGeometry(2.2, 3.2, 7)), K.mat(0x2f8f4e), N);
    const c2 = new THREE.InstancedMesh(K.trackGeo(new THREE.ConeGeometry(1.6, 2.8, 7)), K.mat(0x3aa35c), N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const a = far() * Math.PI * 2, d = 21 + far() * 26, s = 0.9 + far() * 1.2;
      sc.set(s, s, s);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      m.compose(pos.set(x, -0.1 + 0.8 * s, z), q, sc); trunk.setMatrixAt(i, m);
      m.compose(pos.set(x, -0.1 + 2.5 * s, z), q, sc); c1.setMatrixAt(i, m);
      m.compose(pos.set(x, -0.1 + 4.4 * s, z), q, sc); c2.setMatrixAt(i, m);
    }
    [trunk, c1, c2].forEach((o) => { o.castShadow = false; decor.add(o); });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.2, d = 58 + (i % 3) * 8;
      const h = K.mesh(K.geo('hill', () => new THREE.SphereGeometry(1, 20, 10)), K.mat(i % 2 ? 0x7fbf6a : 0x6fb05c, { flatShading: false }), Math.cos(a) * d, -2, Math.sin(a) * d, false);
      h.scale.set(16 + (i % 4) * 4, 9 + (i % 3) * 3, 16 + (i % 4) * 4);
      decor.add(h);
    }
  }

  // ---------- 도시 ----------
  const BUILD_COLORS = ['#ead9c3', '#cbd8ea', '#f0d0ca', '#d8e6d4', '#e6dcef'];
  const cityBuilders = {
    building(g, s, K) {
      const w = s.w, d = s.d, h = s.hh;
      const wall = BUILD_COLORS[s.v % BUILD_COLORS.length];
      const front = windowMaterial(K, Math.max(2, Math.round(w / 1.1)), Math.max(2, Math.round(h / 1.35)), wall, 100 + s.v * 7 + Math.round(h));
      const side = windowMaterial(K, Math.max(2, Math.round(d / 1.1)), Math.max(2, Math.round(h / 1.35)), wall, 300 + s.v * 5 + Math.round(h));
      const roof = K.mat(0xa7b0bd);
      const body = K.mesh(K.geo(`bld${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d)), [side, side, roof, roof, front, front], 0, h / 2, 0);
      g.add(body);
      K.box(g, w + 0.2, 0.25, d + 0.2, 0, h, 0, 0x8d97a6); // 옥상 처마
      K.box(g, 1.0, 0.5, 0.8, w * 0.2, h + 0.25, 0, 0xb9c1cd); // 옥상 설비
      K.box(g, 1.1, 0.12, 0.9, 0, 0.0, d / 2 + 0.55, 0x9aa3b0); // 입구 포치
      K.box(g, 0.9, 1.5, 0.08, 0, 0, d / 2 + 0.02, 0x5a6577); // 문
      K.box(g, 1.7, 0.18, 0.7, 0, 1.55, d / 2 + 0.33, [0xe4575f, 0x4a8fe0, 0x3fb68b, 0xf2a93b, 0x8c6bd6][s.v % 5]); // 어닝
    },
    lamp(g, s, K) {
      K.cyl(g, 0.07, 0.1, 2.6, 0, 0, 0, 0x4a5262, 8);
      K.box(g, 0.7, 0.07, 0.07, 0.3, 2.55, 0, 0x4a5262);
      const head = K.box(g, 0.28, 0.14, 0.2, 0.62, 2.45, 0, 0xfff4cc);
      head.material = K.track(new THREE.MeshStandardMaterial({ color: 0xfff4cc, emissive: 0xffe08a, emissiveIntensity: 0.8 }));
    },
    bench(g, s, K) {
      K.box(g, 1.8, 0.07, 0.5, 0, 0.42, 0, 0xb07a4a); K.box(g, 1.8, 0.4, 0.07, 0, 0.5, -0.24, 0xb07a4a);
      K.box(g, 0.08, 0.42, 0.45, -0.8, 0, 0, 0x3b4252); K.box(g, 0.08, 0.42, 0.45, 0.8, 0, 0, 0x3b4252);
    },
    tree(g, s, K) {
      K.box(g, 1.2, 0.42, 1.2, 0, 0, 0, 0xb4bcc8); K.box(g, 1.0, 0.06, 1.0, 0, 0.42, 0, 0x6b4a2e);
      K.cyl(g, 0.1, 0.14, 1.3, 0, 0.42, 0, 0x7a5232, 7);
      K.ico(g, 0.85, 0, 2.15, 0, 0x5ab868); K.ico(g, 0.55, 0.45, 1.8, 0.1, 0x6dcb7a);
    },
    fountain(g, s, K) {
      K.cyl(g, 1.9, 1.95, 0.45, 0, 0, 0, 0xc7ced9, 24); K.cyl(g, 1.65, 1.65, 0.08, 0, 0.4, 0, 0x6ec6e8, 24, { roughness: 0.2, flatShading: false });
      K.cyl(g, 0.3, 0.4, 1.0, 0, 0, 0, 0xdfe4ec, 12); K.cyl(g, 0.85, 0.7, 0.18, 0, 1.0, 0, 0xdfe4ec, 16); K.cyl(g, 0.12, 0.12, 0.5, 0, 1.15, 0, 0x9fd6f2, 8, { roughness: 0.2, transparent: true, opacity: 0.8 });
    },
    car(g, s, K) {
      const col = [0xe4575f, 0x4a8fe0, 0xf2c94c, 0xffffff][s.v % 4];
      K.box(g, 2.3, 0.5, 1.05, 0, 0.22, 0, col);
      K.box(g, 1.2, 0.42, 0.95, -0.1, 0.72, 0, col);
      K.box(g, 1.0, 0.3, 0.97, -0.1, 0.78, 0, 0x9fd0ee, { roughness: 0.2 });
      for (const [x, z] of [[-0.75, 0.5], [0.75, 0.5], [-0.75, -0.5], [0.75, -0.5]]) {
        const w = K.cyl(g, 0.24, 0.24, 0.16, x, 0, z, 0x2b2f3a, 10); w.rotation.x = Math.PI / 2; w.position.y = 0.24;
      }
      K.box(g, 0.05, 0.12, 0.25, 1.16, 0.4, 0.3, 0xfff2b0); K.box(g, 0.05, 0.12, 0.25, 1.16, 0.4, -0.3, 0xfff2b0);
    },
    crosswalk(g, s, K) {
      for (let i = -3; i <= 3; i++) K.box(g, 0.42, 0.015, 1.8, i * 0.78, 0.0, 0, 0xf4f6f8);
    },
  };
  function buildCity() {
    farGround(ENV.city.ground);
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, cityBuilders);
    // 건물 부지(4면): 정면(+z 로컬)이 광장 중심을 향함
    const r = rng(77);
    const B = (x, z, rot, w = 4.6, d = 2.5) => P('building', x, z, rot, { w, d, hh: 4.6 + r() * 4, v: Math.floor(r() * 5) });
    for (const x of [-10.4, -3.5, 3.5, 10.4]) { B(x, -12.4, 0); B(x, 12.4, Math.PI); }
    for (const z of [-5.6, 0, 5.6]) { B(12.4, z, -Math.PI / 2); B(-12.4, z, Math.PI / 2); }
    // .glb 건물은 슬롯 높이를 그대로 따라감
    slots.filter((s) => s.kind === 'building').forEach((s) => { s.h = s.hh; });

    P('fountain', 0, -2, 0, { col: [3.9, 3.9] });
    for (const [x, z, rot] of [[3.9, -2, -Math.PI / 2], [-3.9, -2, Math.PI / 2], [0, -5.5, 0], [-4.6, 4.8, Math.PI], [4.6, 4.8, Math.PI]]) {
      addSeat(P('bench', x, z, rot, { col: [1.9, 0.6] }), { y: 0.49, z: 0.05 });
    }
    for (const [x, z] of [[-5.2, -5.2], [5.2, -5.2]]) P('tree', x, z, 0, { col: [1.2, 1.2] });
    for (const [x, z] of [[-7.4, -7.4], [7.4, -7.4], [-7.4, 7.4], [7.4, 7.4], [0, -7.4], [0, 7.4], [-7.4, 0], [7.4, 0]]) P('lamp', x, z, 0, { col: [0.4, 0.4] });
    P('car', 9.5, -4.5, Math.PI / 2, { v: 0 }); P('car', -9.5, 5, -Math.PI / 2, { v: 1 }); P('car', 3.5, 9.5, 0, { v: 2 });
    for (const [x, z, rot] of [[0, -9.5, 0], [0, 9.5, 0], [9.5, 0, Math.PI / 2], [-9.5, 0, Math.PI / 2]]) P('crosswalk', x, z, rot, { solid: false, deco: true });

    // 먼 스카이라인
    const far = rng(9);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + far() * 0.2, d = 27 + far() * 20;
      const w = 4 + far() * 5, h = 9 + far() * 20, dd = 4 + far() * 4;
      const wall = BUILD_COLORS[i % 5];
      const f = windowMaterial(K, Math.max(2, Math.round(w / 1.4)), Math.max(3, Math.round(h / 1.8)), wall, 500 + i);
      const sd = windowMaterial(K, Math.max(2, Math.round(dd / 1.4)), Math.max(3, Math.round(h / 1.8)), wall, 700 + i);
      const roof = K.mat(0xaab3bf);
      const b = K.mesh(new THREE.BoxGeometry(w, h, dd), [sd, sd, roof, roof, f, f], Math.cos(a) * d, h / 2 - 0.9, Math.sin(a) * d, false);
      K.trackGeo(b.geometry);
      b.rotation.y = -a + Math.PI / 2;
      decor.add(b);
    }
  }

  // ---------- 바다 ----------
  const PARASOL = [[0xe4575f, 0xffffff], [0x3a86e0, 0xffffff], [0xf2b93b, 0xffffff], [0x2fb7a0, 0xffffff]];
  const oceanBuilders = {
    palm(g, s, K) {
      const z = s.s, n = 6, lean = 1.1 * z, H = 4.2 * z;
      const pt = (t) => new THREE.Vector3(lean * t * t, H * t, 0);
      for (let i = 0; i < n; i++) {
        const a = pt(i / n), b = pt((i + 1) / n), mid = a.clone().add(b).multiplyScalar(0.5);
        const len = a.distanceTo(b) + 0.05;
        const seg = K.cyl(g, 0.12 * z * (1 - (i + 1) / n * 0.4), 0.17 * z * (1 - i / n * 0.4), len, mid.x, mid.y - len / 2, 0, i % 2 ? 0xa97c50 : 0xb98b5e, 7);
        seg.position.set(mid.x, mid.y, 0);
        seg.rotation.z = -Math.atan2(b.x - a.x, b.y - a.y);
      }
      const top = pt(1);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const leaf = K.sph(g, 1, top.x + Math.cos(ang) * 0.7 * z, top.y - 0.05, Math.sin(ang) * 0.7 * z, i % 2 ? 0x3caa5c : 0x2f9a50, 1.1 * z, 0.07 * z, 0.3 * z);
        leaf.rotation.y = -ang;
        leaf.rotation.z = -0.5;
      }
      K.sph(g, 0.14 * z, top.x, top.y - 0.15, 0.1, 0x6b4a2e); K.sph(g, 0.14 * z, top.x + 0.1, top.y - 0.2, -0.12, 0x7a5232);
    },
    parasol(g, s, K) {
      const [c1, c2] = PARASOL[s.v % PARASOL.length];
      K.cyl(g, 0.035, 0.035, 2.1, 0, 0, 0, 0xe8e2d6, 6);
      const geo = K.geo(`parasol${s.v}`, () => {
        const cg = new THREE.ConeGeometry(1.15, 0.5, 8, 1, true).toNonIndexed();
        const colors = [], a = new THREE.Color(c1), b = new THREE.Color(c2);
        const tri = cg.attributes.position.count / 3;
        for (let t = 0; t < tri; t++) { const c = Math.floor(t / 1) % 2 ? b : a; for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b); }
        cg.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        return cg;
      });
      const canopy = K.mesh(geo, K.mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide }), 0, 2.2, 0);
      g.add(canopy);
      K.sph(g, 0.06, 0, 2.5, 0, 0xe8e2d6);
    },
    lounger(g, s, K) {
      const c = [0xe4575f, 0x3a86e0, 0xf2b93b, 0x2fb7a0][s.v % 4];
      K.box(g, 0.75, 0.1, 1.15, 0, 0.22, 0.3, 0xf4f1ea);
      K.box(g, 0.77, 0.04, 1.17, 0, 0.32, 0.3, c);
      const back = K.box(g, 0.75, 0.1, 0.8, 0, 0, 0, 0xf4f1ea); back.position.set(0, 0.55, -0.45); back.rotation.x = 0.7;
      const cush = K.box(g, 0.77, 0.04, 0.8, 0, 0, 0, c); cush.position.set(0, 0.6, -0.46); cush.rotation.x = 0.7;
      for (const [x, z] of [[-0.3, 0.75], [0.3, 0.75]]) K.box(g, 0.06, 0.22, 0.06, x, 0, z, 0xd8d2c4);
    },
    rock(g, s, K) {
      const z = s.s;
      const a = K.ico(g, 0.7 * z, 0, 0.35 * z, 0, 0x8d8478, 1.15, 0.75, 0.95); a.rotation.y = s.v;
      K.ico(g, 0.4 * z, 0.75 * z, 0.2 * z, 0.3 * z, 0x7c746a, 1, 0.75, 1).rotation.y = s.v * 2;
    },
    towel(g, s, K) {
      const c = [0xe4575f, 0x3a86e0, 0xf2b93b][s.v % 3];
      K.box(g, 0.85, 0.025, 1.7, 0, 0, 0, 0xffffff); K.box(g, 0.2, 0.03, 1.7, -0.22, 0, 0, c); K.box(g, 0.2, 0.03, 1.7, 0.22, 0, 0, c);
    },
    sandcastle(g, s, K) {
      K.cyl(g, 0.5, 0.6, 0.35, 0, 0, 0, 0xeed39a, 10); K.cyl(g, 0.16, 0.2, 0.55, -0.35, 0.3, 0.1, 0xeed39a, 8); K.cyl(g, 0.16, 0.2, 0.55, 0.35, 0.3, -0.1, 0xeed39a, 8);
      K.cone(g, 0.2, 0.28, -0.35, 0.85, 0.1, 0xe4575f, 8); K.cone(g, 0.2, 0.28, 0.35, 0.85, -0.1, 0xe4575f, 8);
      K.cyl(g, 0.012, 0.012, 0.4, 0, 0.35, 0, 0xffffff, 4); K.box(g, 0.18, 0.1, 0.01, 0.1, 0.65, 0, 0x3a86e0);
    },
  };
  function buildOcean() {
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, oceanBuilders);
    const r = rng(3);
    for (const [x, z, s] of [[-11.2, -9, 0.95], [-12, 2.2, 1.05], [-9.5, 10.5, 0.9], [11, -10.5, 1.05], [12.2, 3, 0.85], [10, 11, 1.05], [1.5, -12.4, 1.15], [-3.5, 12.4, 0.95]]) {
      P('palm', x, z, r() * 6.28, { s, col: [0.6, 0.6] });
    }
    [[-5, -3, 0], [5, -2.4, 1], [-2.2, 5.6, 2], [6.5, 6.2, 3]].forEach(([x, z, v]) => {
      P('parasol', x, z, 0, { v, col: [0.3, 0.3] });
      addSeat(P('lounger', x - 1.2, z + 0.5, 0.3 - v * 0.1, { v, col: [0.8, 1.2] }), { y: 0.4, z: 0.62, mode: 'lie' });
      addSeat(P('lounger', x + 1.2, z + 0.4, -0.2 + v * 0.1, { v: v + 1, col: [0.8, 1.2] }), { y: 0.4, z: 0.62, mode: 'lie' });
    });
    [[-13, -12.6, 1.3, 1], [13, 12.7, 1.5, 2], [-12.8, 12.4, 1.1, 3], [12.9, -12.8, 1.2, 4]].forEach(([x, z, s, v]) => P('rock', x, z, 0, { s, v, col: [1.6 * s, 1.4 * s] }));
    [[-3, -7.5, 0.4, 0], [3.5, -5.5, -0.3, 1], [-7.5, 0.5, 1.2, 2]].forEach(([x, z, rot, v]) => P('towel', x, z, rot, { v, solid: false, deco: true }));
    P('sandcastle', 2.4, -5.2, 0, { solid: false, deco: true });

    // 바다: 물결치는 수면
    // 정점 간격 1.8 → 섬 가장자리(±14.4)에 정점이 정확히 맞아 섬 아래 수면만 깔끔히 가라앉힐 수 있어요
    const waterGeo = K.trackGeo(new THREE.PlaneGeometry(259.2, 259.2, 144, 144).rotateX(-Math.PI / 2));
    const waterBump = makeWaterBump(K);
    const water = new THREE.Mesh(waterGeo, K.track(new THREE.MeshStandardMaterial({
      color: 0x38bae0, roughness: 0.14, metalness: 0.12, bumpMap: waterBump, bumpScale: 0.06,
      transparent: true, opacity: 0.88, flatShading: false,
    })));
    water.position.y = -0.2;
    water.receiveShadow = false;
    decor.add(water);
    // 젖은 모래 둔덕(수면 아래로 은은하게 비침)
    const shelf = K.mesh(K.geo('shelf', () => new THREE.BoxGeometry(MAP_N + 4, 0.2, MAP_N + 4)), K.mat(0xcdb67f), 0, -0.4, 0, false);
    decor.add(shelf);
    // 해안선 거품
    const foam = new THREE.Group();
    const foamMat = K.track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
    const stripGeo = K.trackGeo(new THREE.PlaneGeometry(MAP_N + 4, 0.5).rotateX(-Math.PI / 2));
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(stripGeo, foamMat);
      const a = (i * Math.PI) / 2;
      f.position.set(Math.sin(a) * (HALF + 1.5), -0.27, Math.cos(a) * (HALF + 1.5));
      f.rotation.y = a;
      foam.add(f);
    }
    decor.add(foam);
    // 부두
    const pier = new THREE.Group();
    K.box(pier, 11, 0.12, 2.4, 0, -0.12, 0, 0xb98b5e);
    for (let i = 0; i < 9; i++) for (const sz of [-1.1, 1.1]) K.cyl(pier, 0.1, 0.1, 1.4, -4.6 + i * 1.15, -1.1, sz, 0x7a5232, 6);
    pier.position.set(HALF + 5.2, 0.1, -2);
    decor.add(pier);
    // 요트
    const boats = [[24, 14, 0.3], [-22, -20, 2.4], [-26, 12, 4.5]].map(([x, z, ry], i) => {
      const b = new THREE.Group();
      K.box(b, 2.4, 0.5, 0.95, 0, -0.1, 0, i % 2 ? 0xe4575f : 0x3a86e0);
      K.cyl(b, 0.04, 0.04, 2.8, 0, 0.35, 0, 0xe8e2d6, 6);
      const sail = new THREE.Mesh(K.trackGeo(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0.5, 0, 0, 3.0, 0, 1.1, 0.5, 0], 3)).setIndex([0, 1, 2]).toNonIndexed()), K.track(new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.9 })));
      sail.geometry.computeVertexNormals();
      sail.castShadow = true;
      b.add(sail);
      b.position.set(x, -0.15, z);
      b.rotation.y = ry;
      decor.add(b);
      return b;
    });
    // 먼 섬
    const isle = K.mesh(K.geo('isle', () => new THREE.SphereGeometry(1, 18, 9)), K.mat(0x5fae6a, { flatShading: false }), -44, -2.2, -40, false);
    isle.scale.set(18, 8, 16);
    decor.add(isle);

    const arr = waterGeo.attributes.position.array, n = arr.length / 3;
    const live = []; // 물결을 계산할 정점(섬 바깥 ~ 반경 50)
    const IS = HALF + 0.4;
    for (let i = 0; i < n; i++) {
      const x = arr[i * 3], z = arr[i * 3 + 2];
      if (Math.abs(x) <= IS && Math.abs(z) <= IS) arr[i * 3 + 1] = -0.7; // 섬 아래: 모래 둔덕 밑으로
      else if (Math.abs(x) < 50 && Math.abs(z) < 50) live.push(i);
    }
    themeTick = (dt, t) => {
      for (const i of live) {
        const x = arr[i * 3], z = arr[i * 3 + 2];
        arr[i * 3 + 1] = Math.sin(x * 0.27 + t * 1.3) * 0.06 + Math.cos(z * 0.23 + t * 1.1) * 0.05 + Math.sin((x + z) * 0.12 + t * 0.7) * 0.05;
      }
      waterGeo.attributes.position.needsUpdate = true;
      waterBump.offset.set(t * 0.025, t * 0.018);
      const lap = Math.sin(t * 0.9);
      foam.scale.setScalar(1 + lap * 0.02);
      foamMat.opacity = 0.45 + (lap * 0.5 + 0.5) * 0.35;
      boats.forEach((b, i) => { b.position.y = -0.15 + Math.sin(t * 1.2 + i * 2) * 0.06; b.rotation.z = Math.sin(t * 0.9 + i) * 0.05; });
    };
  }

  const EXTRA_BUILD = createExtraBuilders({
    getK: () => K,
    addSlot, addSeat, farGround, placeFree, windowMaterial, rng,
    decor, HALF, MAP_N,
    isEffectsOn: () => (gfxNow ? !!gfxNow.effects : true),
    setThemeTick: (fn) => { themeTick = fn; },
  });
  const BUILD = { white: buildWhite, forest: buildForest, city: buildCity, ocean: buildOcean, ...EXTRA_BUILD };

  // ---------- 사용자 블록 (InstancedMesh) ----------
  const blockGeo = new THREE.BoxGeometry(0.98, 0.98, 0.98);
  const blockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const blockMesh = new THREE.InstancedMesh(blockGeo, blockMat, MAX_BLOCKS);
  blockMesh.castShadow = true;
  blockMesh.receiveShadow = true;
  blockMesh.count = 0;
  blockMesh.userData.kind = 'block';
  blockMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLOCKS * 3), 3);
  scene.add(blockMesh);
  let blockKeys = []; // instanceId -> key
  const blocks = new Map(); // key -> {ix, iy, iz, c}

  function rebuildBlocks() {
    blockKeys = [...blocks.keys()].slice(0, MAX_BLOCKS);
    blockKeys.forEach((key, i) => {
      const b = blocks.get(key);
      m4.makeTranslation(cellToWorld(b.ix), b.iy + 0.5, cellToWorld(b.iz));
      blockMesh.setMatrixAt(i, m4);
      blockMesh.setColorAt(i, col.set(b.c));
    });
    blockMesh.count = blockKeys.length;
    blockMesh.instanceMatrix.needsUpdate = true;
    blockMesh.instanceColor.needsUpdate = true;
    blockMesh.computeBoundingSphere();
  }
  function setBlock(key, data) {
    if (data) blocks.set(key, data); else blocks.delete(key);
    rebuildBlocks();
  }
  function clearBlocks() { blocks.clear(); rebuildBlocks(); }
  const columnHeight = (ix, iz) => {
    let h = 0;
    for (let y = 0; y < MAX_LEVEL; y++) if (blocks.has(`${ix}_${y}_${iz}`)) h = y + 1;
    return h;
  };

  // 블록 놓기 미리보기
  const ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.18, depthWrite: false }));
  ghost.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01)), new THREE.LineBasicMaterial({ color: 0x3b82f6 })));
  ghost.visible = false;
  scene.add(ghost);

  // 클릭 이동 목적지 마커
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.26, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.8, depthWrite: false }));
  marker.visible = false;
  scene.add(marker);

  // ---------- 충돌 (Y축 포함) ----------
  // 발 높이(feetY) 기준으로 몸통(feetY ~ feetY+BODY_H)과 겹치는 고체만 벽으로 취급해요.
  // 윗면이 feetY+STEP 이하인 고체는 '밟을 수 있는 바닥'이 되고, 머리 위에 떠 있는 블록 밑으로는 지나갈 수 있어요.
  // cb(minY, maxY) 가 true 를 돌려주면 순회를 멈춰요.
  function eachSolid(x, z, r, cb) {
    if (!customGroup) { // 내 맵은 소품 충돌이 없어요(바닥은 평평하게 걸어요)
      for (const o of obstacles) {
        if (x + r > o.minX && x - r < o.maxX && z + r > o.minZ && z - r < o.maxZ && cb(o.minY, o.maxY)) return true;
      }
    }
    const ix = worldToCell(x), iz = worldToCell(z);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const cx = ix + dx, cz = iz + dz;
      const wx = cellToWorld(cx), wz = cellToWorld(cz);
      if (!(x + r > wx - 0.5 && x - r < wx + 0.5 && z + r > wz - 0.5 && z - r < wz + 0.5)) continue;
      for (let y = 0; y < MAX_LEVEL; y++) if (blocks.has(`${cx}_${y}_${cz}`) && cb(y, y + 1)) return true;
    }
    return false;
  }
  function blocked(x, z, r, feetY = 0) {
    if (Math.abs(x) > HALF - r || Math.abs(z) > HALF - r) return true;
    return eachSolid(x, z, r, (lo, hi) => lo < feetY + BODY_H - 0.02 && hi > feetY + STEP);
  }
  // 발밑에서 가장 높은 '밟을 수 있는' 면 (바닥 0, 블록 기둥 윗면, 소품 윗면)
  function getGroundY(x, z, r = 0.28, feetY = 0) {
    let g = 0;
    const lim = feetY + STEP + 1e-4;
    eachSolid(x, z, r * 0.75, (lo, hi) => { if (hi <= lim && hi > g) g = hi; return false; });
    return g;
  }
  // 몸이 고체 안에 끼었을 때(내 위치에 블록이 생기는 등) 올라설 수 있는 높이. 너무 높으면 null
  function liftOut(x, z, r, feetY, maxLift = 1.6) {
    let top = feetY;
    eachSolid(x, z, r, (lo, hi) => { if (lo < feetY + BODY_H - 0.02 && hi > feetY + STEP && hi > top) top = hi; return false; });
    if (top === feetY || top - feetY > maxLift) return null;
    return blocked(x, z, r, top) ? null : top;
  }
  // 축별로 미끄러지며 이동
  function moveWithCollision(pos, dx, dz, r = 0.28, feetY = 0) {
    if (!blocked(pos.x + dx, pos.z, r, feetY)) pos.x += dx;
    if (!blocked(pos.x, pos.z + dz, r, feetY)) pos.z += dz;
    return pos;
  }
  function findSpawn() {
    for (let i = 0; i < 80; i++) {
      const a = Math.random() * Math.PI * 2, d = 1 + Math.random() * (2 + i * 0.1);
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (!blocked(x, z, 0.35, 0)) return { x, z, y: 0 };
    }
    return { x: 0, z: 0, y: 0 };
  }
  // 지금 위치가 막혀 있으면(테마 전환 등) 가까운 빈 자리로. 반환값의 y 는 그 자리의 바닥 높이
  function freeSpot(x, z, feetY = 0) {
    if (!blocked(x, z, 0.3, feetY)) return { x, z, y: feetY };
    const up = liftOut(x, z, 0.3, feetY);
    if (up !== null) return { x, z, y: up };
    for (let d = 0.6; d < 14; d += 0.6) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const nx = x + Math.cos(a) * d, nz = z + Math.sin(a) * d;
        if (!blocked(nx, nz, 0.35, 0)) return { x: nx, z: nz, y: getGroundY(nx, nz, 0.35, 0) };
      }
    }
    return findSpawn();
  }
  // (x,z) 근처에서 가장 가까운 앉을 자리 (maxD 이내)
  function nearestSeat(x, z, maxD = 1.3) {
    if (customGroup) return null;
    let best = null, bd = maxD;
    for (const s of seats) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // ---------- 그래픽 옵션 (실행 중 변경) ----------
  // perfScale: 카메라 · 트래킹 때문에 버벅이는 동안만 room.js 가 해상도를 잠시 낮춰요 (1 = 설정 그대로)
  let perfScale = 1, gfxNow = gfx;
  function applyDpr() {
    const pr = Math.max(Math.min(1, dprFor(gfxNow)), dprFor(gfxNow) * perfScale);
    if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); resize(); }
  }
  function setPerfScale(s) { perfScale = s; applyDpr(); }
  function applyGfx(g) {
    if (!g) return;
    const shadows = !!g.shadows;
    if (renderer.shadowMap.enabled !== shadows || sun.castShadow !== shadows) {
      renderer.shadowMap.enabled = shadows;
      sun.castShadow = shadows;
      scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); });
    }
    const size = clampShadow(g.shadowSize || 4096);
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose(); sun.shadow.map = null;
    }
    gfxNow = g;
    applyDpr();
  }

  // ---------- 레이캐스트 ----------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(clientX, clientY, extra = []) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects([...extra, blockMesh, tiles, props], true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.avatarUid && o.parent) { if (o.userData.avatarUid) break; o = o.parent; }
      if (o && o.userData.avatarUid) return { type: 'avatar', uid: o.userData.avatarUid, point: h.point };
      if (h.object === blockMesh) {
        const key = blockKeys[h.instanceId];
        const b = blocks.get(key);
        if (!b) continue;
        return { type: 'block', key, ...b, point: h.point, normal: h.face?.normal?.clone() };
      }
      if (h.object === tiles) {
        return { type: 'tile', ix: worldToCell(h.point.x), iz: worldToCell(h.point.z), point: h.point };
      }
      return { type: 'prop', point: h.point };
    }
    return null;
  }

  function resize() {
    const w = container.clientWidth || window.innerWidth, h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();

  // 물결/요트 등 테마 애니메이션
  function update(dt) {
    time += dt;
    themeTick?.(dt, time);
  }

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    themeToken++; customToken++;
    onLoading?.(false);
    clearTheme();
    clearCustom();
    skyTex?.dispose();
    tileTex?.dispose();
    envRT?.dispose();
    scene.environment = null;
    scene.background = null;
    for (const o of [base, tiles, grid, blockMesh, ghost, marker]) { scene.remove(o); disposeObject(o); }
    tiles.dispose?.(); blockMesh.dispose?.();
    scene.clear();
    renderer.dispose();
    renderer.forceContextLoss?.();
    renderer.domElement.remove();
  }

  setTheme(initialTheme);

  return {
    scene, camera, renderer, canvas: renderer.domElement,
    pick, resize, dispose, update,
    setTheme, get theme() { return theme; },
    setCustomMap, get customMap() { return !!customGroup; },
    setBlock, clearBlocks, blocks, columnHeight,
    ghost, marker,
    moveWithCollision, blocked, getGroundY, liftOut, findSpawn, freeSpot,
    seats, nearestSeat, applyGfx, setPerfScale,
  };
}
