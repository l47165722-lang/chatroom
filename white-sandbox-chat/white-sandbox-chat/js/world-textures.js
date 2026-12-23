// 고해상도 절차적 PBR 텍스처 라이브러리 (바닥 1024px · 소품/원경 512px · 디퓨즈 + 범프 + 러프니스)
// - 모든 텍스처는 테마 키트(K) 또는 반환 객체의 dispose()로 테마 전환 시 완벽하게 해제됩니다.
// - 중립 밝은 톤(0.86~1.0)으로 제작되어 Three.js material.color와 곱해져도 원래 색감을 탁하게 하지 않습니다.
import * as THREE from 'three';

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashId(str, salt = 17) {
  let h = salt;
  for (let i = 0; i < str.length; i++) h = (Math.imul(h, 131) + str.charCodeAt(i)) >>> 0;
  return h || 1;
}

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

// ================================================================ 1. 고해상도 바닥 타일 PBR (1024x1024)
export function makeHighResTileTextures(id, maxAniso = 8) {
  const S = 1024;
  const [ac, ag] = makeCanvas(S);
  const [bc, bg] = makeCanvas(S);
  const [rc, rg] = makeCanvas(S);
  const r = rng(hashId(id, 31));

  // 기본 중립 밝은 바탕 (인스턴스 타일 색을 곱해도 맑게 유지)
  ag.fillStyle = '#f8f8f8'; ag.fillRect(0, 0, S, S);
  bg.fillStyle = '#808080'; bg.fillRect(0, 0, S, S);
  rg.fillStyle = '#d4d4d4'; rg.fillRect(0, 0, S, S);

  if (id === 'white') {
    // 테라조/고급 무광 포슬린 타일: 은은한 석영 마이크로 칩 + 정밀한 베벨 테두리 + 새틴 광택
    rg.fillStyle = '#b4b4b4'; rg.fillRect(0, 0, S, S);
    for (let i = 0; i < 1800; i++) {
      const x = r() * S, y = r() * S, rad = 1.2 + r() * 3.8;
      const tone = r();
      ag.fillStyle = tone > 0.65 ? 'rgba(255,255,255,0.52)' : tone > 0.25 ? 'rgba(185,196,214,0.14)' : 'rgba(220,210,200,0.14)';
      ag.beginPath(); ag.arc(x, y, rad, 0, Math.PI * 2); ag.fill();
      bg.fillStyle = tone > 0.5 ? 'rgba(146,146,146,0.32)' : 'rgba(112,112,112,0.32)';
      bg.beginPath(); bg.arc(x, y, rad, 0, Math.PI * 2); bg.fill();
      rg.fillStyle = tone > 0.7 ? 'rgba(130,130,130,0.4)' : 'rgba(195,195,195,0.3)';
      rg.fillRect(x, y, rad * 2, rad * 2);
    }
    // 내부 얇은 광택 하이라이트 + 외곽 베벨 줄눈
    ag.strokeStyle = 'rgba(255,255,255,0.55)'; ag.lineWidth = 10; ag.strokeRect(18, 18, S - 36, S - 36);
    ag.strokeStyle = 'rgba(165,178,198,0.42)'; ag.lineWidth = 14; ag.strokeRect(7, 7, S - 14, S - 14);
    bg.strokeStyle = '#b0b0b0'; bg.lineWidth = 10; bg.strokeRect(18, 18, S - 36, S - 36);
    bg.strokeStyle = '#424242'; bg.lineWidth = 16; bg.strokeRect(8, 8, S - 16, S - 16);
    rg.strokeStyle = '#f0f0f0'; rg.lineWidth = 16; rg.strokeRect(8, 8, S - 16, S - 16);
  } else if (id === 'rooftop' || id === 'studio') {
    // 1024px 고급 원목 데크/오크 플랭크: 4장 판자 + 나뭇결 곡선 + 옹이 + 깊은 판자 이음새
    rg.fillStyle = id === 'studio' ? '#b8b8b8' : '#c8c8c8'; rg.fillRect(0, 0, S, S);
    const planks = 4, ph = S / planks;
    for (let p = 0; p < planks; p++) {
      const y0 = p * ph;
      // 판자마다 미세한 명도 차이
      const tint = (p % 2 ? 0.03 : -0.02) + (r() - 0.5) * 0.04;
      ag.fillStyle = tint > 0 ? `rgba(255,248,235,${tint})` : `rgba(80,50,28,${-tint})`;
      ag.fillRect(0, y0, S, ph);
      // 자연스러운 곡선 나뭇결 섬유
      for (let i = 0; i < 65; i++) {
        const yy = y0 + 6 + r() * (ph - 12);
        const amp = 2 + r() * 6, freq = 0.006 + r() * 0.008, phs = r() * 6.28;
        const dark = r() > 0.42;
        ag.strokeStyle = dark ? 'rgba(65,38,18,0.085)' : 'rgba(255,248,232,0.11)';
        ag.lineWidth = 1.5 + r() * 3.5;
        bg.strokeStyle = dark ? 'rgba(90,90,90,0.45)' : 'rgba(164,164,164,0.4)';
        bg.lineWidth = ag.lineWidth;
        ag.beginPath(); bg.beginPath();
        for (let x = 0; x <= S; x += 32) {
          const wy = yy + Math.sin(x * freq + phs) * amp;
          if (x === 0) { ag.moveTo(x, wy); bg.moveTo(x, wy); } else { ag.lineTo(x, wy); bg.lineTo(x, wy); }
        }
        ag.stroke(); bg.stroke();
      }
      // 옹이(목재 디테일)
      if (r() < 0.7) {
        const kx = 120 + r() * (S - 240), ky = y0 + 48 + r() * (ph - 96);
        for (let ring = 4; ring >= 1; ring--) {
          ag.strokeStyle = 'rgba(72,42,20,0.12)'; ag.lineWidth = 3;
          ag.beginPath(); ag.ellipse(kx, ky, ring * 13, ring * 5.5, 0.05, 0, Math.PI * 2); ag.stroke();
          bg.strokeStyle = '#626262'; bg.lineWidth = 3;
          bg.beginPath(); bg.ellipse(kx, ky, ring * 13, ring * 5.5, 0.05, 0, Math.PI * 2); bg.stroke();
        }
      }
      // 판자 사이 홈 + 미세 못 자국
      ag.fillStyle = 'rgba(42,24,12,0.28)'; ag.fillRect(0, y0, S, 5);
      ag.fillStyle = 'rgba(255,246,232,0.18)'; ag.fillRect(0, y0 + 5, S, 3);
      bg.fillStyle = '#2e2e2e'; bg.fillRect(0, y0, S, 6);
      rg.fillStyle = '#f5f5f5'; rg.fillRect(0, y0, S, 6);
    }
    // 세로 판자 이음새(엇갈림)
    for (let p = 0; p < planks; p++) {
      const sx = p % 2 ? 320 : 720;
      ag.fillStyle = 'rgba(42,24,12,0.22)'; ag.fillRect(sx, p * ph, 4, ph);
      bg.fillStyle = '#383838'; bg.fillRect(sx, p * ph, 5, ph);
    }
  } else if (id === 'space') {
    // 1024px 하이테크 티타늄 우주 데크 패널: 브러시드 메탈 + 이중 베벨 + 마이크로 그리드 + 볼트 리벳
    rg.fillStyle = '#9a9a9a'; rg.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 3) {
      const v = r() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(35,58,95,0.06)';
      ag.fillStyle = v; ag.fillRect(0, y, S, 1.5);
      rg.fillStyle = r() > 0.5 ? 'rgba(130,130,130,0.45)' : 'rgba(175,175,175,0.45)';
      rg.fillRect(0, y, S, 2);
    }
    // 내부 미세 기술 그리드
    ag.strokeStyle = 'rgba(90,125,175,0.12)'; ag.lineWidth = 2;
    for (let i = 128; i < S; i += 128) {
      ag.beginPath(); ag.moveTo(i, 28); ag.lineTo(i, S - 28); ag.stroke();
      ag.beginPath(); ag.moveTo(28, i); ag.lineTo(S - 28, i); ag.stroke();
    }
    // 외곽 이중 패널 베벨
    ag.strokeStyle = 'rgba(48,72,112,0.34)'; ag.lineWidth = 14; ag.strokeRect(14, 14, S - 28, S - 28);
    ag.strokeStyle = 'rgba(255,255,255,0.36)'; ag.lineWidth = 6; ag.strokeRect(28, 28, S - 56, S - 56);
    bg.strokeStyle = '#303030'; bg.lineWidth = 16; bg.strokeRect(14, 14, S - 28, S - 28);
    bg.strokeStyle = '#bababa'; bg.lineWidth = 6; bg.strokeRect(28, 28, S - 56, S - 56);
    // 4모서리 정밀 볼트 리벳
    for (const [rx, ry] of [[68, 68], [S - 68, 68], [68, S - 68], [S - 68, S - 68]]) {
      ag.fillStyle = 'rgba(55,80,118,0.32)'; ag.beginPath(); ag.arc(rx, ry, 16, 0, Math.PI * 2); ag.fill();
      ag.fillStyle = 'rgba(255,255,255,0.45)'; ag.beginPath(); ag.arc(rx - 3, ry - 3, 7, 0, Math.PI * 2); ag.fill();
      bg.fillStyle = '#dcdcdc'; bg.beginPath(); bg.arc(rx, ry, 15, 0, Math.PI * 2); bg.fill();
      bg.fillStyle = '#505050'; bg.fillRect(rx - 9, ry - 2, 18, 4);
      rg.fillStyle = '#707070'; rg.beginPath(); rg.arc(rx, ry, 15, 0, Math.PI * 2); rg.fill();
    }
  } else if (id === 'ocean' || id === 'desert') {
    // 1024px 바람결 모래 언덕 리플 + 석영 모래알 미세 반짝임
    rg.fillStyle = '#e0e0e0'; rg.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 14) {
      const grad = bg.createLinearGradient(0, y, 0, y + 14);
      grad.addColorStop(0, '#9c9c9c'); grad.addColorStop(0.5, '#686868'); grad.addColorStop(1, '#9c9c9c');
      bg.strokeStyle = grad; bg.lineWidth = 10;
      ag.strokeStyle = 'rgba(165,122,68,0.085)'; ag.lineWidth = 7;
      ag.beginPath(); bg.beginPath();
      for (let x = 0; x <= S; x += 32) {
        const wy = y + Math.sin(x * 0.015 + y * 0.03) * 11 + Math.cos(x * 0.032) * 4;
        if (x === 0) { ag.moveTo(x, wy); bg.moveTo(x, wy); } else { ag.lineTo(x, wy); bg.lineTo(x, wy); }
      }
      ag.stroke(); bg.stroke();
    }
    // 고밀도 모래 입자 + 미세 반짝임(roughnessMap)
    for (let i = 0; i < 4200; i++) {
      const x = r() * S, y = r() * S, sz = 1.5 + r() * 2.5;
      const bright = r() > 0.55;
      ag.fillStyle = bright ? 'rgba(255,252,240,0.34)' : 'rgba(135,98,52,0.14)';
      ag.fillRect(x, y, sz, sz);
      bg.fillStyle = bright ? '#b4b4b4' : '#5c5c5c';
      bg.fillRect(x, y, sz, sz);
      if (r() < 0.06) { rg.fillStyle = '#686868'; rg.fillRect(x, y, 3, 3); } // 반짝이는 석영 모래알
    }
  } else if (id === 'snow') {
    // 1024px 보송한 설면 굴곡 + 눈 결정 다이아몬드 스파클
    rg.fillStyle = '#dcdcdc'; rg.fillRect(0, 0, S, S);
    for (let i = 0; i < 110; i++) {
      const x = r() * S, y = r() * S, rad = 36 + r() * 110;
      const hi = r() > 0.5;
      const ng = bg.createRadialGradient(x, y, 4, x, y, rad);
      ng.addColorStop(0, hi ? 'rgba(182,182,182,0.34)' : 'rgba(84,84,84,0.3)');
      ng.addColorStop(1, 'rgba(128,128,128,0)');
      bg.fillStyle = ng; bg.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      ag.fillStyle = hi ? 'rgba(255,255,255,0.16)' : 'rgba(175,205,235,0.09)';
      ag.beginPath(); ag.arc(x, y, rad * 0.75, 0, Math.PI * 2); ag.fill();
    }
    for (let i = 0; i < 2400; i++) {
      const x = r() * S, y = r() * S, sz = 1.5 + r() * 2.5;
      ag.fillStyle = r() > 0.35 ? 'rgba(255,255,255,0.62)' : 'rgba(155,190,228,0.22)';
      ag.fillRect(x, y, sz, sz);
      if (r() < 0.08) { rg.fillStyle = '#505050'; rg.fillRect(x, y, 3, 3); } // 눈 결정 반짝임
    }
  } else if (id === 'city') {
    // 1024px 도시 화강암 보도블록 + 미세 골재 스펙클 + 정밀 줄눈
    rg.fillStyle = '#cfcfcf'; rg.fillRect(0, 0, S, S);
    for (let i = 0; i < 4800; i++) {
      const x = r() * S, y = r() * S, sz = 1.5 + r() * 3.5;
      const v = r();
      ag.fillStyle = v > 0.6 ? 'rgba(255,255,255,0.22)' : v > 0.25 ? 'rgba(42,52,68,0.14)' : 'rgba(90,100,115,0.12)';
      ag.fillRect(x, y, sz, sz);
      bg.fillStyle = v > 0.5 ? '#a4a4a4' : '#5e5e5e';
      bg.fillRect(x, y, sz, sz);
    }
    // 2x2 서브 블록 줄눈 + 외곽 깊은 줄눈
    ag.strokeStyle = 'rgba(35,45,62,0.16)'; ag.lineWidth = 6;
    ag.beginPath(); ag.moveTo(S / 2, 0); ag.lineTo(S / 2, S); ag.moveTo(0, S / 2); ag.lineTo(S, S / 2); ag.stroke();
    bg.strokeStyle = '#4e4e4e'; bg.lineWidth = 8;
    bg.beginPath(); bg.moveTo(S / 2, 0); bg.lineTo(S / 2, S); bg.moveTo(0, S / 2); bg.lineTo(S, S / 2); bg.stroke();
    ag.strokeStyle = 'rgba(30,40,58,0.28)'; ag.lineWidth = 12; ag.strokeRect(6, 6, S - 12, S - 12);
    bg.strokeStyle = '#363636'; bg.lineWidth = 14; bg.strokeRect(7, 7, S - 14, S - 14);
  } else {
    // 1024px 자연 잔디/숲/벚꽃/캠프/가을 지면: 회화적 흙·이끼 반점 + 겹겹이 풀잎 다발 + 잔돌/꽃잎 포인트
    rg.fillStyle = '#e8e8e8'; rg.fillRect(0, 0, S, S);
    // 은은한 유기적 지면 명암 얼룩
    for (let i = 0; i < 85; i++) {
      const x = r() * S, y = r() * S, rad = 40 + r() * 110;
      const lg = ag.createRadialGradient(x, y, 6, x, y, rad);
      lg.addColorStop(0, r() > 0.5 ? 'rgba(255,255,245,0.12)' : 'rgba(32,58,28,0.1)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ag.fillStyle = lg; ag.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // 3200가닥 촘촘한 풀잎 브러시 + 입체 범프
    for (let i = 0; i < 3200; i++) {
      const x = r() * S, y = r() * S, len = 10 + r() * 24, ang = -0.45 + r() * 0.9;
      const hi = r() > 0.45;
      ag.strokeStyle = hi ? 'rgba(255,255,240,0.15)' : 'rgba(20,52,22,0.13)';
      ag.lineWidth = 2.2;
      ag.lineCap = 'round';
      ag.beginPath(); ag.moveTo(x, y); ag.lineTo(x + Math.sin(ang) * len, y - Math.cos(ang) * len); ag.stroke();
      bg.strokeStyle = hi ? '#aeaeae' : '#585858';
      bg.lineWidth = 2.6;
      bg.beginPath(); bg.moveTo(x, y); bg.lineTo(x + Math.sin(ang) * len, y - Math.cos(ang) * len); bg.stroke();
    }
    // 작은 자갈/클로버 마이크로 디테일
    for (let i = 0; i < 160; i++) {
      const x = r() * S, y = r() * S, rad = 2.5 + r() * 4;
      ag.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(55,65,40,0.16)';
      ag.beginPath(); ag.arc(x, y, rad, 0, Math.PI * 2); ag.fill();
      bg.fillStyle = '#c0c0c0';
      bg.beginPath(); bg.arc(x, y, rad, 0, Math.PI * 2); bg.fill();
    }
  }

  const map = new THREE.CanvasTexture(ac);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;
  const bump = new THREE.CanvasTexture(bc);
  bump.anisotropy = maxAniso;
  const rough = new THREE.CanvasTexture(rc);
  rough.anisotropy = maxAniso;

  const bumpScale = id === 'white' ? 0.015 : id === 'snow' ? 0.024 : id === 'space' ? 0.032 : 0.038;
  return {
    map, bump, rough, bumpScale,
    dispose() { map.dispose(); bump.dispose(); rough.dispose(); },
  };
}

// ================================================================ 2. 소품 재질별 고해상도 512px PBR 텍스처 팩
// kind: 'wood' | 'foliage' | 'stone' | 'fabric' | 'metal' | 'snow' | 'marble' | 'pyramid' | 'solar' | 'rug' | 'books' | 'ice'
export function createPropTextureSet(K, kind, maxAniso = 8) {
  const S = 512;
  const [ac, ag] = makeCanvas(S);
  const [bc, bg] = makeCanvas(S);
  const r = rng(hashId(kind, 97));

  ag.fillStyle = '#f6f6f6'; ag.fillRect(0, 0, S, S);
  bg.fillStyle = '#808080'; bg.fillRect(0, 0, S, S);
  let bumpScale = 0.03;
  let repeat = 1;
  let hasAlpha = false;

  if (kind === 'wood') {
    // 세로 나뭇결 + 나무껍질/원목 줄무늬 + 미세 옹이
    for (let i = 0; i < 160; i++) {
      const x = r() * S, w = 2 + r() * 6, dark = r() > 0.44;
      ag.fillStyle = dark ? 'rgba(52,30,14,0.12)' : 'rgba(255,248,236,0.11)';
      bg.fillStyle = dark ? '#5c5c5c' : '#a8a8a8';
      ag.fillRect(x, 0, w, S);
      bg.fillRect(x, 0, w, S);
    }
    for (let i = 0; i < 48; i++) {
      const x = r() * S, amp = 3 + r() * 7, freq = 0.01 + r() * 0.015, ph = r() * 6.28;
      ag.strokeStyle = 'rgba(45,24,10,0.13)'; ag.lineWidth = 2.5;
      bg.strokeStyle = '#4e4e4e'; bg.lineWidth = 3;
      ag.beginPath(); bg.beginPath();
      for (let y = 0; y <= S; y += 24) {
        const wx = x + Math.sin(y * freq + ph) * amp;
        if (y === 0) { ag.moveTo(wx, y); bg.moveTo(wx, y); } else { ag.lineTo(wx, y); bg.lineTo(wx, y); }
      }
      ag.stroke(); bg.stroke();
    }
    bumpScale = 0.036;
  } else if (kind === 'foliage') {
    // 잎사귀·꽃잎·솔잎 클러스터 회화적 붓터치 + 은은한 깊이감
    for (let i = 0; i < 950; i++) {
      const x = r() * S, y = r() * S, rx = 8 + r() * 18, ry = 5 + r() * 10, ang = r() * Math.PI;
      const hi = r();
      ag.fillStyle = hi > 0.55 ? 'rgba(255,255,248,0.18)' : hi > 0.2 ? 'rgba(30,48,30,0.11)' : 'rgba(255,245,235,0.1)';
      ag.beginPath(); ag.ellipse(x, y, rx, ry, ang, 0, Math.PI * 2); ag.fill();
      bg.fillStyle = hi > 0.5 ? 'rgba(176,176,176,0.45)' : 'rgba(84,84,84,0.45)';
      bg.beginPath(); bg.ellipse(x, y, rx, ry, ang, 0, Math.PI * 2); bg.fill();
    }
    bumpScale = 0.042;
  } else if (kind === 'stone') {
    // 풍화된 화강암·석재 얼룩 + 미세 광물 입자 + 끌질 틈
    for (let i = 0; i < 95; i++) {
      const x = r() * S, y = r() * S, rad = 18 + r() * 54;
      const lg = ag.createRadialGradient(x, y, 2, x, y, rad);
      lg.addColorStop(0, r() > 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(35,38,48,0.13)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ag.fillStyle = lg; ag.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      const lb = bg.createRadialGradient(x, y, 2, x, y, rad);
      lb.addColorStop(0, r() > 0.5 ? 'rgba(175,175,175,0.45)' : 'rgba(78,78,78,0.45)');
      lb.addColorStop(1, 'rgba(128,128,128,0)');
      bg.fillStyle = lb; bg.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 2400; i++) {
      const x = r() * S, y = r() * S, sz = 1.5 + r() * 2.5;
      ag.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(30,34,42,0.16)';
      ag.fillRect(x, y, sz, sz);
      bg.fillStyle = r() > 0.5 ? '#b4b4b4' : '#585858';
      bg.fillRect(x, y, sz, sz);
    }
    bumpScale = 0.045;
  } else if (kind === 'marble') {
    // 화이트 맵 건축물·분수용 대리석 미세 결 + 은은한 베인
    for (let i = 0; i < 26; i++) {
      let x = r() * S, y = r() * S;
      ag.strokeStyle = 'rgba(165,175,192,0.16)'; ag.lineWidth = 1.5 + r() * 3;
      bg.strokeStyle = '#929292'; bg.lineWidth = 2;
      ag.beginPath(); bg.beginPath(); ag.moveTo(x, y); bg.moveTo(x, y);
      for (let k = 0; k < 12; k++) {
        x += (r() - 0.35) * 65; y += (r() - 0.35) * 65;
        ag.lineTo(x, y); bg.lineTo(x, y);
      }
      ag.stroke(); bg.stroke();
    }
    ag.strokeStyle = 'rgba(170,182,200,0.24)'; ag.lineWidth = 6; ag.strokeRect(4, 4, S - 8, S - 8);
    bumpScale = 0.016;
  } else if (kind === 'fabric') {
    // 린넨·코튼·텐트·소파 패브릭 십자 직조 질감 + 은은한 바느질 결
    for (let y = 0; y < S; y += 6) {
      ag.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(30,28,38,0.07)';
      ag.fillRect(0, y, S, 2);
      bg.fillStyle = y % 12 === 0 ? '#9c9c9c' : '#6a6a6a';
      bg.fillRect(0, y, S, 2);
    }
    for (let x = 0; x < S; x += 6) {
      ag.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(30,28,38,0.06)';
      ag.fillRect(x, 0, 2, S);
      bg.fillStyle = x % 12 === 0 ? '#9a9a9a' : '#6c6c6c';
      bg.fillRect(x, 0, 2, S);
    }
    bumpScale = 0.026;
  } else if (kind === 'metal') {
    // 브러시드 알루미늄·우주선 합금 미세 결 + 패널 라인
    for (let y = 0; y < S; y += 2) {
      ag.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(40,55,80,0.06)';
      ag.fillRect(0, y, S, 1.5);
      bg.fillStyle = r() > 0.5 ? '#969696' : '#6c6c6c';
      bg.fillRect(0, y, S, 1.5);
    }
    ag.strokeStyle = 'rgba(40,58,88,0.22)'; ag.lineWidth = 5; ag.strokeRect(8, 8, S - 16, S - 16);
    bg.strokeStyle = '#484848'; bg.lineWidth = 6; bg.strokeRect(8, 8, S - 16, S - 16);
    bumpScale = 0.022;
  } else if (kind === 'snow') {
    // 설면/눈지붕 보송한 굴곡 + 결정 스파클
    for (let i = 0; i < 60; i++) {
      const x = r() * S, y = r() * S, rad = 20 + r() * 60;
      const gr = bg.createRadialGradient(x, y, 2, x, y, rad);
      gr.addColorStop(0, r() > 0.5 ? 'rgba(175,175,175,0.34)' : 'rgba(90,90,90,0.3)');
      gr.addColorStop(1, 'rgba(128,128,128,0)');
      bg.fillStyle = gr; bg.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 1200; i++) {
      ag.fillStyle = r() > 0.35 ? 'rgba(255,255,255,0.55)' : 'rgba(165,198,232,0.2)';
      ag.fillRect(r() * S, r() * S, 2, 2);
    }
    bumpScale = 0.025;
  } else if (kind === 'pyramid') {
    // 사막 피라미드 고대 석회암 블록 적층 텍스처
    const rows = 16, rh = S / rows;
    for (let row = 0; row < rows; row++) {
      const y = row * rh, off = (row % 2) * 32;
      for (let x = -32; x < S; x += 64) {
        const shade = (r() - 0.5) * 0.14;
        ag.fillStyle = shade > 0 ? `rgba(255,248,225,${shade})` : `rgba(110,72,30,${-shade})`;
        ag.fillRect(x + off, y, 64, rh);
        ag.strokeStyle = 'rgba(115,78,36,0.28)'; ag.lineWidth = 3;
        ag.strokeRect(x + off, y, 64, rh);
        bg.strokeStyle = '#3c3c3c'; bg.lineWidth = 4;
        bg.strokeRect(x + off, y, 64, rh);
      }
    }
    repeat = 2;
    bumpScale = 0.04;
  } else if (kind === 'solar') {
    // 우주 기지 태양광 패널: 딥블루 실리콘 셀 그리드 + 은색 버스바
    ag.fillStyle = '#173775'; ag.fillRect(0, 0, S, S);
    const cols = 8, rows = 8, cw = S / cols, ch = S / rows;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = i * cw + 4, y = j * ch + 4, w = cw - 8, h = ch - 8;
        const cg = ag.createLinearGradient(x, y, x + w, y + h);
        cg.addColorStop(0, '#2458b8'); cg.addColorStop(0.5, '#1b4291'); cg.addColorStop(1, '#2b65cc');
        ag.fillStyle = cg; ag.fillRect(x, y, w, h);
        // 은색 미세 버스바
        ag.fillStyle = 'rgba(205,228,255,0.45)';
        ag.fillRect(x, y + h * 0.33, w, 2);
        ag.fillRect(x, y + h * 0.66, w, 2);
        bg.strokeStyle = '#383838'; bg.lineWidth = 6; bg.strokeRect(x, y, w, h);
      }
    }
    // 은색 프레임 테두리
    ag.strokeStyle = '#c9d7ea'; ag.lineWidth = 10; ag.strokeRect(5, 5, S - 10, S - 10);
    bumpScale = 0.02;
  } else if (kind === 'rug') {
    // 오아시스 베두인/라운지용 직조 기하학 패턴 러그
    ag.fillStyle = '#f3e5cf'; ag.fillRect(0, 0, S, S);
    // 패브릭 직조감
    for (let y = 0; y < S; y += 6) {
      ag.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.15)' : 'rgba(90,60,35,0.07)';
      ag.fillRect(0, y, S, 2);
      bg.fillStyle = y % 12 === 0 ? '#a2a2a2' : '#666666';
      bg.fillRect(0, y, S, 2);
    }
    // 다중 기하학 보더 + 중앙 마름모 메달리온
    ag.strokeStyle = '#c8603c'; ag.lineWidth = 22; ag.strokeRect(24, 24, S - 48, S - 48);
    ag.strokeStyle = '#2c8492'; ag.lineWidth = 12; ag.strokeRect(54, 54, S - 108, S - 108);
    ag.strokeStyle = '#e4af47'; ag.lineWidth = 8; ag.strokeRect(76, 76, S - 152, S - 152);
    // 마름모 문양
    ag.fillStyle = 'rgba(44,132,146,0.22)';
    ag.beginPath(); ag.moveTo(S / 2, 118); ag.lineTo(S - 118, S / 2); ag.lineTo(S / 2, S - 118); ag.lineTo(118, S / 2); ag.closePath(); ag.fill();
    ag.strokeStyle = '#c8603c'; ag.lineWidth = 10; ag.stroke();
    ag.fillStyle = '#e4af47';
    ag.beginPath(); ag.moveTo(S / 2, 195); ag.lineTo(S - 195, S / 2); ag.lineTo(S / 2, S - 195); ag.lineTo(195, S / 2); ag.closePath(); ag.fill();
    bumpScale = 0.028;
  } else if (kind === 'books') {
    // 라운지 책장용 컬러풀한 책등 텍스처
    ag.fillStyle = '#6e4c32'; ag.fillRect(0, 0, S, S);
    const pal = ['#d96b52', '#4f8a7a', '#e8b954', '#5c78a8', '#c9889e', '#8f725c', '#e6dfd1'];
    const shelves = 4, sh = S / shelves;
    for (let s = 0; s < shelves; s++) {
      const y0 = s * sh;
      ag.fillStyle = '#4e3422'; ag.fillRect(0, y0, S, sh - 12);
      let x = 14;
      while (x < S - 28) {
        const bw = 18 + Math.floor(r() * 20);
        const bh = sh * (0.58 + r() * 0.26);
        if (r() > 0.14) {
          ag.fillStyle = pal[Math.floor(r() * pal.length)];
          ag.fillRect(x, y0 + sh - 14 - bh, bw - 2, bh);
          ag.fillStyle = 'rgba(255,255,255,0.35)';
          ag.fillRect(x + 3, y0 + sh - 14 - bh + 10, bw - 8, 4);
          bg.fillStyle = '#b8b8b8'; bg.fillRect(x, y0 + sh - 14 - bh, bw - 2, bh);
        }
        x += bw;
      }
      // 선반 판자
      ag.fillStyle = '#9c6c46'; ag.fillRect(0, y0 + sh - 14, S, 14);
      bg.fillStyle = '#e0e0e0'; bg.fillRect(0, y0 + sh - 14, S, 14);
    }
    bumpScale = 0.03;
  }

  const map = K.tex(ac);
  const bump = K.tex(bc);
  bump.colorSpace = THREE.NoColorSpace;
  map.anisotropy = Math.min(8, maxAniso);
  bump.anisotropy = Math.min(8, maxAniso);
  if (repeat > 1) {
    map.wrapS = map.wrapT = bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeat, repeat);
    bump.repeat.set(repeat, repeat);
  }
  return { map, bump, bumpScale, hasAlpha };
}

