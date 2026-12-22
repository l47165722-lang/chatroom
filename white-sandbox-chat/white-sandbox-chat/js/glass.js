// 리퀴드 글래스: [data-lens] 요소의 가장자리에서 뒤 화면이 휘어 보이게 해요
// - 굴절은 backdrop-filter 에 SVG 필터를 쓸 수 있는 PC 크롬 계열에서만 켜요. 사파리 · 파이어폭스 · 휴대폰은 CSS 의 흐림 + 테두리 빛만 써요
// - 요소 크기마다 '어느 방향으로 얼마나 휠지' 를 담은 그림(변위 맵)을 한 번 만들어 두고, 크기가 바뀔 때만 다시 그려요
const BEZEL = 20; // 휘어지는 가장자리 폭(px)
const BEND = 54; // 최대 휘어짐
const NS = 'http://www.w3.org/2000/svg';

const canLens = () => !!navigator.userAgentData?.brands?.some((b) => b.brand === 'Chromium')
  && matchMedia('(pointer: fine)').matches
  && !matchMedia('(prefers-reduced-transparency: reduce)').matches;

// 둥근 사각형 안쪽 거리로 렌즈 모양을 만들어요. R · G = 가로 · 세로로 읽어 올 위치 (128 = 그대로)
function lensMap(w, h, radius) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  const r = Math.min(radius, w / 2, h / 2), bezel = Math.min(BEZEL, w / 2, h / 2);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
      let nx, ny, depth; // 바깥 방향, 가장자리에서 들어온 깊이
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = qx / l; ny = qy / l; depth = r - l; }
      else if (qx > qy) { nx = 1; ny = 0; depth = r - qx; } else { nx = 0; ny = 1; depth = r - qy; }
      const t = Math.max(0, Math.min(1, 1 - depth / bezel));
      const k = 1 - Math.sqrt(1 - t * t); // 볼록한 유리 가장자리
      d[i] = 128 - Math.sign(px) * nx * k * 127; // 안쪽을 당겨 와요 (요소 밖의 화면은 읽을 수 없어요)
      d[i + 1] = 128 - Math.sign(py) * ny * k * 127;
      d[i + 2] = 128; d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

const node = (name, attrs, parent) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.append(e);
  return e;
};

if (canLens()) {
  const svg = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }, document.body);
  const made = new Map(); // 요소 → { filter, size }
  const paint = (el) => {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (!w || !h) return;
    let m = made.get(el);
    if (!m) { m = { id: `lens-${made.size}`, size: '' }; made.set(el, m); }
    const size = `${w}x${h}`;
    if (m.size === size) return;
    m.size = size;
    m.filter?.remove();
    const box = { x: 0, y: 0, width: w, height: h };
    const f = m.filter = node('filter', { id: m.id, ...box, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' }, svg);
    node('feImage', { ...box, href: lensMap(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0), preserveAspectRatio: 'none', result: 'map' }, f);
    node('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 2.2, result: 'soft' }, f);
    node('feDisplacementMap', { in: 'soft', in2: 'map', scale: BEND, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }, f);
    node('feColorMatrix', { in: 'bent', type: 'saturate', values: 1.5 }, f);
    el.style.backdropFilter = `url(#${m.id})`;
  };
  const ro = new ResizeObserver((list) => list.forEach((x) => paint(x.target)));
  document.querySelectorAll('[data-lens]').forEach((el) => ro.observe(el));
}

// 기기가 버거워하면 뒤 화면을 비추는 효과만 끄고, 모양과 테두리 빛은 남겨요
export const setGlassLite = (on) => document.documentElement.classList.toggle('glass-lite', !!on);
