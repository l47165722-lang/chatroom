// 개인 프리셋 (최대 5개, localStorage): 외형 · 상태 배지 · 시점 감도 · 트래킹 · 공간 오디오 · 그래픽
// 불러올 때도 값마다 다시 검증해요 (직접 고친 localStorage 값이 앱을 깨뜨리지 않게)
import { loadRaw, saveRaw, CAM_RANGE } from './settings.js';
import { cleanStatus } from './emotes.js';
import { tr } from './i18n.js';

export const MAX_PRESETS = 5;
const KEY = 'presets.v1';
const COLOR = /^#[0-9a-fA-F]{6}$/;
const EARS = /^(none|cat|bunny|bear|mouse|fox)$/;
const ACC = /^(none|ribbon|beanie|sprout|flower|cap)$/;
const MODEL = /^[a-z0-9-]{1,24}$/;
const num = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };

function clean(p) {
  if (!p || typeof p !== 'object') return null;
  const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!name) return null;
  const out = { name, at: Number(p.at) || Date.now() };
  const a = p.look;
  if (a && COLOR.test(a.color) && EARS.test(a.ears) && ACC.test(a.acc) && MODEL.test(a.model || 'mini')) {
    out.look = { color: a.color, ears: a.ears, acc: a.acc, model: a.model || 'mini' };
    if (a.mf === 'glb' || a.mf === 'vrm') out.look.mf = a.mf;
  }
  if (typeof p.status === 'string') out.status = cleanStatus(p.status);
  if (p.cam && typeof p.cam === 'object') {
    out.cam = { rotate: num(p.cam.rotate, ...CAM_RANGE.rotate, 1), zoom: num(p.cam.zoom, ...CAM_RANGE.zoom, 1), invertY: !!p.cam.invertY };
  }
  if (p.track && typeof p.track === 'object') {
    out.track = { face: p.track.face !== false, body: p.track.body !== false, hands: !!p.track.hands, fps: [12, 15, 20].includes(p.track.fps) ? p.track.fps : 15 };
  }
  if (typeof p.spatial === 'boolean') out.spatial = p.spatial;
  if (p.gfx && typeof p.gfx === 'object' && ['high', 'medium', 'low', 'custom'].includes(p.gfx.preset)) {
    out.gfx = { preset: p.gfx.preset, shadows: !!p.gfx.shadows, dpr: ['1', '1.5', 'auto'].includes(p.gfx.dpr) ? p.gfx.dpr : 'auto', aa: !!p.gfx.aa, effects: !!p.gfx.effects };
  }
  return out;
}

export function listPresets() {
  const s = loadRaw(KEY);
  return Array.isArray(s) ? s.map(clean).filter(Boolean).slice(0, MAX_PRESETS) : [];
}
export function savePreset(p) {
  const c = clean({ ...p, at: Date.now() });
  if (!c) throw new Error(tr('프리셋 이름을 입력해 주세요'));
  const list = listPresets();
  const i = list.findIndex((x) => x.name === c.name);
  if (i >= 0) list[i] = c;
  else {
    if (list.length >= MAX_PRESETS) throw new Error(tr`프리셋은 최대 ${MAX_PRESETS}개까지 저장할 수 있어요`);
    list.push(c);
  }
  saveRaw(KEY, list);
  return c;
}
export function removePreset(name) {
  saveRaw(KEY, listPresets().filter((x) => x.name !== name));
}