// ================================================================ 3. 원경 지면(farGround) 512px 반복 텍스처
export function makeFarGroundTexture(K, themeId, maxAniso = 8) {
  const S = 512;
  const [c, g] = makeCanvas(S);
  const r = rng(hashId('far_' + themeId, 55));
  g.fillStyle = '#f5f5f5'; g.fillRect(0, 0, S, S);
  if (themeId === 'desert') {
    for (let y = 0; y < S; y += 16) {
      g.strokeStyle = 'rgba(155,112,56,0.12)'; g.lineWidth = 6;
      g.beginPath();
      for (let x = 0; x <= S; x += 32) {
        const wy = y + Math.sin(x * 0.025 + y * 0.04) * 8;
        if (x === 0) g.moveTo(x, wy); else g.lineTo(x, wy);
      }
      g.stroke();
    }
  } else if (themeId === 'snow') {
    for (let i = 0; i < 60; i++) {
      const x = r() * S, y = r() * S, rad = 28 + r() * 70;
      g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(165,196,228,0.12)';
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
  } else if (themeId === 'studio') {
    for (let i = 0; i < 600; i++) {
      g.fillStyle = r() > 0.5 ? 'rgba(255,252,246,0.16)' : 'rgba(180,162,140,0.06)';
      g.fillRect(r() * S, r() * S, 4, 4);
    }
  } else {
    for (let i = 0; i < 90; i++) {
      const x = r() * S, y = r() * S, rad = 22 + r() * 68;
      g.fillStyle = r() > 0.5 ? 'rgba(255,255,245,0.1)' : 'rgba(25,40,25,0.09)';
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 650; i++) {
      g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(30,45,25,0.1)';
      g.fillRect(r() * S, r() * S, 3, 7);
    }
  }
  const t = K.tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(30, 30);
  t.anisotropy = Math.min(8, maxAniso);
  return t;
}
