// 추가 3D 맵 8종: 노을 캠프 · 벚꽃 공원 · 루프탑 · 겨울 마을 · 우주 기지 · 오아시스 · 라운지 · 가을 마당
// - 모든 지오메트리/재질/텍스처는 K(makeKit) 또는 decor/props 에 등록되어 테마 전환 시 자동 dispose 됩니다.
// - 북쪽 화면 공유 스크린 위치 (x: -3.5..3.5, z: -12.2)와 중앙 스폰 영역은 시야를 가리지 않도록 비워 둡니다.
import * as THREE from 'three';
import { tr } from './i18n.js';

export const EXTRA_THEMES = [
  { id: 'camp', label: tr('노을 캠프'), colors: ['#f59d62', '#393268'] },
  { id: 'sakura', label: tr('벚꽃 공원'), colors: ['#ffd1e1', '#95d2f7'] },
  { id: 'rooftop', label: tr('루프탑'), colors: ['#e89c7e', '#24355f'] },
  { id: 'snow', label: tr('겨울 마을'), colors: ['#eef6ff', '#7ba4d0'] },
  { id: 'space', label: tr('우주 기지'), colors: ['#64d8ff', '#101833'] },
  { id: 'desert', label: tr('오아시스'), colors: ['#f4c675', '#2cb5c8'] },
  { id: 'studio', label: tr('라운지'), colors: ['#f3e7d8', '#c88d65'] },
  { id: 'autumn', label: tr('가을 마당'), colors: ['#f08c4b', '#d9483b'] },
];

export const EXTRA_ENV = {
  camp: {
    skyTop: '#24224d', skyMid: '#8a4870', skyBot: '#f39c64',
    fog: '#7a4d6b', near: 22, far: 74,
    hemiSky: '#ffd3b0', hemiGround: '#3d4c3b', hemiI: 1.25,
    sun: '#ffad69', sunI: 1.75, sunPos: [-16, 11, -14],
    exposure: 1.02, base: '#3d5438', ground: '#4a6441', roughness: 0.95,
  },
  sakura: {
    skyTop: '#89c9f5', skyMid: '#d8edff', skyBot: '#ffe7f0',
    fog: '#f8e9f0', near: 22, far: 68,
    hemiSky: '#fff5fa', hemiGround: '#8dbb7e', hemiI: 1.65,
    sun: '#fff2e6', sunI: 2.0, sunPos: [12, 22, 10],
    exposure: 1.02, base: '#6ca35c', ground: '#95ca7e', roughness: 0.93,
  },
  rooftop: {
    skyTop: '#1b294d', skyMid: '#4c5f8c', skyBot: '#e3967a',
    fog: '#495a80', near: 26, far: 86,
    hemiSky: '#d4e2ff', hemiGround: '#594842', hemiI: 1.35,
    sun: '#ffb98c', sunI: 1.85, sunPos: [-18, 12, -10],
    exposure: 1.04, base: '#493c34', ground: null, roughness: 0.85,
  },
  snow: {
    skyTop: '#5b82b0', skyMid: '#b5d1ec', skyBot: '#edf5fc',
    fog: '#dceaf6', near: 22, far: 72,
    hemiSky: '#eaf4ff', hemiGround: '#b2c8dd', hemiI: 1.65,
    sun: '#fff6e4', sunI: 1.85, sunPos: [13, 18, 12],
    exposure: 1.0, base: '#c7d9ea', ground: '#e4eff9', roughness: 0.88,
  },
  space: {
    skyTop: '#060917', skyMid: '#101a38', skyBot: '#1d2d57',
    fog: '#111a36', near: 36, far: 120,
    hemiSky: '#d8f1ff', hemiGround: '#4a5a7c', hemiI: 1.65,
    sun: '#f4f9ff', sunI: 2.05, sunPos: [16, 24, 12],
    exposure: 1.04, base: '#2c3752', ground: null, roughness: 0.72,
  },
  desert: {
    skyTop: '#2e93db', skyMid: '#8cd3f7', skyBot: '#fbe7bd',
    fog: '#f3dfb8', near: 26, far: 88,
    hemiSky: '#e8f6ff', hemiGround: '#e4ba7a', hemiI: 1.65,
    sun: '#fff0c2', sunI: 2.25, sunPos: [15, 22, -10],
    exposure: 1.02, base: '#c99957', ground: '#e6c080', roughness: 0.96,
  },
  studio: {
    skyTop: '#f5efe6', skyMid: '#f2e9dc', skyBot: '#e8dccb',
    fog: '#eee4d6', near: 30, far: 84,
    hemiSky: '#fffaf2', hemiGround: '#d8c3a8', hemiI: 1.75,
    sun: '#fff4df', sunI: 1.7, sunPos: [11, 20, 14],
    exposure: 1.0, base: '#b58d63', ground: '#e9dfd0', roughness: 0.82,
  },
  autumn: {
    skyTop: '#5694cf', skyMid: '#c6daf0', skyBot: '#ffe0b3',
    fog: '#efd9be', near: 26, far: 88,
    hemiSky: '#fff0db', hemiGround: '#9f7d4e', hemiI: 1.5,
    sun: '#ffd28e', sunI: 2.1, sunPos: [-14, 16, 12],
    exposure: 1.02, base: '#7c6b3d', ground: '#b59958', roughness: 0.94,
  },
};

export function createExtraTileColors({ cellToWorld, HALF }) {
  return {
    camp(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const dFire = Math.hypot(x, z + 1.5);
      if (dFire < 4.1) return out.set(0x8d7258).offsetHSL(0, 0, (r() - 0.5) * 0.05);
      const onPath = Math.abs(x - 1.4 * Math.sin(z * 0.25)) < 0.85 && z > -10 && z < 12;
      if (onPath) return out.set(0x9a8268).offsetHSL(0, 0, (r() - 0.5) * 0.04);
      return out.setHSL(0.28 + r() * 0.03, 0.36, 0.34 + r() * 0.04 + ((ix + iz) % 2 ? 0.012 : 0));
    },
    sakura(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const onPath = Math.abs(x - 2.0 * Math.sin(z * 0.24)) < 1.15 || (Math.abs(z - 1.5) < 1.05 && Math.abs(x) < 9);
      if (onPath) return out.set(0xf0e4d7).offsetHSL(0, 0, (r() - 0.5) * 0.03);
      if (r() < 0.14) return out.set(0xf7c5d8).offsetHSL(0, 0, (r() - 0.5) * 0.04); // 흩어진 꽃잎
      return out.setHSL(0.27 + r() * 0.025, 0.46, 0.57 + r() * 0.04 + ((ix + iz) % 2 ? 0.012 : 0));
    },
    rooftop(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const edge = HALF - Math.max(Math.abs(x), Math.abs(z));
      if (edge < 1.1) return out.setHSL(0.61, 0.1, 0.32 + r() * 0.02); // 외곽 슬레이트
      if (edge < 1.85) return out.setHSL(0.11, 0.42, 0.58); // 은은한 데크 테두리
      const plank = iz % 2 ? 0.46 : 0.42;
      return out.setHSL(0.075 + r() * 0.012, 0.34, plank + r() * 0.03);
    },
    snow(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const dPond = Math.hypot(x - 7.5, z + 6.5);
      if (dPond < 3.6) return out.set(0xbbe6ff).offsetHSL(0, 0, (r() - 0.5) * 0.025); // 얼음 연못
      const onPath = Math.abs(x) < 1.15 && z > -9 && z < 11 || Math.abs(z - 2) < 1.05 && Math.abs(x) < 8.5;
      if (onPath) return out.set(0xc9d1dc).offsetHSL(0, 0, (r() - 0.5) * 0.04); // 돌길
      return out.setHSL(0.58, 0.18, 0.92 + r() * 0.04 + ((ix + iz) % 2 ? 0.01 : 0));
    },
    space(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const d = Math.hypot(x, z);
      const edge = HALF - Math.max(Math.abs(x), Math.abs(z));
      if (edge < 1.05) return out.set(0x2d3a59).offsetHSL(0, 0, (r() - 0.5) * 0.02);
      if (edge < 1.95 && (ix + iz) % 3 === 0) return out.set(0x52d6f5); // 사이안 도크 라인
      if (d > 4.2 && d < 5.05) return out.set(0x7be0fa); // 중앙 착륙 링
      const panel = (Math.floor(ix / 2) + Math.floor(iz / 2)) % 2 ? 0.87 : 0.81;
      return out.setHSL(0.61, 0.14, panel + r() * 0.02);
    },
    desert(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const dOasis = Math.hypot(x - 5.8, z + 4.8);
      if (dOasis < 5.3) return out.setHSL(0.29 + r() * 0.025, 0.52, 0.48 + r() * 0.04); // 오아시스 풀밭
      const wave = Math.sin(x * 0.45 + z * 0.28) * 0.025;
      return out.setHSL(0.105 + r() * 0.012, 0.62, 0.72 + wave + r() * 0.025);
    },
    studio(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      // 중앙 아늑한 직조 러그
      if (Math.abs(x) < 5.2 && z > -5.2 && z < 4.8) {
        const border = Math.abs(x) > 4.4 || z < -4.4 || z > 4.0;
        if (border) return out.set(0xd79b78).offsetHSL(0, 0, (r() - 0.5) * 0.02);
        return out.set(0xf6eee4).offsetHSL(0, 0, ((ix + iz) % 2 ? 0.012 : -0.01) + (r() - 0.5) * 0.015);
      }
      const grain = (ix % 2 === 0 ? 0.015 : -0.015) + ((ix + iz * 2) % 3 === 0 ? 0.01 : 0);
      return out.setHSL(0.088, 0.36, 0.69 + grain + (r() - 0.5) * 0.02);
    },
    autumn(ix, iz, r, out) {
      const x = cellToWorld(ix), z = cellToWorld(iz);
      const onPath = Math.abs(x - 1.9 * Math.sin(z * 0.25)) < 1.15;
      if (onPath) return out.set(0xc99c72).offsetHSL(0, 0, (r() - 0.5) * 0.04);
      const leaf = r();
      if (leaf < 0.08) return out.set(0xd95638);
      if (leaf < 0.16) return out.set(0xf0b23a);
      return out.setHSL(0.2 + r() * 0.03, 0.44, 0.47 + r() * 0.04 + ((ix + iz) % 2 ? 0.012 : 0));
    },
  };
}

// 공통 부드러운 원형 파티클 텍스처 (꽃잎 · 눈 · 불티 · 낙엽 · 별)
function makeParticleTex(K, shape = 'circle') {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  const g = c.getContext('2d');
  if (shape === 'petal') {
    g.translate(16, 16);
    g.rotate(0.4);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(0, 0, 11, 7, 0, 0, Math.PI * 2);
    g.fill();
  } else if (shape === 'diamond') {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(16, 2); g.lineTo(29, 16); g.lineTo(16, 30); g.lineTo(3, 16); g.closePath();
    g.fill();
  } else {
    const grad = g.createRadialGradient(16, 16, 1, 16, 16, 15);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
  }
  return K.tex(c);
}

