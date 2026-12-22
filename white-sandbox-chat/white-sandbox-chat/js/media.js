// 미디어 장치 · 마이크 파이프라인(노이즈 게이트 + 말하기 감지) · 카메라 · TURN 자격 증명
// - 마이크: 원본 → (Web Audio) 게이트 → 전송용 트랙. Web Audio 를 못 쓰면 원본 트랙을 그대로 보내요(폴백).
// - 카메라: 320~480 × 240~360, 15~24fps, 전면 카메라. 영상 전송과 모션 트래킹이 같은 스트림을 함께 써요(참조 카운트).
import { ICE_SERVERS, TURN_CREDENTIAL_URL } from './firebase-config.js';
import { tr } from './i18n.js';

export const hasMedia = () => !!navigator.mediaDevices?.getUserMedia;
export const canShareScreen = () => !!navigator.mediaDevices?.getDisplayMedia && !/iPhone|iPad|iPod/i.test(navigator.userAgent);

export async function listDevices() {
  const out = { mics: [], cams: [], spks: [] };
  try {
    for (const d of await navigator.mediaDevices.enumerateDevices()) {
      const item = { id: d.deviceId, label: d.label || '' };
      if (d.kind === 'audioinput') out.mics.push(item);
      else if (d.kind === 'videoinput') out.cams.push(item);
      else if (d.kind === 'audiooutput') out.spks.push(item);
    }
  } catch { /* 권한 전이거나 지원 안 함 */ }
  return out;
}

export function micErrorText(e) {
  if (e?.name === 'NotAllowedError') return tr('브라우저 주소창의 자물쇠 아이콘에서 권한을 허용해 주세요');
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return tr('장치를 찾을 수 없어요 (설정에서 다른 장치를 골라 보세요)');
  if (e?.name === 'NotReadableError') return tr('다른 앱이 장치를 사용 중이에요');
  if (e?.name === 'SecurityError') return tr('HTTPS 주소에서만 사용할 수 있어요');
  return e?.message || String(e);
}

// ---------------------------------------------------------------- 마이크
const SPEAK_HOLD_MS = 350;
const GATE_HOLD_MS = 260;

export class MicPipeline {
  constructor({ deviceId = '', gate = 0.035, gateOn = true } = {}) {
    this.deviceId = deviceId;
    this.gate = gate;
    this.gateOn = gateOn;
    this.raw = null; // getUserMedia 원본
    this.ctx = null;
    this.out = null; // 전송용 트랙
    this.level = 0;
    this.speaking = false;
    this.stopped = false;
  }

  async start() {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (this.deviceId) audio.deviceId = { exact: this.deviceId };
    let raw;
    try { raw = await navigator.mediaDevices.getUserMedia({ audio }); } catch (e) {
      if (!this.deviceId || e?.name !== 'OverconstrainedError') throw e;
      delete audio.deviceId; // 저장한 장치가 사라졌으면 기본 장치로
      raw = await navigator.mediaDevices.getUserMedia({ audio });
    }
    if (this.stopped) { raw.getTracks().forEach((t) => t.stop()); return null; }
    this.raw = raw;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.ctx.resume?.().catch(() => {});
      const src = this.ctx.createMediaStreamSource(raw);
      this.an = this.ctx.createAnalyser();
      this.an.fftSize = 512;
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.gateOn ? 0 : 1;
      const dest = this.ctx.createMediaStreamDestination();
      src.connect(this.an);
      src.connect(this.gain);
      this.gain.connect(dest);
      this.out = dest.stream.getAudioTracks()[0];
    } catch {
      // Web Audio 를 못 쓰면 게이트 없이 원본을 보내요
      this.ctx?.close().catch(() => {});
      this.ctx = null; this.an = null; this.gain = null;
      this.out = raw.getAudioTracks()[0];
    }
    const buf = this.an ? new Float32Array(this.an.fftSize) : null;
    let lastLoud = 0, open = !this.gateOn;
    this.meterT = setInterval(() => {
      if (!this.an) return;
      this.an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      this.level = rms;
      if (rms > this.gate) lastLoud = now;
      this.speaking = now - lastLoud < SPEAK_HOLD_MS;
      const want = !this.gateOn || now - lastLoud < GATE_HOLD_MS;
      if (want !== open && this.gain) {
        open = want;
        this.gain.gain.setTargetAtTime(want ? 1 : 0, this.ctx.currentTime, want ? 0.008 : 0.06);
      }
    }, 30);
    return this.out;
  }

  get track() { return this.out; }
  get label() { return this.raw?.getAudioTracks()[0]?.label || ''; }
  get settingsDeviceId() { return this.raw?.getAudioTracks()[0]?.getSettings?.().deviceId || ''; }
  setGate(v, on = this.gateOn) {
    this.gate = Math.max(0.001, Math.min(0.2, Number(v) || 0.035));
    this.gateOn = !!on;
    if (!this.gateOn && this.gain) this.gain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.01);
  }
  stop() {
    this.stopped = true;
    clearInterval(this.meterT);
    this.raw?.getTracks().forEach((t) => t.stop());
    if (this.out && this.out.readyState !== 'ended') this.out.stop();
    this.ctx?.close().catch(() => {});
    this.raw = null; this.out = null; this.ctx = null; this.an = null; this.gain = null;
    this.speaking = false; this.level = 0;
  }
}

