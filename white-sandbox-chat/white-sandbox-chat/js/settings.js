// 카메라(마우스 감도) 설정: localStorage 에 자동 저장
const KEY = 'whiteSandbox.camera.v1';
export const CAM_DEFAULTS = { rotate: 1, zoom: 1, invertY: false };
export const CAM_RANGE = { rotate: [0.2, 2.5], zoom: [0.3, 2.5] };

const clamp = (v, [a, b]) => Math.max(a, Math.min(b, v));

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