// 부드러운 빛 후광 스프라이트 (모닥불·랜턴·석등 주변 은은한 글로우)
function addGlow(K, parent, x, y, z, size, color = 0xffcf70, opacity = 0.52) {
  const mat = K.track(new THREE.SpriteMaterial({
    map: makeParticleTex(K, 'circle'),
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  const sp = new THREE.Sprite(mat);
  sp.position.set(x, y, z);
  sp.scale.set(size, size, 1);
  parent.add(sp);
  return sp;
}

// 고해상도(512x512) 연못/오아시스 수면 텍스처 (잔물결 + 커스틱 반짝임)
function makePondMaterial(K, baseHex) {
  const S = 512;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d');
  const col = new THREE.Color(baseHex);
  const deep = '#' + col.clone().multiplyScalar(0.84).getHexString();
  const bright = '#' + col.clone().lerp(new THREE.Color(0xffffff), 0.28).getHexString();
  const bg = g.createRadialGradient(S / 2, S / 2, 24, S / 2, S / 2, S / 2);
  bg.addColorStop(0, deep);
  bg.addColorStop(0.76, '#' + col.getHexString());
  bg.addColorStop(1, bright);
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  // 잔잔한 동심원 물결 + 수면 광채 링
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  for (let i = 1; i <= 5; i++) {
    g.lineWidth = i === 5 ? 3 : 2;
    g.beginPath();
    g.arc(S / 2 + (i % 2 ? 12 : -10), S / 2 + (i % 2 ? -8 : 10), i * 44, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const rad = 50 + (i % 5) * 42;
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.beginPath();
    g.ellipse(S / 2 + Math.cos(a) * rad, S / 2 + Math.sin(a) * rad, 18, 7, a + 0.5, 0, Math.PI * 2);
    g.fill();
  }
  return K.track(new THREE.MeshStandardMaterial({
    map: K.tex(c),
    roughness: 0.14,
    metalness: 0.15,
    transparent: true,
    opacity: 0.9,
    flatShading: false,
  }));
}

// 고해상도(512x256) 우주 행성 텍스처 (줄무늬 가스 행성 · 고리 · 대륙이 있는 지구)
function makePlanetTexture(K, kind) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  if (kind === 'gas') {
    const bands = [
      [0, '#d89b72'], [0.14, '#efb88e'], [0.28, '#c9825c'], [0.42, '#f4cba3'],
      [0.56, '#d98f65'], [0.7, '#ecc098'], [0.84, '#c27954'], [1, '#d89b72'],
    ];
    const gr = g.createLinearGradient(0, 0, 0, 256);
    for (const [stop, col] of bands) gr.addColorStop(stop, col);
    g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
    // 대기 소용돌이 줄무늬
    for (let i = 0; i < 18; i++) {
      const y = (i / 18) * 256;
      g.strokeStyle = i % 2 ? 'rgba(255,240,220,0.22)' : 'rgba(120,58,34,0.16)';
      g.lineWidth = 4 + (i % 3) * 3;
      g.beginPath();
      for (let x = 0; x <= 512; x += 16) {
        const wy = y + Math.sin(x * 0.03 + i) * 4;
        if (x === 0) g.moveTo(x, wy); else g.lineTo(x, wy);
      }
      g.stroke();
    }
    // 대적반 포인트
    g.fillStyle = 'rgba(195, 92, 62, 0.55)';
    g.beginPath(); g.ellipse(310, 152, 34, 18, -0.1, 0, Math.PI * 2); g.fill();
  } else {
    // 지구: 깊은 바다 + 대륙 + 극지방 빙하
    const og = g.createLinearGradient(0, 0, 0, 256);
    og.addColorStop(0, '#5ea8f5'); og.addColorStop(0.5, '#2b78d6'); og.addColorStop(1, '#4c98eb');
    g.fillStyle = og; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#53b86e';
    const lands = [[120, 95, 58, 36], [160, 155, 36, 42], [295, 88, 72, 38], [330, 142, 48, 34], [430, 168, 38, 26], [70, 145, 28, 22]];
    for (const [lx, ly, rx, ry] of lands) {
      g.beginPath(); g.ellipse(lx, ly, rx, ry, 0.25, 0, Math.PI * 2); g.fill();
    }
    // 극지방 빙하
    g.fillStyle = 'rgba(245,252,255,0.88)';
    g.fillRect(0, 0, 512, 18); g.fillRect(0, 238, 512, 18);
  }
  return K.tex(c);
}

// 공통 환경 파티클 생성기 (gfx.effects 토글을 실시간 반영)
function createParticles(K, decor, r, {
  count, span = 28, minY = 0.2, maxY = 12, size = 0.25,
  colors = [0xffffff], shape = 'circle', speedY = -1.2,
  driftX = 0.4, sway = 0.5, opacity = 0.9, additive = false,
}) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  const speed = new Float32Array(count);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (r() - 0.5) * span;
    pos[i * 3 + 1] = minY + r() * (maxY - minY);
    pos[i * 3 + 2] = (r() - 0.5) * span;
    c.set(colors[Math.floor(r() * colors.length)]);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    phase[i] = r() * Math.PI * 2;
    speed[i] = 0.7 + r() * 0.65;
  }
  const geo = K.trackGeo(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = K.track(new THREE.PointsMaterial({
    size, map: makeParticleTex(K, shape), vertexColors: true,
    transparent: true, opacity, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }));
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  decor.add(pts);

  return {
    mesh: pts,
    update(dt, t, enabled) {
      pts.visible = enabled;
      if (!enabled) return;
      const halfSpan = span / 2;
      for (let i = 0; i < count; i++) {
        const sp = speed[i];
        let x = pos[i * 3] + (driftX * sp + Math.sin(t * 1.1 + phase[i]) * sway) * dt;
        let y = pos[i * 3 + 1] + speedY * sp * dt;
        let z = pos[i * 3 + 2] + Math.cos(t * 0.9 + phase[i]) * sway * 0.65 * dt;
        if (speedY < 0 && y < minY) { y = maxY; x = (r() - 0.5) * span; z = (r() - 0.5) * span; }
        if (speedY > 0 && y > maxY) { y = minY; x = (r() - 0.5) * span; z = (r() - 0.5) * span; }
        if (x > halfSpan) x -= span; else if (x < -halfSpan) x += span;
        if (z > halfSpan) z -= span; else if (z < -halfSpan) z += span;
        pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

export function createExtraBuilders(ctx) {
  const {
    getK, addSlot, addSeat, farGround, placeFree, windowMaterial, rng,
    decor, HALF, MAP_N, isEffectsOn, setThemeTick,
  } = ctx;

  // ================================================================ 1. 노을 캠핑장 (camp)
  const campBuilders = {
    campfire(g, s, K) {
      // 돌 테두리
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        K.ico(g, 0.24 + (i % 2) * 0.05, Math.cos(a) * 0.92, 0.14, Math.sin(a) * 0.92, i % 2 ? 0x7c7874 : 0x676360, 1.1, 0.72, 1);
      }
      // 바닥 숯
      K.cyl(g, 0.75, 0.82, 0.08, 0, 0, 0, 0x2a201d, 12);
      // 엇갈린 장작
      for (let i = 0; i < 4; i++) {
        const log = K.cyl(g, 0.08, 0.09, 1.15, 0, 0, 0, 0x5d3922, 7);
        log.position.set(0, 0.14, 0);
        log.rotation.z = Math.PI / 2 - 0.18;
        log.rotation.y = (i / 4) * Math.PI;
      }
      // 불꽃(외곽 주황 + 내부 노랑, themeTick 에서 흔들림) + 따뜻한 화염 후광
      const f1 = K.cone(g, 0.42, 0.95, 0, 0.16, 0, 0xff6b26, 8, { emissive: 0xff5a1f, emissiveIntensity: 1.2, roughness: 0.4 });
      const f2 = K.cone(g, 0.25, 0.68, 0.04, 0.2, -0.02, 0xffd24d, 8, { emissive: 0xffc633, emissiveIntensity: 1.4, roughness: 0.3 });
      f1.castShadow = false; f2.castShadow = false;
      addGlow(K, g, 0, 0.68, 0, 2.1, 0xffa64d, 0.42);
      g.userData.flames = [f1, f2];
    },
    tent(g, s, K) {
      const cloth = [0xd96b43, 0x4f8a6e, 0xdca03e][s.v % 3];
      const trim = 0xf4ead8;
      // 삼각 A프레임 텐트 본체
      const shape = new THREE.Shape();
      shape.moveTo(-1.35, 0); shape.lineTo(0, 1.95); shape.lineTo(1.35, 0); shape.closePath();
      const geo = K.trackGeo(new THREE.ExtrudeGeometry(shape, { depth: 2.5, bevelEnabled: false }));
      geo.translate(0, 0, -1.25);
      const body = K.mesh(geo, K.mat(cloth, { roughness: 0.88, tex: 'fabric' }), 0, 0, 0);
      g.add(body);
      // 앞면 어두운 입구 + 말린 천
      K.box(g, 0.92, 1.18, 0.06, 0, 0, 1.24, 0x262028);
      K.box(g, 0.22, 1.28, 0.12, -0.58, 0, 1.26, trim);
      K.box(g, 0.22, 1.28, 0.12, 0.58, 0, 1.26, trim);
      // 상단 능선 바
      const ridge = K.cyl(g, 0.045, 0.045, 2.7, 0, 0, 0, 0x7c5432, 6);
      ridge.rotation.x = Math.PI / 2;
      ridge.position.y = 1.96;
      // 입구 랜턴 (따뜻한 빛)
      const lamp = K.cyl(g, 0.11, 0.11, 0.24, 0.95, 0, 1.4, 0xfff0b5, 8, { emissive: 0xffc456, emissiveIntensity: 1.1 });
      K.cyl(g, 0.14, 0.14, 0.05, 0.95, 0.24, 1.4, 0x3b3330, 8);
      lamp.castShadow = false;
    },
    logseat(g, s, K) {
      K.cyl(g, 0.22, 0.24, 0.34, -0.78, 0, 0, 0x7a5132, 8);
      K.cyl(g, 0.22, 0.24, 0.34, 0.78, 0, 0, 0x7a5132, 8);
      const log = K.cyl(g, 0.21, 0.21, 2.0, 0, 0, 0, 0x6b4528, 9);
      log.rotation.z = Math.PI / 2; log.position.y = 0.5;
      K.box(g, 0.6, 0.06, 0.42, 0, 0.69, 0, [0xd96b43, 0xe8c474, 0x5c9678][s.v % 3]); // 방석
    },
    mat(g, s, K) {
      K.box(g, 0.95, 0.06, 1.9, 0, 0, 0, [0x4f8a6e, 0xd96b43][s.v % 2]);
      K.box(g, 0.7, 0.14, 0.36, 0, 0.06, -0.66, 0xf6eedf); // 베개
    },
    table(g, s, K) {
      K.box(g, 1.9, 0.1, 0.95, 0, 0.68, 0, 0x9b6b43);
      for (const [x, z] of [[-0.8, -0.36], [0.8, -0.36], [-0.8, 0.36], [0.8, 0.36]]) K.box(g, 0.08, 0.68, 0.08, x, 0, z, 0x5c3e26);
      // 랜턴 + 컵 2개 + 쿨러박스
      K.cyl(g, 0.09, 0.1, 0.24, -0.35, 0.78, 0, 0xfff0b5, 8, { emissive: 0xffc456, emissiveIntensity: 1.0 });
      K.cyl(g, 0.06, 0.055, 0.13, 0.35, 0.78, 0.12, 0xe85d4a, 8);
      K.cyl(g, 0.06, 0.055, 0.13, 0.55, 0.78, -0.1, 0x4f9ad8, 8);
      K.box(g, 0.65, 0.44, 0.44, 1.35, 0, 0, 0x3f88b8);
      K.box(g, 0.68, 0.08, 0.47, 1.35, 0.44, 0, 0xf4f4f2);
    },
    pine(g, s, K) {
      const z = s.s;
      K.cyl(g, 0.14 * z, 0.2 * z, 1.0 * z, 0, 0, 0, 0x4f3522, 7);
      K.cone(g, 1.35 * z, 1.45 * z, 0, 0.75 * z, 0, 0x24553a);
      K.cone(g, 1.02 * z, 1.3 * z, 0, 1.6 * z, 0, 0x2d6847);
      K.cone(g, 0.7 * z, 1.15 * z, 0, 2.4 * z, 0, 0x397b55);
    },
    woodpile(g, s, K) {
      for (let row = 0; row < 3; row++) {
        for (let i = 0; i < 4 - row; i++) {
          const x = (i - (3 - row) / 2) * 0.22;
          const l = K.cyl(g, 0.09, 0.09, 0.9, x, 0, 0, row % 2 ? 0x734a2c : 0x8a5b38, 7);
          l.rotation.x = Math.PI / 2; l.position.y = 0.09 + row * 0.16;
        }
      }
    },
    rock(g, s, K) {
      const z = s.s;
      K.ico(g, 0.55 * z, 0, 0.3 * z, 0, 0x6f6c6a, 1.15, 0.72, 0.95).rotation.y = s.v;
    },
  };

  function buildCamp() {
    const K = getK();
    farGround(EXTRA_ENV.camp.ground);
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, campBuilders);
    const r = rng(101);

    // 중앙 모닥불 + 따뜻한 점조명
    const fire = P('campfire', 0, -1.5, 0, { col: [2.0, 2.0], noStand: true });
    const fireLight = new THREE.PointLight(0xff8e3c, 5.5, 16, 1.6);
    fireLight.position.set(0, 1.25, -1.5);
    decor.add(fireLight);

    // 모닥불 주변 통나무 의자 5개 (원형으로 둘러앉기)
    const seatAngles = [-2.2, -1.1, 0, 1.1, 2.2];
    seatAngles.forEach((ang, idx) => {
      const dist = 3.25;
      const sx = Math.sin(ang) * dist;
      const sz = -1.5 + Math.cos(ang) * dist;
      const seatRot = Math.atan2(-sx, -1.5 - sz);
      addSeat(P('logseat', sx, sz, seatRot, { v: idx, col: [2.0, 0.65] }), { y: 0.75, z: 0.06 });
    });

    // 텐트 3동 + 캠핑 매트 2개(눕기) + 테이블 + 장작더미
    P('tent', -8.2, -5.8, 0.68, { v: 0, col: [2.8, 2.6] });
    P('tent', 8.4, -5.2, -0.78, { v: 1, col: [2.8, 2.6] });
    P('tent', -7.6, 6.2, 2.45, { v: 2, col: [2.8, 2.6] });
    addSeat(P('mat', -5.4, 7.6, 2.45, { v: 0, solid: false, deco: true }), { y: 0.1, z: 0.2, mode: 'lie' });
    addSeat(P('mat', 6.8, 5.8, -2.5, { v: 1, solid: false, deco: true }), { y: 0.1, z: 0.2, mode: 'lie' });
    P('table', 6.6, 1.8, -0.35, { col: [2.5, 1.1] });
    P('woodpile', -4.2, -4.4, 0.4, { col: [1.0, 1.0] });

    // 전구 가랜드 기둥 (모닥불 좌우-남쪽을 감싸는 따뜻한 스트링 라이트)
    const poles = [[-5.6, -5.4], [-5.8, 3.6], [5.8, 3.6], [5.6, -5.4]];
    for (const [px, pz] of poles) {
      K.cyl(decor, 0.07, 0.09, 3.1, px, 0, pz, 0x523723, 6);
    }
    const bulbMat = K.track(new THREE.MeshBasicMaterial({ color: 0xffe49e }));
    const wireMat = K.track(new THREE.LineBasicMaterial({ color: 0x3b2c25 }));
    for (let p = 0; p < poles.length - 1; p++) {
      const [ax, az] = poles[p], [bx, bz] = poles[p + 1];
      const curvePts = [];
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        const sag = Math.sin(u * Math.PI) * 0.55;
        const x = ax + (bx - ax) * u, y = 3.0 - sag, z = az + (bz - az) * u;
        curvePts.push(new THREE.Vector3(x, y, z));
        if (i > 0 && i < 10) {
          const bulb = K.mesh(K.geo('bulb', () => new THREE.SphereGeometry(0.085, 8, 6)), bulbMat, x, y - 0.08, z, false);
          decor.add(bulb);
        }
      }
      decor.add(new THREE.Line(K.trackGeo(new THREE.BufferGeometry().setFromPoints(curvePts)), wireMat));
    }

    // 외곽 소나무 & 바위 (화면 공유 영역 x:-4..4, z<-9 회피)
    const used = [
      { x: 0, z: -1.5 }, { x: -8.2, z: -5.8 }, { x: 8.4, z: -5.2 },
      { x: -7.6, z: 6.2 }, { x: 6.6, z: 1.8 }, { x: 6.8, z: 5.8 },
    ];
    const reject = (x, z) => (Math.abs(x) < 4.5 && z < -8.5) || Math.hypot(x, z + 1.5) < 5.6;
    for (const pt of placeFree(r, used, 18, { minR: 6.4, gap: 2.5, reject })) {
      P('pine', pt.x, pt.z, r() * 6.28, { s: 0.85 + r() * 0.55, col: [0.7, 0.7] });
    }
    for (const pt of placeFree(r, used, 6, { minR: 5.5, gap: 2.2, reject })) {
      P('rock', pt.x, pt.z, 0, { s: 0.8 + r() * 0.6, v: r() * 4, col: [1.0, 1.0] });
    }

    // 먼 노을 산맥 실루엣 + 별
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.15, d = 58 + (i % 3) * 10;
      const m = K.cone(decor, 16 + (i % 4) * 5, 16 + (i % 3) * 6, Math.cos(a) * d, -1.5, Math.sin(a) * d, i % 2 ? 0x3c3459 : 0x4b3d63, 6);
      m.castShadow = false;
    }

    // 불티 & 반딧불이 파티클
    const embers = createParticles(K, decor, r, {
      count: 34, span: 2.2, minY: 0.35, maxY: 4.4, size: 0.14,
      colors: [0xffa033, 0xffd25a, 0xff6229], speedY: 0.9, driftX: 0.1, sway: 0.45, opacity: 0.95, additive: true,
    });
    embers.mesh.position.set(0, 0, -1.5);
    const fireflies = createParticles(K, decor, r, {
      count: 45, span: 26, minY: 0.6, maxY: 4.5, size: 0.16,
      colors: [0xfff08a, 0xd8ff96], speedY: 0.08, driftX: 0.05, sway: 0.35, opacity: 0.85, additive: true,
    });

    const flames = fire.group.userData.flames || [];
    setThemeTick((dt, t) => {
      const flick = Math.sin(t * 9.3) * 0.12 + Math.sin(t * 15.7) * 0.07;
      fireLight.intensity = 5.2 + flick * 3.5;
      if (flames[0]) { flames[0].scale.set(0.42 + flick * 0.08, 0.95 + flick * 0.25, 0.42 - flick * 0.06); flames[0].rotation.y = t * 1.4; }
      if (flames[1]) { flames[1].scale.set(0.25 - flick * 0.05, 0.68 + flick * 0.2, 0.25 + flick * 0.05); flames[1].rotation.y = -t * 2.1; }
      const fx = isEffectsOn();
      embers.update(dt, t, fx);
      fireflies.update(dt, t, fx);
    });
  }

  // ================================================================ 2. 벚꽃 공원 (sakura)
  const sakuraBuilders = {
    sakuraTree(g, s, K) {
      const z = s.s;
      K.cyl(g, 0.16 * z, 0.24 * z, 1.55 * z, 0, 0, 0, 0x5c3e36, 7);
      const b1 = K.cyl(g, 0.07 * z, 0.12 * z, 0.95 * z, 0.35 * z, 1.2 * z, 0.1 * z, 0x5c3e36, 6);
      b1.rotation.z = -0.6;
      const b2 = K.cyl(g, 0.07 * z, 0.11 * z, 0.9 * z, -0.35 * z, 1.3 * z, -0.1 * z, 0x5c3e36, 6);
      b2.rotation.z = 0.55;
      const pinks = [0xffb7d0, 0xffcce0, 0xffdce9, 0xffeef5];
      K.ico(g, 1.15 * z, 0, 2.45 * z, 0, pinks[0], 1.15, 0.82, 1.15);
      K.ico(g, 0.85 * z, 0.8 * z, 2.05 * z, 0.25 * z, pinks[1], 1.05, 0.8, 1.05);
      K.ico(g, 0.8 * z, -0.78 * z, 2.15 * z, -0.25 * z, pinks[2], 1.05, 0.8, 1.05);
      K.ico(g, 0.65 * z, 0.15 * z, 2.95 * z, -0.2 * z, pinks[3], 1.0, 0.72, 1.0);
    },
    bench(g, s, K) {
      K.box(g, 2.0, 0.09, 0.56, 0, 0.42, 0, 0xd8a884);
      K.box(g, 2.0, 0.42, 0.08, 0, 0.52, -0.26, 0xd8a884);
      K.box(g, 0.09, 0.42, 0.5, -0.85, 0, 0, 0x4b4447);
      K.box(g, 0.09, 0.42, 0.5, 0.85, 0, 0, 0x4b4447);
    },
    picnic(g, s, K) {
      const c = s.v % 2 ? 0xffb3c8 : 0xa5d8f3;
      K.box(g, 2.4, 0.03, 2.0, 0, 0, 0, 0xfff8f4);
      K.box(g, 2.1, 0.035, 0.35, 0, 0, -0.5, c);
      K.box(g, 2.1, 0.035, 0.35, 0, 0, 0.5, c);
      // 피크닉 바구니 + 찻잔
      K.box(g, 0.55, 0.34, 0.4, 0.75, 0.03, -0.55, 0xb88450);
      K.box(g, 0.58, 0.05, 0.43, 0.75, 0.37, -0.55, 0xd6a572);
      K.cyl(g, 0.07, 0.06, 0.1, 0.1, 0.03, -0.4, 0xffffff, 8);
      K.cyl(g, 0.07, 0.06, 0.1, -0.15, 0.03, -0.3, 0xffd1e1, 8);
    },
    lantern(g, s, K) {
      // 석등
      K.box(g, 0.52, 0.18, 0.52, 0, 0, 0, 0xb4b8be);
      K.cyl(g, 0.13, 0.16, 0.82, 0, 0.18, 0, 0xc2c6cc, 6);
      K.box(g, 0.42, 0.12, 0.42, 0, 1.0, 0, 0xb4b8be);
      K.box(g, 0.3, 0.34, 0.3, 0, 1.12, 0, 0xfff3c4, { emissive: 0xffd782, emissiveIntensity: 0.95 });
      addGlow(K, g, 0, 1.3, 0, 1.15, 0xffe49e, 0.36);
      K.cone(g, 0.44, 0.28, 0, 1.46, 0, 0xa8adb5, 6);
    },
    pond(g, s, K) {
      K.cyl(g, 2.9, 2.95, 0.05, 0, 0, 0, 0xd9cbb8, 36);
      const water = K.mesh(K.geo('spond', () => new THREE.CylinderGeometry(2.55, 2.6, 0.06, 36)), makePondMaterial(K, 0x74cae8), 0, 0.035, 0, false);
      g.add(water);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        K.ico(g, 0.22 + (i % 3) * 0.06, Math.cos(a) * 2.7, 0.1, Math.sin(a) * 2.7, 0x9fa5ad, 1.1, 0.65, 1);
      }
      // 연잎 + 떠 있는 꽃잎
      K.sph(g, 0.32, 0.9, 0.08, -0.7, 0x62be6c, 1, 0.08, 1);
      K.sph(g, 0.26, -0.85, 0.08, 0.8, 0x52ae5e, 1, 0.08, 1);
      // 붉은 아치형 작은 장식 다리 (연못 한쪽)
      const bridge = new THREE.Group();
      for (let i = -3; i <= 3; i++) {
        const archY = 0.45 - Math.abs(i) * 0.095;
        K.box(bridge, 0.45, 0.08, 1.25, i * 0.42, archY, 0, 0xb85042);
      }
      for (const sz of [-0.58, 0.58]) {
        for (const px of [-1.2, 0, 1.2]) K.box(bridge, 0.08, 0.58, 0.08, px, 0.28 + (px === 0 ? 0.18 : 0), sz, 0xd44d42);
        K.box(bridge, 2.55, 0.07, 0.07, 0, 0.95, sz, 0xd44d42);
      }
      bridge.position.set(0, 0.05, 0);
      bridge.rotation.y = 0.55;
      g.add(bridge);
      // 잉어 2마리 (애니메이션용)
      const koi1 = K.sph(g, 0.14, 1.1, 0.07, 0.4, 0xff6b42, 1.8, 0.45, 0.6);
      const koi2 = K.sph(g, 0.12, -1.0, 0.07, -0.6, 0xfff2e8, 1.8, 0.45, 0.6);
      g.userData.kois = [koi1, koi2];
    },
    flowerbed(g, s, K) {
      const r = rng(s.v + 7), cols = [0xffa6c4, 0xffffff, 0xffe07a, 0xd7b8ff];
      for (let i = 0; i < 8; i++) {
        const x = (r() - 0.5) * 1.2, z = (r() - 0.5) * 1.2;
        K.cyl(g, 0.015, 0.015, 0.2, x, 0, z, 0x5db865, 4);
        K.sph(g, 0.065, x, 0.22, z, cols[Math.floor(r() * cols.length)]);
      }
    },
  };

  function buildSakura() {
    const K = getK();
    farGround(EXTRA_ENV.sakura.ground);
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, sakuraBuilders);
    const r = rng(202);

    const pond = P('pond', 8.0, -6.5, 0, { col: [5.4, 5.4], noStand: true });
    // 벤치 4개 + 피크닉 돗자리 2개
    for (const [x, z, rot] of [[-4.4, -3.5, Math.PI / 2], [3.6, -2.5, -Math.PI / 2], [-5.2, 4.5, 0.3], [4.8, 5.4, -0.35]]) {
      addSeat(P('bench', x, z, rot, { col: [2.1, 0.65] }), { y: 0.52, z: 0.06 });
    }
    addSeat(P('picnic', -7.2, 7.2, 0.25, { v: 0, solid: false, deco: true }), { y: 0.08, z: 0.25, mode: 'lie' });
    addSeat(P('picnic', 7.4, 6.8, -0.3, { v: 1, solid: false, deco: true }), { y: 0.08, z: 0.25, mode: 'lie' });

    // 석등 4개
    for (const [x, z] of [[-2.4, -6.4], [2.8, -6.4], [-2.5, 6.2], [2.8, 6.2]]) P('lantern', x, z, 0, { col: [0.55, 0.55] });

    // 벚나무 배치 (중앙 및 북쪽 스크린 영역 비움)
    const used = [
      { x: 8.0, z: -6.5 }, { x: -4.4, z: -3.5 }, { x: 3.6, z: -2.5 },
      { x: -7.2, z: 7.2 }, { x: 7.4, z: 6.8 },
    ];
    const reject = (x, z) => (Math.abs(x) < 4.5 && z < -8.2) || Math.abs(x - 2.0 * Math.sin(z * 0.24)) < 2.0 || Math.hypot(x - 8, z + 6.5) < 4.4;
    for (const pt of placeFree(r, used, 15, { minR: 5.5, gap: 2.9, reject })) {
      P('sakuraTree', pt.x, pt.z, r() * 6.28, { s: 0.85 + r() * 0.45, col: [0.75, 0.75] });
    }
    for (const pt of placeFree(r, used, 10, { minR: 3.2, gap: 1.5 })) {
      P('flowerbed', pt.x, pt.z, 0, { v: Math.floor(r() * 99), solid: false, deco: true });
    }

    // 먼 벚꽃 언덕
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.1, d = 56 + (i % 3) * 9;
      const h = K.mesh(K.geo('shill', () => new THREE.SphereGeometry(1, 18, 9)), K.mat(i % 2 ? 0xa3d48c : 0xf4c4d5, { flatShading: false }), Math.cos(a) * d, -2.5, Math.sin(a) * d, false);
      h.scale.set(17 + (i % 3) * 4, 9 + (i % 3) * 2.5, 17 + (i % 3) * 4);
      decor.add(h);
    }

    const petals = createParticles(K, decor, r, {
      count: 95, span: 30, minY: 0.15, maxY: 11, size: 0.22,
      colors: [0xffb7d0, 0xffd7e6, 0xffffff], shape: 'petal', speedY: -0.75, driftX: 0.55, sway: 0.65, opacity: 0.9,
    });
    const kois = pond.group.userData.kois || [];
    setThemeTick((dt, t) => {
      petals.update(dt, t, isEffectsOn());
      if (kois[0]) {
        const a = t * 0.45;
        kois[0].position.set(Math.cos(a) * 1.45, 0.07, Math.sin(a) * 1.45);
        kois[0].rotation.y = -a + Math.PI / 2;
      }
      if (kois[1]) {
        const a = -t * 0.35 + 2.1;
        kois[1].position.set(Math.cos(a) * 1.1, 0.07, Math.sin(a) * 1.1);
        kois[1].rotation.y = -a - Math.PI / 2;
      }
    });
  }

  // ================================================================ 3. 루프탑 카페 (rooftop)
  const rooftopBuilders = {
    sofa(g, s, K) {
      const c = s.v % 2 ? 0xe9dfd4 : 0x5c6f89;
      K.box(g, 2.3, 0.22, 0.9, 0, 0.12, 0, 0x3b3536); // 프레임
      K.box(g, 2.2, 0.2, 0.82, 0, 0.34, 0.03, c); // 좌방석
      K.box(g, 2.2, 0.46, 0.18, 0, 0.54, -0.34, c); // 등받이
      K.box(g, 0.16, 0.44, 0.86, -1.07, 0.34, 0, c); // 팔걸이
      K.box(g, 0.16, 0.44, 0.86, 1.07, 0.34, 0, c);
      K.box(g, 0.38, 0.32, 0.14, -0.7, 0.56, -0.18, 0xe89c7e); // 쿠션
      K.box(g, 0.38, 0.32, 0.14, 0.7, 0.56, -0.18, 0xf2d184);
    },
    lowtable(g, s, K) {
      K.box(g, 1.5, 0.08, 0.85, 0, 0.4, 0, 0x9b6e4c);
      for (const [x, z] of [[-0.65, -0.34], [0.65, -0.34], [-0.65, 0.34], [0.65, 0.34]]) K.box(g, 0.06, 0.4, 0.06, x, 0, z, 0x2f3138);
      // 캔들 랜턴 + 컵
      K.cyl(g, 0.08, 0.09, 0.2, 0, 0.48, 0, 0xfff0be, 8, { emissive: 0xffc864, emissiveIntensity: 1.15 });
      K.cyl(g, 0.055, 0.05, 0.11, -0.4, 0.48, 0.14, 0xffffff, 8);
      K.cyl(g, 0.055, 0.05, 0.11, 0.42, 0.48, -0.12, 0xf2d6c4, 8);
    },
    bar(g, s, K) {
      // 카페 바 카운터
      K.box(g, 1.2, 1.05, 4.8, 0, 0, 0, 0x3b363a);
      K.box(g, 1.38, 0.09, 5.0, 0, 1.05, 0, 0xd8c3a5); // 우드 상판
      // 에스프레소 머신 + 메뉴판 + 컵
      K.box(g, 0.45, 0.48, 0.75, 0.1, 1.14, -1.1, 0xd4dae2, { metalness: 0.35, roughness: 0.35 });
      K.box(g, 0.3, 0.12, 0.5, -0.1, 1.5, -1.1, 0x262932);
      K.box(g, 0.08, 0.7, 1.1, 0.45, 1.14, 0.6, 0x23282e); // 미니 메뉴 보드
      // 캐노피 기둥 + 따뜻한 펜던트 조명 3개
      for (const z of [-2.2, 2.2]) K.cyl(g, 0.06, 0.06, 2.85, 0.4, 0, z, 0x2c303a, 8);
      K.box(g, 1.6, 0.12, 5.0, 0.1, 2.85, 0, 0x2c303a);
      for (const z of [-1.4, 0, 1.4]) {
        K.cyl(g, 0.015, 0.015, 0.45, -0.25, 2.4, z, 0x2c303a, 4);
        K.sph(g, 0.13, -0.25, 2.34, z, 0xffe9a8, 1, 1, 1, { emissive: 0xffc663, emissiveIntensity: 1.2 });
      }
    },
    stool(g, s, K) {
      K.cyl(g, 0.22, 0.22, 0.07, 0, 0.7, 0, 0xc79263, 12);
      K.cyl(g, 0.035, 0.045, 0.7, 0, 0, 0, 0x2c303a, 8);
      K.cyl(g, 0.22, 0.24, 0.04, 0, 0, 0, 0x2c303a, 10);
    },
    planter(g, s, K) {
      K.box(g, 1.7, 0.62, 0.72, 0, 0, 0, 0x4b4e57);
      K.ico(g, 0.46, -0.45, 0.92, 0, 0x4c8a56, 1.0, 1.1, 0.9);
      K.ico(g, 0.5, 0.1, 1.05, 0.05, 0x5ca064, 1.0, 1.2, 0.9);
      K.ico(g, 0.42, 0.55, 0.88, -0.05, 0x3e7849, 1.0, 1.0, 0.9);
    },
    lamp(g, s, K) {
      K.cyl(g, 0.05, 0.07, 2.25, 0, 0, 0, 0x2f333d, 8);
      K.sph(g, 0.18, 0, 2.35, 0, 0xfff0c2, 1, 1, 1, { emissive: 0xffc864, emissiveIntensity: 1.15 });
    },
  };

  function buildRooftop() {
    const K = getK();
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, rooftopBuilders);

    // 따뜻한 카페 분위기 점조명
    const warm = new THREE.PointLight(0xffb473, 4.2, 22, 1.4);
    warm.position.set(2, 4.2, 1);
    decor.add(warm);

    // 라운지 소파 4개 (중앙 남쪽/서쪽 — 북쪽 스크린을 향하거나 마주 보게)
    addSeat(P('sofa', 0, 4.8, Math.PI, { v: 0, col: [2.4, 0.95] }), { y: 0.54, z: 0.08 });
    addSeat(P('sofa', -4.8, 1.2, Math.PI / 2, { v: 1, col: [2.4, 0.95] }), { y: 0.54, z: 0.08 });
    addSeat(P('sofa', -4.8, -3.4, Math.PI / 2, { v: 0, col: [2.4, 0.95] }), { y: 0.54, z: 0.08 });
    addSeat(P('sofa', 0, -5.2, 0, { v: 1, col: [2.4, 0.95] }), { y: 0.54, z: 0.08 });
    P('lowtable', 0, 2.3, 0, { col: [1.5, 0.85] });
    P('lowtable', -2.6, -1.1, Math.PI / 2, { col: [1.5, 0.85] });

    // 동쪽 카페 바 + 바 스툴 3개
    P('bar', 9.6, 0.5, 0, { col: [1.4, 5.0] });
    for (const sz of [-1.2, 0.5, 2.2]) {
      addSeat(P('stool', 8.2, sz, Math.PI / 2, { col: [0.5, 0.5] }), { y: 0.77, z: 0.0 });
    }

    // 화분 & 스탠드 조명
    for (const [x, z, rot] of [[-11.2, -7.5, Math.PI / 2], [-11.2, 7.5, Math.PI / 2], [11.2, -7.5, Math.PI / 2], [11.2, 7.5, Math.PI / 2], [-7.2, 11.4, 0], [7.2, 11.4, 0]]) {
      P('planter', x, z, rot, { col: [1.7, 0.72] });
    }
    for (const [x, z] of [[-9.2, -9.2], [9.2, -9.2], [-9.2, 9.2], [9.2, 9.2]]) P('lamp', x, z, 0, { col: [0.4, 0.4] });

    // 유리 난간 (옥상 4면, 북쪽 중앙은 낮고 투명해 스크린 시야 확보)
    const glassMat = K.track(new THREE.MeshStandardMaterial({ color: 0xb7d9f5, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.34 }));
    const railMat = K.mat(0x2a2f3a, { roughness: 0.5, metalness: 0.4 });
    const edge = HALF - 0.25;
    for (const [w, d, x, z] of [[MAP_N - 0.5, 0.08, 0, -edge], [MAP_N - 0.5, 0.08, 0, edge], [0.08, MAP_N - 0.5, -edge, 0], [0.08, MAP_N - 0.5, edge, 0]]) {
      decor.add(K.mesh(K.trackGeo(new THREE.BoxGeometry(w, 1.05, d)), glassMat, x, 0.55, z, false));
      decor.add(K.mesh(K.trackGeo(new THREE.BoxGeometry(w + 0.05, 0.07, d + 0.05)), railMat, x, 1.09, z, false));
    }

    // 머리 위 에디슨 스트링 라이트 (높이 3.6m — 이동 방해 없음)
    const bulbMat = K.track(new THREE.MeshBasicMaterial({ color: 0xffe4a0 }));
    const wireMat = K.track(new THREE.LineBasicMaterial({ color: 0x2c303a }));
    for (const z of [-6.5, 0.5, 7.5]) {
      K.cyl(decor, 0.05, 0.06, 3.8, -10.5, 0, z, 0x2c303a, 6);
      K.cyl(decor, 0.05, 0.06, 3.8, 10.5, 0, z, 0x2c303a, 6);
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const u = i / 14;
        const x = -10.5 + 21 * u, y = 3.7 - Math.sin(u * Math.PI) * 0.48;
        pts.push(new THREE.Vector3(x, y, z));
        if (i > 0 && i < 14 && i % 2 === 0) {
          decor.add(K.mesh(K.geo('rbulb', () => new THREE.SphereGeometry(0.08, 8, 6)), bulbMat, x, y - 0.08, z, false));
        }
      }
      decor.add(new THREE.Line(K.trackGeo(new THREE.BufferGeometry().setFromPoints(pts)), wireMat));
    }

    // 옥상 아래 건물 몸통 + 360도 도시 야경 스카이라인
    K.box(decor, MAP_N + 0.8, 22, MAP_N + 0.8, 0, -22.9, 0, 0x2c3242);
    const far = rng(303);
    const beacons = [];
    const beaconMat = K.track(new THREE.MeshBasicMaterial({ color: 0xff4d5a }));
    const towerWalls = ['#2d3752', '#35415e', '#263048', '#3c4663', '#323850'];
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2 + far() * 0.14;
      const d = 24 + far() * 28;
      const w = 4.5 + far() * 5.5, h = 16 + far() * 26, dd = 4.5 + far() * 5;
      const wall = towerWalls[i % towerWalls.length];
      const f = windowMaterial(K, Math.max(2, Math.round(w / 1.3)), Math.max(4, Math.round(h / 1.9)), wall, 900 + i);
      const sd = windowMaterial(K, Math.max(2, Math.round(dd / 1.3)), Math.max(4, Math.round(h / 1.9)), wall, 1200 + i);
      const roof = K.mat(0x232a3d);
      const x = Math.cos(a) * d, z = Math.sin(a) * d, yBase = -22;
      const b = K.mesh(K.trackGeo(new THREE.BoxGeometry(w, h, dd)), [sd, sd, roof, roof, f, f], x, yBase + h / 2, z, false);
      b.rotation.y = -a + Math.PI / 2;
      decor.add(b);
      if (yBase + h > 8 && i % 3 === 0) {
        const bc = K.mesh(K.geo('beacon', () => new THREE.SphereGeometry(0.18, 6, 6)), beaconMat, x, yBase + h + 0.4, z, false);
        decor.add(bc);
        beacons.push(bc);
      }
    }

    setThemeTick((dt, t) => {
      const on = Math.sin(t * 2.4) > 0;
      for (const bc of beacons) bc.visible = on;
    });
  }

  // ================================================================ 4. 겨울 마을 (snow)
  const snowBuilders = {
    cabin(g, s, K) {
      // 아늑한 통나무 오두막
      K.box(g, 3.8, 2.4, 3.4, 0, 0, 0, 0x8b5d3b);
      // 지붕 (삼각) + 두꺼운 흰 눈층
      const sh = new THREE.Shape();
      sh.moveTo(-2.25, 0); sh.lineTo(0, 1.55); sh.lineTo(2.25, 0); sh.closePath();
      const rGeo = K.trackGeo(new THREE.ExtrudeGeometry(sh, { depth: 3.9, bevelEnabled: false }));
      rGeo.translate(0, 2.35, -1.95);
      g.add(K.mesh(rGeo, K.mat(0x523929), 0, 0, 0));
      const sGeo = K.trackGeo(new THREE.ExtrudeGeometry(sh, { depth: 3.96, bevelEnabled: false }));
      sGeo.scale(1.03, 0.98, 1);
      sGeo.translate(0, 2.52, -1.98);
      g.add(K.mesh(sGeo, K.mat(0xf5f9ff, { roughness: 0.85 }), 0, 0, 0));
      // 문 + 따뜻한 노란 창문 2개
      K.box(g, 0.9, 1.55, 0.1, 0, 0, 1.72, 0x5c3a21);
      for (const wx of [-1.15, 1.15]) {
        K.box(g, 0.72, 0.72, 0.1, wx, 0.95, 1.72, 0xffe79e, { emissive: 0xffc654, emissiveIntensity: 1.05 });
      }
      // 굴뚝
      K.box(g, 0.52, 1.35, 0.52, 1.05, 2.9, -0.5, 0x7c5a52);
    },
    snowpine(g, s, K) {
      const z = s.s;
      K.cyl(g, 0.14 * z, 0.2 * z, 0.9 * z, 0, 0, 0, 0x62422b, 7);
      K.cone(g, 1.32 * z, 1.3 * z, 0, 0.72 * z, 0, 0x2c6648);
      K.cone(g, 1.18 * z, 0.45 * z, 0, 1.48 * z, 0, 0xf2f8ff);
      K.cone(g, 0.98 * z, 1.18 * z, 0, 1.55 * z, 0, 0x357855);
      K.cone(g, 0.82 * z, 0.42 * z, 0, 2.25 * z, 0, 0xf2f8ff);
      K.cone(g, 0.64 * z, 0.95 * z, 0, 2.35 * z, 0, 0x418c65);
      K.cone(g, 0.48 * z, 0.35 * z, 0, 2.95 * z, 0, 0xffffff);
    },
    snowman(g, s, K) {
      K.sph(g, 0.52, 0, 0.46, 0, 0xffffff);
      K.sph(g, 0.36, 0, 1.14, 0, 0xffffff);
      // 목도리 + 당근 코 + 눈 + 모자
      K.cyl(g, 0.31, 0.33, 0.12, 0, 0.84, 0, s.v % 2 ? 0xd94848 : 0x3c7dd9, 10);
      const nose = K.cone(g, 0.06, 0.28, 0, 0, 0, 0xf27d2e, 6);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, 1.14, 0.44);
      K.sph(g, 0.04, -0.11, 1.22, 0.32, 0x22252e);
      K.sph(g, 0.04, 0.11, 1.22, 0.32, 0x22252e);
      K.cyl(g, 0.34, 0.34, 0.06, 0, 1.44, 0, 0x2b2f3a, 10);
      K.cyl(g, 0.22, 0.24, 0.36, 0, 1.5, 0, 0x2b2f3a, 10);
    },
    bench(g, s, K) {
      K.box(g, 1.9, 0.09, 0.54, 0, 0.42, 0, 0x916443);
      K.box(g, 1.9, 0.42, 0.08, 0, 0.52, -0.24, 0x916443);
      K.box(g, 1.92, 0.05, 0.12, 0, 0.94, -0.24, 0xf5faff); // 등받이 위 눈
      K.box(g, 0.08, 0.42, 0.48, -0.82, 0, 0, 0x3b4252);
      K.box(g, 0.08, 0.42, 0.48, 0.82, 0, 0, 0x3b4252);
    },
    lamp(g, s, K) {
      K.cyl(g, 0.07, 0.1, 2.55, 0, 0, 0, 0x353d4b, 8);
      K.sph(g, 0.22, 0, 2.7, 0, 0xfff1c0, 1, 1, 1, { emissive: 0xffd066, emissiveIntensity: 1.1 });
      K.cone(g, 0.3, 0.16, 0, 2.86, 0, 0xf4f9ff, 8);
    },
  };

  function buildSnow() {
    const K = getK();
    farGround(EXTRA_ENV.snow.ground);
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, snowBuilders);
    const r = rng(404);

    // 오두막 2채 (서쪽, 남동쪽 — 북쪽 스크린 영역 비움)
    P('cabin', -9.4, -4.5, Math.PI / 2 - 0.18, { col: [4.2, 3.8] });
    P('cabin', 9.2, 5.4, -Math.PI / 2 - 0.28, { col: [4.2, 3.8] });

    // 눈사람 2명
    P('snowman', -3.6, -4.8, 0.45, { v: 0, col: [1.0, 1.0] });
    P('snowman', 4.4, 6.2, -0.5, { v: 1, col: [1.0, 1.0] });

    // 벤치 4개 (광장 & 얼음 연못 근처)
    for (const [x, z, rot] of [[-4.2, 1.8, Math.PI / 2], [4.2, 1.8, -Math.PI / 2], [4.8, -2.5, -0.55], [0, 6.6, Math.PI]]) {
      addSeat(P('bench', x, z, rot, { col: [2.0, 0.65] }), { y: 0.52, z: 0.06 });
    }

    // 가로등 4개
    for (const [x, z] of [[-2.6, -6.2], [2.6, -6.2], [-2.6, 5.2], [2.6, 5.2]]) P('lamp', x, z, 0, { col: [0.45, 0.45] });

    // 눈 쌓인 소나무
    const used = [
      { x: -9.4, z: -4.5 }, { x: 9.2, z: 5.4 }, { x: 7.5, z: -6.5 },
      { x: -3.6, z: -4.8 }, { x: 4.4, z: 6.2 },
    ];
    const reject = (x, z) => (Math.abs(x) < 4.5 && z < -8.2) || Math.hypot(x - 7.5, z + 6.5) < 4.3 || Math.abs(x) < 2.2;
    for (const pt of placeFree(r, used, 18, { minR: 5.8, gap: 2.6, reject })) {
      P('snowpine', pt.x, pt.z, r() * 6.28, { s: 0.8 + r() * 0.55, col: [0.75, 0.75] });
    }

    // 먼 설산
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + 0.12, d = 60 + (i % 3) * 10;
      const m = K.cone(decor, 18 + (i % 4) * 4, 18 + (i % 3) * 6, Math.cos(a) * d, -1.5, Math.sin(a) * d, i % 2 ? 0xd9e8f5 : 0xc5daed, 6);
      m.castShadow = false;
    }

    // 눈송이 + 오두막 굴뚝 연기
    const snow = createParticles(K, decor, r, {
      count: 130, span: 30, minY: 0.1, maxY: 13, size: 0.2,
      colors: [0xffffff, 0xe8f3ff], speedY: -1.1, driftX: 0.25, sway: 0.45, opacity: 0.9,
    });
    const smoke = createParticles(K, decor, r, {
      count: 18, span: 0.7, minY: 4.3, maxY: 8.2, size: 0.55,
      colors: [0xe6eef5, 0xffffff], speedY: 0.85, driftX: 0.3, sway: 0.25, opacity: 0.45,
    });
    smoke.mesh.position.set(-8.9, 0, -5.5);

    setThemeTick((dt, t) => {
      const fx = isEffectsOn();
      snow.update(dt, t, fx);
      smoke.update(dt, t, fx);
    });
  }

  // ================================================================ 5. 우주 기지 (space)
  const spaceBuilders = {
    dome(g, s, K) {
      K.cyl(g, 2.35, 2.55, 0.5, 0, 0, 0, 0xd8e0ec, 16);
      K.cyl(g, 2.4, 2.4, 0.08, 0, 0.48, 0, 0x52d6f5, 16, { emissive: 0x2ec8f0, emissiveIntensity: 0.9 });
      const glass = K.mesh(
        K.geo('sdome', () => new THREE.SphereGeometry(2.25, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2)),
        K.mat(0x9be5ff, { roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.42, flatShading: false }),
        0, 0.5, 0, false,
      );
      g.add(glass);
      // 돔 내부 미니 콘솔 + 화분
      K.box(g, 1.0, 0.75, 0.5, 0, 0.5, -0.5, 0x3b4868);
      K.box(g, 0.8, 0.35, 0.08, 0, 1.1, -0.45, 0x62f2ff, { emissive: 0x45dfff, emissiveIntensity: 1.0 });
    },
    solar(g, s, K) {
      K.cyl(g, 0.09, 0.13, 1.3, 0, 0, 0, 0xcbd4e2, 10, { tex: 'metal' });
      const panel = K.box(g, 2.6, 0.08, 1.2, 0, 1.35, 0, 0xffffff, { roughness: 0.22, metalness: 0.42, tex: 'solar', flatShading: false });
      panel.rotation.x = 0.45;
      const frame = K.box(g, 2.7, 0.05, 1.3, 0, 1.32, 0, 0xd8e0ec, { tex: 'metal' });
      frame.rotation.x = 0.45;
    },
    radar(g, s, K) {
      K.cyl(g, 0.35, 0.55, 1.4, 0, 0, 0, 0xd6dee9, 8);
      const head = new THREE.Group();
      head.position.set(0, 1.65, 0);
      const dish = K.cone(head, 1.15, 0.45, 0, 0, 0, 0xeef3fa, 12);
      dish.rotation.x = -Math.PI / 2 + 0.45;
      dish.position.set(0, 0, 0);
      const feed = K.cyl(head, 0.04, 0.04, 0.75, 0, 0, 0, 0x52d6f5, 6);
      feed.rotation.x = Math.PI / 2 - 0.45;
      feed.position.set(0, 0.16, 0.34);
      g.add(head);
      g.userData.dish = head;
    },
    crystal(g, s, K) {
      K.cyl(g, 0.7, 0.9, 0.36, 0, 0, 0, 0x3b4868, 8);
      K.cyl(g, 0.72, 0.72, 0.06, 0, 0.36, 0, 0x52d6f5, 8, { emissive: 0x38d0f7, emissiveIntensity: 1.0 });
      const orb = K.ico(g, 0.45, 0, 1.45, 0, 0x7ef2ff, 0.85, 1.35, 0.85, { emissive: 0x3ad5ff, emissiveIntensity: 1.15, roughness: 0.2 });
      orb.castShadow = false;
      g.userData.orb = orb;
    },
    podbench(g, s, K) {
      K.box(g, 2.0, 0.14, 0.65, 0, 0.4, 0, 0xeef3fa);
      K.box(g, 2.04, 0.04, 0.69, 0, 0.36, 0, 0x52d6f5, { emissive: 0x2fc7f0, emissiveIntensity: 0.75 });
      K.box(g, 0.24, 0.36, 0.5, -0.75, 0, 0, 0x455373);
      K.box(g, 0.24, 0.36, 0.5, 0.75, 0, 0, 0x455373);
    },
    recliner(g, s, K) {
      K.box(g, 0.82, 0.16, 1.25, 0, 0.24, 0.25, 0xeef3fa);
      K.box(g, 0.82, 0.14, 0.8, 0, 0.52, -0.45, 0xeef3fa).rotation.x = 0.62;
      K.box(g, 0.76, 0.05, 1.18, 0, 0.4, 0.25, 0x52d6f5, { emissive: 0x2fc7f0, emissiveIntensity: 0.5 });
    },
    craterRock(g, s, K) {
      const z = s.s;
      K.ico(g, 0.6 * z, 0, 0.35 * z, 0, 0x7d879e, 1.15, 0.75, 1.0, { tex: 'stone' }).rotation.y = s.v;
    },
  };

  function buildSpace() {
    const K = getK();
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, spaceBuilders);
    const r = rng(505);

    // 4개 구석 거주 돔 / 태양광 / 레이더
    P('dome', -9.4, -7.8, 0.5, { col: [4.8, 4.8] });
    P('dome', 9.4, 7.8, -2.5, { col: [4.8, 4.8] });
    P('solar', 9.5, -7.6, -0.45, { col: [2.7, 1.4] });
    P('solar', -9.5, 7.8, 0.5, { col: [2.7, 1.4] });
    const radar = P('radar', 10.2, 0, -Math.PI / 2, { col: [1.3, 1.3] });
    const crystal = P('crystal', -9.5, 0, 0, { col: [1.7, 1.7] });

    // 관측 벤치 4개 + 무중력 리클라이너 2개
    for (const [x, z, rot] of [[-4.8, -3.5, Math.PI / 2], [4.8, -3.5, -Math.PI / 2], [-4.8, 3.8, Math.PI / 2], [4.8, 3.8, -Math.PI / 2]]) {
      addSeat(P('podbench', x, z, rot, { col: [2.1, 0.7] }), { y: 0.55, z: 0.06 });
    }
    addSeat(P('recliner', -2.0, 7.8, Math.PI, { col: [0.9, 1.4] }), { y: 0.45, z: 0.45, mode: 'lie' });
    addSeat(P('recliner', 2.0, 7.8, Math.PI, { col: [0.9, 1.4] }), { y: 0.45, z: 0.45, mode: 'lie' });

    // 외곽 운석 바위
    for (const [x, z, s] of [[-12.4, -2.5, 1.0], [12.4, -3.2, 0.9], [-12.2, 3.5, 1.1], [12.2, 3.2, 0.85]]) {
      P('craterRock', x, z, 0, { s, v: r() * 4, col: [1.1 * s, 1.1 * s] });
    }

    // 우주 배경: 고해상도 줄무늬 가스 행성 + 푸른 대륙 지구 + 별무리
    const planet = new THREE.Group();
    const pBody = K.mesh(
      K.geo('sph_planet', () => new THREE.SphereGeometry(11.5, 40, 28)),
      K.track(new THREE.MeshStandardMaterial({ map: makePlanetTexture(K, 'gas'), roughness: 0.72, fog: false, emissive: 0x3b1f12, emissiveIntensity: 0.28 })),
      0, 0, 0, false,
    );
    planet.add(pBody);
    const ring = K.mesh(
      K.trackGeo(new THREE.RingGeometry(15, 21.8, 64).rotateX(-Math.PI / 2)),
      K.track(new THREE.MeshBasicMaterial({ color: 0xf4d8b5, side: THREE.DoubleSide, transparent: true, opacity: 0.65, fog: false })),
      0, 0, 0, false,
    );
    ring.rotation.x = 0.35; ring.rotation.z = 0.25;
    planet.add(ring);
    planet.position.set(-40, 15, -56);
    decor.add(planet);

    const earth = K.mesh(
      K.geo('sph_earth', () => new THREE.SphereGeometry(7.2, 40, 28)),
      K.track(new THREE.MeshStandardMaterial({ map: makePlanetTexture(K, 'earth'), roughness: 0.6, fog: false, emissive: 0x0e284e, emissiveIntensity: 0.32 })),
      46, 14, -48, false,
    );
    decor.add(earth);
    const cloud = K.sph(earth, 7.45, 0, 0, 0, 0xffffff, 1, 1, 1, { transparent: true, opacity: 0.22, flatShading: false, fog: false });
    cloud.castShadow = false;

    // 360도 반짝이는 별 필드
    const starCount = 360;
    const sPos = new Float32Array(starCount * 3);
    const sCol = new Float32Array(starCount * 3);
    const sc = new THREE.Color();
    const sPal = [0xffffff, 0xcbeeff, 0xffe9c4, 0x9fd2ff];
    for (let i = 0; i < starCount; i++) {
      const theta = r() * Math.PI * 2;
      const phi = Math.acos(2 * r() - 1);
      const rad = 75 + r() * 45;
      sPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
      sPos[i * 3 + 1] = rad * Math.cos(phi) + 8;
      sPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
      sc.set(sPal[i % sPal.length]);
      sCol[i * 3] = sc.r; sCol[i * 3 + 1] = sc.g; sCol[i * 3 + 2] = sc.b;
    }
    const sGeo = K.trackGeo(new THREE.BufferGeometry());
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    sGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
    const stars = new THREE.Points(sGeo, K.track(new THREE.PointsMaterial({ size: 1.25, map: makeParticleTex(K, 'circle'), vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, fog: false })));
    decor.add(stars);

    const dish = radar.group.userData.dish;
    const orb = crystal.group.userData.orb;
    setThemeTick((dt, t) => {
      if (dish) dish.rotation.y = Math.sin(t * 0.45) * 1.1;
      if (orb) { orb.position.y = 1.45 + Math.sin(t * 2.1) * 0.16; orb.rotation.y = t * 0.9; }
      planet.rotation.y = t * 0.04;
      earth.rotation.y = t * 0.07;
      stars.rotation.y = t * 0.008;
    });
  }

  // ================================================================ 6. 사막 오아시스 (desert)
  const desertBuilders = {
    palm(g, s, K) {
      const z = s.s, n = 6, lean = 1.0 * z, H = 4.0 * z;
      const pt = (t) => new THREE.Vector3(lean * t * t, H * t, 0);
      for (let i = 0; i < n; i++) {
        const a = pt(i / n), b = pt((i + 1) / n), mid = a.clone().add(b).multiplyScalar(0.5);
        const len = a.distanceTo(b) + 0.05;
        const seg = K.cyl(g, 0.12 * z * (1 - (i + 1) / n * 0.4), 0.17 * z * (1 - i / n * 0.4), len, mid.x, mid.y - len / 2, 0, i % 2 ? 0x9c6e44 : 0xb07e52, 7);
        seg.position.set(mid.x, mid.y, 0);
        seg.rotation.z = -Math.atan2(b.x - a.x, b.y - a.y);
      }
      const top = pt(1);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const leaf = K.sph(g, 1, top.x + Math.cos(ang) * 0.68 * z, top.y - 0.05, Math.sin(ang) * 0.68 * z, i % 2 ? 0x3ca358 : 0x2e8f48, 1.05 * z, 0.07 * z, 0.28 * z);
        leaf.rotation.y = -ang; leaf.rotation.z = -0.48;
      }
    },
    oasis(g, s, K) {
      K.cyl(g, 3.3, 3.35, 0.05, 0, 0, 0, 0xd4b67c, 36);
      const water = K.mesh(
        K.geo('owater', () => new THREE.CylinderGeometry(2.95, 3.0, 0.06, 36)),
        makePondMaterial(K, 0x2dc4d8),
        0, 0.035, 0, false,
      );
      g.add(water);
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        K.ico(g, 0.26 + (i % 3) * 0.07, Math.cos(a) * 3.1, 0.12, Math.sin(a) * 3.1, 0xc49c66, 1.15, 0.65, 1);
      }
      g.userData.water = water;
    },
    cabana(g, s, K) {
      const cloth = s.v % 2 ? 0xd96b43 : 0x2c8c99;
      for (const [x, z] of [[-1.5, -1.2], [1.5, -1.2], [-1.5, 1.2], [1.5, 1.2]]) K.cyl(g, 0.055, 0.065, 2.25, x, 0, z, 0x8a5e3b, 8, { tex: 'wood' });
      K.cone(g, 2.2, 0.72, 0, 2.22, 0, cloth, 4, { tex: 'fabric' }).rotation.y = Math.PI / 4;
      K.box(g, 2.9, 0.045, 2.3, 0, 0, 0, 0xffffff, { tex: 'rug', roughness: 0.92, flatShading: false }); // 페르시안 직조 러그
      // 쿠션 2개 + 모로칸 랜턴
      K.box(g, 0.8, 0.18, 0.75, -0.75, 0.04, 0.1, 0xf2b94b, { tex: 'fabric' });
      K.box(g, 0.8, 0.18, 0.75, 0.75, 0.04, 0.1, 0xe87b56, { tex: 'fabric' });
      K.cyl(g, 0.11, 0.12, 0.28, 0, 1.85, 0, 0xffe9a6, 8, { emissive: 0xffc654, emissiveIntensity: 0.95 });
    },
    cactus(g, s, K) {
      const z = s.s;
      K.cyl(g, 0.18 * z, 0.2 * z, 1.7 * z, 0, 0, 0, 0x4b9952, 8);
      K.sph(g, 0.18 * z, 0, 1.7 * z, 0, 0x4b9952);
      K.cyl(g, 0.12 * z, 0.13 * z, 0.65 * z, 0.34 * z, 0.85 * z, 0, 0x4b9952, 7);
      K.box(g, 0.28 * z, 0.18 * z, 0.18 * z, 0.2 * z, 0.78 * z, 0, 0x4b9952);
      K.cyl(g, 0.11 * z, 0.12 * z, 0.55 * z, -0.32 * z, 0.62 * z, 0, 0x4b9952, 7);
      K.box(g, 0.26 * z, 0.17 * z, 0.17 * z, -0.18 * z, 0.55 * z, 0, 0x4b9952);
    },
    pottery(g, s, K) {
      K.sph(g, 0.28, 0, 0.26, 0, 0xc97349, 0.9, 1.15, 0.9);
      K.cyl(g, 0.14, 0.11, 0.18, 0, 0.5, 0, 0xc97349, 8);
      K.sph(g, 0.2, 0.36, 0.18, 0.15, 0xdba06b, 1, 1, 1);
    },
    sandrock(g, s, K) {
      const z = s.s;
      K.ico(g, 0.75 * z, 0, 0.4 * z, 0, 0xc7995e, 1.25, 0.72, 1.0, { tex: 'stone' }).rotation.y = s.v;
    },
    oasisMat(g, s, K) {
      K.box(g, 1.9, 0.045, 1.25, 0, 0, 0, 0xffffff, { tex: 'rug', roughness: 0.92, flatShading: false });
      K.box(g, 0.55, 0.14, 0.45, 0, 0.04, -0.22, 0xf2b94b, { tex: 'fabric' });
    },
  };

  function buildDesert() {
    const K = getK();
    farGround(EXTRA_ENV.desert.ground);
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, desertBuilders);
    const r = rng(606);

    const oasis = P('oasis', 5.8, -4.8, 0, { col: [6.2, 6.2], noStand: true });
    // 오아시스 주변 야자수
    for (const [x, z, s] of [[9.8, -7.8, 1.05], [10.4, -2.5, 0.95], [2.4, -8.2, 1.0], [8.8, -1.2, 0.85], [-10.8, 6.5, 1.0]]) {
      P('palm', x, z, r() * 6.28, { s, col: [0.65, 0.65] });
    }
    // 베두인 천막 2동 + 오아시스 앞 휴식 매트 2개 (총 4좌석)
    const c1 = P('cabana', -6.8, -3.5, 0.55, { v: 0, solid: false, deco: true });
    addSeat(c1, { y: 0.22, z: 0.1 });
    const c2 = P('cabana', -5.4, 6.6, 2.3, { v: 1, solid: false, deco: true });
    addSeat(c2, { y: 0.22, z: 0.1, mode: 'lie' });
    const om1 = P('oasisMat', 2.4, -1.2, 0.75, { v: 0, solid: false, deco: true });
    addSeat(om1, { y: 0.16, z: 0.05 });
    const om2 = P('oasisMat', 5.6, 0.2, -0.3, { v: 1, solid: false, deco: true });
    addSeat(om2, { y: 0.16, z: 0.05, mode: 'lie' });
    P('pottery', -4.2, -5.2, 0, { col: [0.8, 0.8] });
    P('pottery', 3.4, 5.2, 0.5, { col: [0.8, 0.8] });

    // 선인장 & 사암 바위
    const used = [{ x: 5.8, z: -4.8 }, { x: -6.8, z: -3.5 }, { x: -5.4, z: 6.6 }, { x: 2.4, z: -1.2 }, { x: 5.6, z: 0.2 }];
    const reject = (x, z) => (Math.abs(x) < 4.5 && z < -8.2)
      || Math.hypot(x - 5.8, z + 4.8) < 5.0
      || Math.hypot(x + 6.8, z + 3.5) < 3.2
      || Math.hypot(x + 5.4, z - 6.6) < 3.2;
    for (const pt of placeFree(r, used, 10, { minR: 5.2, gap: 2.6, reject })) {
      P('cactus', pt.x, pt.z, r() * 6.28, { s: 0.75 + r() * 0.55, col: [0.65, 0.65] });
    }
    for (const pt of placeFree(r, used, 6, { minR: 6.5, gap: 2.8, reject })) {
      P('sandrock', pt.x, pt.z, 0, { s: 0.85 + r() * 0.7, v: r() * 3, col: [1.3, 1.2] });
    }

    // 먼 피라미드 3기 (고대 석회암 블록 텍스처) + 모래 언덕
    for (const [x, z, rBase, h] of [[-52, -54, 18, 22], [-28, -68, 13, 16], [58, -58, 16, 19]]) {
      const pyr = K.cone(decor, rBase, h, x, -1.2, z, 0xdcb26e, 4, { tex: 'pyramid', roughness: 0.92 });
      pyr.rotation.y = Math.PI / 4;
      pyr.castShadow = false;
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3, d = 56 + (i % 3) * 10;
      const dune = K.mesh(K.geo('dune', () => new THREE.SphereGeometry(1, 18, 9)), K.mat(0xe3bc78, { flatShading: false }), Math.cos(a) * d, -4, Math.sin(a) * d, false);
      dune.scale.set(22, 8 + (i % 3) * 2.5, 16);
      decor.add(dune);
    }

    const dust = createParticles(K, decor, r, {
      count: 42, span: 28, minY: 0.3, maxY: 5.5, size: 0.14,
      colors: [0xfff0c4, 0xf4cf84], speedY: 0.04, driftX: 0.75, sway: 0.25, opacity: 0.5,
    });
    const water = oasis.group.userData.water;
    setThemeTick((dt, t) => {
      if (water) water.position.y = 0.035 + Math.sin(t * 1.6) * 0.012;
      dust.update(dt, t, isEffectsOn());
    });
  }

  // ================================================================ 7. 아늑한 라운지 (studio)
  const studioBuilders = {
    sofa(g, s, K) {
      const c = 0xf0e4d6;
      K.box(g, 3.0, 0.2, 1.0, 0, 0.12, 0, 0x9b7250, { tex: 'wood' });
      K.box(g, 2.9, 0.24, 0.92, 0, 0.32, 0.03, c, { tex: 'fabric' });
      K.box(g, 2.9, 0.54, 0.2, 0, 0.56, -0.38, c, { tex: 'fabric' });
      K.box(g, 0.2, 0.48, 0.96, -1.38, 0.32, 0, c, { tex: 'fabric' });
      K.box(g, 0.2, 0.48, 0.96, 1.38, 0.32, 0, c, { tex: 'fabric' });
      K.box(g, 0.44, 0.36, 0.16, -0.9, 0.58, -0.2, 0xd47b59, { tex: 'fabric' });
      K.box(g, 0.44, 0.36, 0.16, 0.85, 0.58, -0.2, 0x7aa38b, { tex: 'fabric' });
    },
    beanbag(g, s, K) {
      const c = s.v % 2 ? 0xd98768 : 0x7ba692;
      K.sph(g, 0.68, 0, 0.36, 0, c, 1.15, 0.62, 1.15, { tex: 'fabric' });
      K.sph(g, 0.48, 0, 0.52, -0.26, c, 1.0, 0.72, 0.85, { tex: 'fabric' });
    },
    coffeeTable(g, s, K) {
      K.cyl(g, 0.95, 0.95, 0.07, 0, 0.4, 0, 0xc79a6b, 18);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        K.cyl(g, 0.035, 0.04, 0.4, Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55, 0x7c5738, 6);
      }
      // 책 + 머그컵 2개
      K.box(g, 0.38, 0.05, 0.28, -0.25, 0.47, 0.12, 0x4c6f8c);
      K.box(g, 0.34, 0.04, 0.24, -0.22, 0.52, 0.1, 0xf2d4a7);
      K.cyl(g, 0.06, 0.055, 0.11, 0.32, 0.47, -0.1, 0xffffff, 8);
      K.cyl(g, 0.06, 0.055, 0.11, 0.15, 0.47, -0.28, 0xe8b298, 8);
    },
    bookshelf(g, s, K) {
      K.box(g, 2.4, 2.5, 0.55, 0, 0, 0, 0xb88b5e, { tex: 'wood' });
      K.box(g, 2.18, 2.26, 0.08, 0, 0.12, 0.25, 0xffffff, { tex: 'books', flatShading: false });
      const bookCols = [0xd96b43, 0x4f8a6e, 0x4c6f8c, 0xe6b85c, 0xc97b9b, 0xf0e4d6];
      for (let shelf = 0; shelf < 4; shelf++) {
        const y = 0.22 + shelf * 0.56;
        K.box(g, 2.2, 0.06, 0.46, 0, y - 0.03, 0.06, 0x9b6e44, { tex: 'wood' });
        for (let b = 0; b < 6; b++) {
          const bh = 0.26 + ((shelf + b) % 3) * 0.05;
          K.box(g, 0.18, bh, 0.26, -0.78 + b * 0.31, y + 0.03, 0.16, bookCols[(shelf * 3 + b) % bookCols.length], { tex: 'fabric' });
        }
      }
    },
    plant(g, s, K) {
      K.cyl(g, 0.34, 0.26, 0.55, 0, 0, 0, 0xd8cec2, 10);
      K.cyl(g, 0.06, 0.08, 0.85, 0, 0.5, 0, 0x6b4d34, 6);
      K.ico(g, 0.55, 0, 1.45, 0, 0x4e8c58, 1, 1.05, 1);
      K.ico(g, 0.38, 0.38, 1.2, 0.15, 0x62a36a);
      K.ico(g, 0.36, -0.35, 1.25, -0.15, 0x3e7848);
    },
    floorLamp(g, s, K) {
      K.cyl(g, 0.28, 0.3, 0.06, 0, 0, 0, 0x3b3835, 14, { tex: 'metal' });
      K.cyl(g, 0.03, 0.035, 2.35, 0, 0.06, 0, 0x3b3835, 8, { tex: 'metal' });
      K.cone(g, 0.42, 0.45, 0, 2.25, 0, 0xfff3dc, 14, { emissive: 0xffd794, emissiveIntensity: 0.9 });
      addGlow(K, g, 0, 2.38, 0, 1.35, 0xffe4aa, 0.32);
    },
    console(g, s, K) {
      // 레코드 플레이어 콘솔
      K.box(g, 2.2, 0.72, 0.65, 0, 0.16, 0, 0xa87c52);
      for (const [x, z] of [[-0.95, -0.24], [0.95, -0.24], [-0.95, 0.24], [0.95, 0.24]]) K.cyl(g, 0.03, 0.02, 0.18, x, 0, z, 0x3b3835, 6);
      K.box(g, 0.62, 0.1, 0.46, -0.45, 0.88, 0, 0x2b2f38);
      K.cyl(g, 0.19, 0.19, 0.02, -0.45, 0.98, 0, 0x16181f, 16); // LP 판
      K.box(g, 0.36, 0.44, 0.32, 0.65, 0.88, 0, 0x3b3e47); // 스피커
    },
    sideWall(g, s, K) {
      // 햇살이 드는 낮은 건축 벽면 + 액자/창문
      K.box(g, 0.35, 3.6, 12.0, 0, 0, 0, 0xf7f1e7, { tex: 'marble', roughness: 0.92 });
      K.box(g, 0.42, 0.14, 12.1, 0, 3.6, 0, 0xdacbb8);
      for (const z of [-3.2, 3.2]) {
        K.box(g, 0.4, 2.0, 2.8, 0, 1.0, z, 0xcbe8ff, { emissive: 0xe6f4ff, emissiveIntensity: 0.45 });
        K.box(g, 0.44, 0.07, 2.84, 0, 2.0, z, 0xd8c8b4);
        K.box(g, 0.44, 2.04, 0.07, 0, 1.0, z, 0xd8c8b4);
      }
    },
  };

  function buildStudio() {
    const K = getK();
    farGround(EXTRA_ENV.studio.ground);
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, studioBuilders);

    const lampLight = new THREE.PointLight(0xffdca6, 3.6, 18, 1.4);
    lampLight.position.set(-5.8, 2.6, -4.2);
    decor.add(lampLight);

    // 좌우 개방형 로프트 벽면 (북쪽 스크린 & 남쪽 카메라 뷰는 완전 개방)
    P('sideWall', -12.6, 0, 0, { col: [0.5, 12.2] });
    P('sideWall', 12.6, 0, 0, { col: [0.5, 12.2] });

    // 중앙 라운지 소파 2개 + 빈백 2개 + 커피 테이블
    const s1 = P('sofa', 0, 4.2, Math.PI, { col: [3.0, 1.0] });
    addSeat(s1, { y: 0.56, z: 0.08 });
    const s2 = P('sofa', -4.8, -0.5, Math.PI / 2, { col: [3.0, 1.0] });
    addSeat(s2, { y: 0.56, z: 0.08 });
    addSeat(P('beanbag', 4.4, -0.4, -Math.PI / 2, { v: 0, col: [1.3, 1.3] }), { y: 0.42, z: 0.15, mode: 'lie' });
    addSeat(P('beanbag', 4.0, 2.8, -2.2, { v: 1, col: [1.3, 1.3] }), { y: 0.42, z: 0.15, mode: 'lie' });
    P('coffeeTable', -0.4, 0.6, 0, { col: [1.8, 1.8] });

    // 책장 · 레코드 콘솔 · 플로어 램프 · 대형 식물
    P('bookshelf', -10.8, -6.8, Math.PI / 2, { col: [2.5, 0.65] });
    P('console', 10.6, -5.8, -Math.PI / 2, { col: [2.3, 0.75] });
    P('floorLamp', -6.0, -4.4, 0, { col: [0.6, 0.6] });
    for (const [x, z] of [[-10.4, 6.8], [10.4, 6.8], [8.8, -9.2], [-8.8, -9.2]]) {
      P('plant', x, z, 0, { col: [0.9, 0.9] });
    }
  }

  // ================================================================ 8. 가을 단풍 마당 (autumn)
  const autumnBuilders = {
    maple(g, s, K) {
      const z = s.s;
      const pal = s.v % 2 === 0
        ? [0xd94532, 0xe86738, 0xf28d3d] // 붉은 단풍
        : [0xe6a82e, 0xf2c23d, 0xdc8c2a]; // 노란 은행
      K.cyl(g, 0.16 * z, 0.23 * z, 1.45 * z, 0, 0, 0, 0x6b4731, 7);
      K.ico(g, 1.08 * z, 0, 2.3 * z, 0, pal[0], 1.1, 0.85, 1.1);
      K.ico(g, 0.78 * z, 0.7 * z, 1.95 * z, 0.25 * z, pal[1]);
      K.ico(g, 0.74 * z, -0.68 * z, 2.02 * z, -0.25 * z, pal[2]);
    },
    pavilion(g, s, K) {
      // 한국식 나무 평상 + 낮은 찻상
      K.box(g, 3.4, 0.14, 2.6, 0, 0.42, 0, 0xb57c4b);
      for (const [x, z] of [[-1.45, -1.05], [1.45, -1.05], [-1.45, 1.05], [1.45, 1.05]]) K.box(g, 0.18, 0.42, 0.18, x, 0, z, 0x7c502c);
      K.box(g, 0.95, 0.22, 0.65, 0, 0.56, 0, 0x8d5b34); // 낮은 찻상
      K.cyl(g, 0.08, 0.09, 0.14, -0.15, 0.78, 0, 0xd8cfc2, 8); // 찻주전자
      K.cyl(g, 0.05, 0.045, 0.08, 0.18, 0.78, 0.1, 0xf0e8dc, 8);
      K.box(g, 0.55, 0.08, 0.55, -1.05, 0.56, 0.2, 0xc94f3a); // 방석
      K.box(g, 0.55, 0.08, 0.55, 1.05, 0.56, 0.2, 0xdba03b);
    },
    bench(g, s, K) {
      K.box(g, 1.9, 0.09, 0.54, 0, 0.42, 0, 0x9c653a);
      K.box(g, 1.9, 0.4, 0.08, 0, 0.5, -0.24, 0x9c653a);
      K.box(g, 0.08, 0.42, 0.46, -0.82, 0, 0, 0x3b3533);
      K.box(g, 0.08, 0.42, 0.46, 0.82, 0, 0, 0x3b3533);
    },
    pond(g, s, K) {
      K.cyl(g, 2.35, 2.4, 0.05, 0, 0, 0, 0xa88f68, 36);
      const w = K.mesh(K.geo('apond', () => new THREE.CylinderGeometry(2.05, 2.1, 0.055, 36)), makePondMaterial(K, 0x5b9eb5), 0, 0.03, 0, false);
      g.add(w);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        K.ico(g, 0.22 + (i % 3) * 0.05, Math.cos(a) * 2.2, 0.1, Math.sin(a) * 2.2, 0x827d75, 1.1, 0.65, 1);
      }
      // 물 위 낙엽
      K.box(g, 0.18, 0.02, 0.14, 0.6, 0.06, -0.4, 0xd94532);
      K.box(g, 0.16, 0.02, 0.14, -0.7, 0.06, 0.5, 0xf2c23d);
    },
    lamp(g, s, K) {
      K.cyl(g, 0.06, 0.09, 2.4, 0, 0, 0, 0x453a34, 8);
      K.box(g, 0.28, 0.34, 0.28, 0, 2.4, 0, 0xffe9a8, { emissive: 0xffc65a, emissiveIntensity: 0.95 });
      K.cone(g, 0.3, 0.18, 0, 2.74, 0, 0x453a34, 4).rotation.y = Math.PI / 4;
    },
    fence(g, s, K) {
      for (const x of [-1.2, 0, 1.2]) K.box(g, 0.12, 0.85, 0.12, x, 0, 0, 0x7a5133);
      K.box(g, 2.6, 0.09, 0.07, 0, 0.62, 0, 0x916340);
      K.box(g, 2.6, 0.09, 0.07, 0, 0.3, 0, 0x916340);
    },
  };

  function buildAutumn() {
    const K = getK();
    farGround(EXTRA_ENV.autumn.ground);
    const P = (kind, x, z, rot = 0, o = {}) => addSlot({ kind, x, z, rot, ...o }, autumnBuilders);
    const r = rng(808);

    // 평상(앉기/눕기) + 연못 + 벤치 3개
    const pav = P('pavilion', -5.4, 2.8, 0.35, { col: [3.5, 2.7] });
    addSeat(pav, { y: 0.62, z: 0.55 });
    P('pond', 7.8, -6.2, 0, { col: [4.6, 4.6], noStand: true });
    for (const [x, z, rot] of [[4.2, -1.6, -Math.PI / 2], [4.6, 4.8, -0.5], [-4.4, -4.6, 0.6]]) {
      addSeat(P('bench', x, z, rot, { col: [2.0, 0.65] }), { y: 0.52, z: 0.06 });
    }
    for (const [x, z] of [[-2.4, -5.8], [2.8, -5.8], [-2.4, 6.2], [2.8, 6.2]]) P('lamp', x, z, 0, { col: [0.4, 0.4] });
    for (const [x, z, rot] of [[-8.6, 10.6, 0.1], [8.6, 10.6, -0.1]]) P('fence', x, z, rot, { col: [2.6, 0.3] });

    // 단풍나무 · 은행나무 배치
    const used = [{ x: -5.4, z: 2.8 }, { x: 7.8, z: -6.2 }, { x: 4.2, z: -1.6 }];
    const reject = (x, z) => (Math.abs(x) < 4.5 && z < -8.2) || Math.abs(x - 1.9 * Math.sin(z * 0.25)) < 2.0 || Math.hypot(x - 7.8, z + 6.2) < 4.0;
    for (const pt of placeFree(r, used, 17, { minR: 5.5, gap: 2.7, reject })) {
      P('maple', pt.x, pt.z, r() * 6.28, { s: 0.85 + r() * 0.5, v: Math.floor(r() * 4), col: [0.75, 0.75] });
    }

    // 먼 단풍 언덕
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2, d = 58 + (i % 3) * 9;
      const h = K.mesh(K.geo('ahill', () => new THREE.SphereGeometry(1, 18, 9)), K.mat([0xc9693b, 0xdba042, 0xa8683a][i % 3], { flatShading: false }), Math.cos(a) * d, -2.5, Math.sin(a) * d, false);
      h.scale.set(17 + (i % 3) * 4, 9 + (i % 3) * 3, 17 + (i % 3) * 4);
      decor.add(h);
    }

    const leaves = createParticles(K, decor, r, {
      count: 85, span: 30, minY: 0.15, maxY: 11.5, size: 0.24,
      colors: [0xd94532, 0xf28d3d, 0xf2c23d, 0xc73828], shape: 'diamond', speedY: -0.9, driftX: 0.6, sway: 0.7, opacity: 0.92,
    });
    setThemeTick((dt, t) => leaves.update(dt, t, isEffectsOn()));
  }

  return {
    camp: buildCamp,
    sakura: buildSakura,
    rooftop: buildRooftop,
    snow: buildSnow,
    space: buildSpace,
    desert: buildDesert,
    studio: buildStudio,
    autumn: buildAutumn,
  };
}