// ---------------------------------------------------------------- 카메라 (영상 전송 · 트래킹 공용)
// 휴대폰은 화면에 작게 보이는 데다 영상 인코딩 · 트래킹까지 함께 해서 더 가볍게 찍어요
const phone = matchMedia('(pointer: coarse)').matches;
export const CAM_CONSTRAINTS = {
  width: { ideal: phone ? 320 : 480, max: 480 }, height: { ideal: phone ? 240 : 360, max: 360 },
  frameRate: { ideal: phone ? 15 : 20, max: 24 },
};

export class CameraSource {
  constructor() {
    this.stream = null;
    this.users = new Set(); // 'send' | 'track' | 'preview'
    this.deviceId = '';
    this.pending = null;
    this.video = document.createElement('video'); // 얼굴 평면 · 트래킹 입력
    Object.assign(this.video, { muted: true, playsInline: true, autoplay: true });
    this.video.setAttribute('playsinline', '');
    this.onChange = null;
  }
  get track() { return this.stream?.getVideoTracks()[0] || null; }
  get active() { return !!this.track && this.track.readyState === 'live'; }

  async acquire(user, deviceId = this.deviceId) {
    if (!hasMedia()) throw new Error(tr('이 브라우저는 카메라를 지원하지 않아요 (HTTPS 필요)'));
    this.users.add(user);
    if (this.active && deviceId === this.deviceId) return this.stream;
    if (this.pending) return this.pending;
    this.pending = (async () => {
      const video = { ...CAM_CONSTRAINTS };
      if (deviceId) video.deviceId = { exact: deviceId }; else video.facingMode = 'user';
      let s;
      try { s = await navigator.mediaDevices.getUserMedia({ video }); } catch (e) {
        if (!deviceId || e?.name !== 'OverconstrainedError') throw e;
        delete video.deviceId; video.facingMode = 'user';
        s = await navigator.mediaDevices.getUserMedia({ video });
      }
      if (!this.users.size) { s.getTracks().forEach((t) => t.stop()); return null; } // 기다리는 동안 모두 해제됨
      const old = this.stream;
      this.stream = s;
      this.deviceId = deviceId;
      const t = s.getVideoTracks()[0];
      t.contentHint = 'motion';
      t.onended = () => { if (this.stream === s) this.releaseAll(); };
      this.video.srcObject = s;
      this.video.play().catch(() => {});
      old?.getTracks().forEach((x) => x.stop());
      this.onChange?.(this.track);
      return s;
    })();
    try { return await this.pending; } catch (e) { this.users.delete(user); throw e; } finally { this.pending = null; }
  }
  async switchDevice(deviceId) {
    this.deviceId = deviceId;
    if (!this.users.size) return;
    const user = [...this.users][0];
    this.stopTracks();
    await this.acquire(user, deviceId);
  }
  release(user) {
    this.users.delete(user);
    if (!this.users.size) this.stopTracks();
  }
  releaseAll() { this.users.clear(); this.stopTracks(); }
  stopTracks() {
    const had = !!this.stream;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    if (had) this.onChange?.(null);
  }
}

// ---------------------------------------------------------------- ICE (STUN/TURN)
// TURN 자격 증명은 코드에 넣지 않아요. TURN_CREDENTIAL_URL(직접 운영하는 서버리스 함수 등)이 있으면
// Firebase ID 토큰으로 짧게 유효한 자격 증명을 받아 와요. 형식: { iceServers: [{ urls, username, credential }] }
export async function resolveIceServers(user) {
  const base = ICE_SERVERS.map((s) => ({ ...s }));
  if (!TURN_CREDENTIAL_URL) return base;
  try {
    const url = new URL(TURN_CREDENTIAL_URL, location.href);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') throw new Error('https only');
    const token = await user?.getIdToken?.();
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(url, { headers: token ? { Authorization: 'Bearer ' + token } : {}, signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const extra = (Array.isArray(j?.iceServers) ? j.iceServers : []).filter((s) => {
      const urls = [].concat(s?.urls || []);
      return urls.length && urls.every((u) => typeof u === 'string' && /^(stun|turn|turns):[^\s]{1,200}$/.test(u))
        && (s.username === undefined || typeof s.username === 'string') && (s.credential === undefined || typeof s.credential === 'string');
    }).slice(0, 4).map((s) => ({ urls: s.urls, username: s.username, credential: s.credential }));
    return base.concat(extra);
  } catch (e) {
    console.warn('[turn] 자격 증명을 받지 못했어요 → STUN 만 사용', e?.message || e);
    return base;
  }
}
export const hasTurn = (servers) => servers.some((s) => [].concat(s.urls || []).some((u) => /^turns?:/.test(u)));
