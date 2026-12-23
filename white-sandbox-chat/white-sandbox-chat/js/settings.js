// 개인 설정: localStorage 에 자동 저장 (저장 불가 환경이면 기본값으로 동작)
// 기존 사용자 설정이 유지되도록 키 접두사(whiteSandbox.)는 그대로 둬요.
const NS = 'whiteSandbox.';
const KEY = NS + 'camera.v1';
export const CAM_DEFAULTS = { rotate: 1, zoom: 1, invertY: false };
export const CAM_RANGE = { rotate: [0.2, 2.5], zoom: [0.3, 2.5] };

const clamp = (v, [a, b]) => Math.max(a, Math.min(b, v));
const num = (v, d, range) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, range) : d; };

function read(key) {
  try { return JSON.parse(localStorage.getItem(NS + key) || 'null'); } catch { return null; }
}
function write(key, value) {
  try { localStorage.setItem(NS + key, JSON.stringify(value)); } catch { /* 저장 불가 환경(사생활 보호 모드 등)은 무시 */ }
}

export function loadCamSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      rotate: clamp(Number(s.rotate) || CAM_DEFAULTS.rotate, CAM_RANGE.rotate),
      zoom: clamp(Number(s.zoom) || CAM_DEFAULTS.zoom, CAM_RANGE.zoom),
      invertY: !!s.invertY,
    };
  } catch {
    return { ...CAM_DEFAULTS };
  }
}

export function saveCamSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 저장 불가 환경(사생활 보호 모드 등)은 무시 */ }
}

// ---------------------------------------------------------------- 오디오 · 비디오
const devId = (v) => (typeof v === 'string' && v.length <= 256 ? v : '');
export const AV_DEFAULTS = {
  micId: '', camId: '', spkId: '',
  gate: 0.035, // 말하기 감지 · 노이즈 게이트 임계값 (RMS). 0 이면 게이트 끔
  gateOn: true,
  spatial: true, // 공간 오디오
  mirror: true, // 내 얼굴 화면 좌우 반전
  showFaces: true, // 다른 사람 얼굴 화면 보기
  relayOnly: false, // IP 보호: TURN 서버를 거쳐서만 연결 (TURN 설정 시)
};
export function loadAV() {
  const s = read('av.v1') || {};
  return {
    micId: devId(s.micId), camId: devId(s.camId), spkId: devId(s.spkId),
    gate: num(s.gate, AV_DEFAULTS.gate, [0, 0.2]),
    gateOn: s.gateOn !== false,
    spatial: s.spatial !== false,
    mirror: s.mirror !== false,
    showFaces: s.showFaces !== false,
    relayOnly: !!s.relayOnly,
  };
}
export const saveAV = (s) => write('av.v1', s);

// ---------------------------------------------------------------- 개인별 볼륨 · 음소거 (uid 기준)
const VOL_MAX_ENTRIES = 200;
export function loadVolumes() {
  const s = read('peers.v1');
  const out = {};
  if (s && typeof s === 'object') {
    for (const [uid, v] of Object.entries(s).slice(0, VOL_MAX_ENTRIES)) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !v || typeof v !== 'object') continue;
      out[uid] = { v: num(v.v, 1, [0, 2]), m: !!v.m };
    }
  }
  return out;
}
export function saveVolumes(map) {
  const entries = Object.entries(map).filter(([, v]) => v.v !== 1 || v.m).slice(-VOL_MAX_ENTRIES);
  write('peers.v1', Object.fromEntries(entries));
}

// ---------------------------------------------------------------- 내 화면에서 숨긴 사용자 (채팅 · 말풍선 · 목소리 · 얼굴)
export function loadHidden() {
  const s = read('hidden.v1');
  return new Set(Array.isArray(s) ? s.filter((u) => typeof u === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(u)).slice(-300) : []);
}
export const saveHidden = (set) => write('hidden.v1', [...set].slice(-300));

// ---------------------------------------------------------------- 채팅창 숨기기 (모바일)
export const loadChatHidden = () => read('chatHidden.v1') === true;
export const saveChatHidden = (on) => write('chatHidden.v1', !!on);

// ---------------------------------------------------------------- 상태 배지
export const loadStatus = () => { const s = read('status.v1'); return typeof s === 'string' ? s.slice(0, 16) : ''; };
export const saveStatus = (s) => write('status.v1', String(s || '').slice(0, 16));

// ---------------------------------------------------------------- 모션 트래킹
export const TRACK_DEFAULTS = { face: true, body: true, hands: false, fps: 15 };
export function loadTracking() {
  const s = read('tracking.v1') || {};
  return { face: s.face !== false, body: s.body !== false, hands: !!s.hands, fps: [12, 15, 20].includes(s.fps) ? s.fps : 15 };
}
export const saveTracking = (s) => write('tracking.v1', s);

// ---------------------------------------------------------------- 그래픽 품질
export const GFX_PRESETS = {
  high: { shadows: true, dpr: 'auto', aa: true, effects: true },
  medium: { shadows: true, dpr: '1.5', aa: true, effects: true },
  low: { shadows: false, dpr: '1', aa: false, effects: false },
};
const lowEnd = () => {
  try {
    const coarse = matchMedia('(pointer: coarse)').matches;
    const mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 8;
    return mem <= 2 || cores <= 2 ? 'low' : coarse || mem <= 4 ? 'medium' : 'high';
  } catch { return 'high'; }
};
export function loadGfx() {
  const s = read('gfx.v1');
  if (!s || typeof s !== 'object') return { preset: lowEnd(), ...GFX_PRESETS[lowEnd()] };
  const preset = ['high', 'medium', 'low', 'custom'].includes(s.preset) ? s.preset : 'high';
  return {
    preset,
    shadows: s.shadows !== false,
    dpr: ['1', '1.5', 'auto'].includes(s.dpr) ? s.dpr : 'auto',
    aa: s.aa !== false,
    effects: s.effects !== false,
  };
}
export const saveGfx = (s) => write('gfx.v1', s);
// world.applyGfx 에 넘길 값 (고해상도 그림자 맵 포함)
export function resolveGfx(g) {
  return { ...g, shadowSize: !g.shadows ? 512 : g.preset === 'high' ? 4096 : 2048 };
}

// ---------------------------------------------------------------- 블록 슬롯 (방장 전용 로컬 저장, 최대 3개)
export const BLOCK_SLOTS = 3;
export function loadBlockSlots() {
  const s = read('blockSlots.v1');
  const out = Array.from({ length: BLOCK_SLOTS }, () => null);
  if (Array.isArray(s)) s.slice(0, BLOCK_SLOTS).forEach((x, i) => { if (x && typeof x === 'object' && Array.isArray(x.blocks)) out[i] = x; });
  return out;
}
export const saveBlockSlots = (slots) => write('blockSlots.v1', slots.slice(0, BLOCK_SLOTS));

// ---------------------------------------------------------------- 프리셋 (presets.js 에서 사용)
export const loadRaw = read;
export const saveRaw = write;
