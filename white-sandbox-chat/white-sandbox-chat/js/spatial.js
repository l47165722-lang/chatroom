// 공간 오디오 · 개인별 볼륨 믹서 (Web Audio)
// - 상대 목소리: MediaStreamSource → Gain(개인 볼륨 0~200%) → Panner(거리 감쇠 + 좌우) → Master → 스피커
// - 공간 오디오를 끄면 Panner 를 건너뛰어요. 화면 공유 소리는 항상 공간 효과 없이 재생해요.
// - Chrome 은 원격 WebRTC 오디오를 Web Audio 로 받으려면 <audio> 요소가 재생 중이어야 해서, 요소는 음소거한 채 계속 재생해요.
// - AudioContext 를 만들 수 없는 브라우저는 <audio> 요소 볼륨(최대 100%)으로 폴백해요.
const setParam = (p, v, ctx) => { if (p?.setTargetAtTime && ctx) p.setTargetAtTime(v, ctx.currentTime, 0.05); else if (p) p.value = v; };

export class AudioMixer {
  constructor({ spatial = true } = {}) {
    this.ctx = null;
    this.master = null;
    this.failed = false;
    this.spatial = spatial;
    this.muted = false;
    this.sinkId = '';
    this.sources = new Map(); // key(uid:slot) -> { uid, slot, el, stream, src, gain, panner }
    this.vols = new Map(); // uid -> { v, m }
    this.hidden = new Set();
    this.listener = { x: 0, y: 1.2, z: 0, fx: 0, fz: -1 };
  }

  ensure() {
    if (this.ctx || this.failed) return this.ctx;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error('no AudioContext');
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.ctx.destination);
      if (this.sinkId) this.setSink(this.sinkId).catch(() => {});
    } catch {
      this.failed = true;
      this.ctx = null;
    }
    return this.ctx;
  }

  // 자동재생 정책: 사용자가 화면을 만질 때마다 호출돼요 (iOS Safari 포함)
  resume() {
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {});
    for (const s of this.sources.values()) if (s.el?.paused && s.el.srcObject) s.el.play().catch(() => {});
  }
  get running() { return this.ctx?.state === 'running'; }

  volumeOf(uid) {
    const v = this.vols.get(uid) || { v: 1, m: false };
    return this.hidden.has(uid) || v.m ? 0 : v.v;
  }

  attach(uid, slot, stream, el) {
    const key = uid + ':' + slot;
    this.detach(key);
    const s = { uid, slot, el, stream, src: null, gain: null, panner: null };
    this.sources.set(key, s);
    const ctx = this.ensure();
    if (ctx) {
      try {
        s.src = ctx.createMediaStreamSource(stream);
        s.gain = ctx.createGain();
        s.gain.gain.value = this.volumeOf(uid);
        if (slot === 'mic') {
          s.panner = ctx.createPanner();
          s.panner.panningModel = 'HRTF';
          s.panner.distanceModel = 'inverse';
          s.panner.refDistance = 2.2;
          s.panner.maxDistance = 40;
          s.panner.rolloffFactor = 1.1;
        }
        s.src.connect(s.gain);
        this.wire(s);
        el.muted = true; // 소리는 Web Audio 로만 내보내요
      } catch {
        s.src = null; s.gain = null; s.panner = null;
      }
    }
    if (!s.src) this.applyElement(s);
    el.play?.().catch(() => {});
    return s;
  }

  wire(s) {
    if (!s.gain) return;
    try { s.gain.disconnect(); } catch { /* 처음 연결 */ }
    try { s.panner?.disconnect(); } catch { /* 처음 연결 */ }
    if (s.panner && this.spatial) { s.gain.connect(s.panner); s.panner.connect(this.master); } else s.gain.connect(this.master);
  }

  applyElement(s) {
    if (!s.el) return;
    const v = this.volumeOf(s.uid);
    s.el.muted = this.muted || v <= 0;
    s.el.volume = Math.max(0, Math.min(1, v));
  }

  detach(key) {
    const s = this.sources.get(key);
    if (!s) return;
    this.sources.delete(key);
    for (const n of [s.src, s.gain, s.panner]) { try { n?.disconnect(); } catch { /* 이미 끊김 */ } }
  }
  detachUser(uid) { for (const k of [...this.sources.keys()]) if (k.startsWith(uid + ':')) this.detach(k); }

  setVolume(uid, v, m) {
    this.vols.set(uid, { v: Math.max(0, Math.min(2, Number(v) || 0)), m: !!m });
    this.refresh(uid);
  }
  setHidden(set) { this.hidden = new Set(set); for (const s of this.sources.values()) this.refresh(s.uid); }
  refresh(uid) {
    for (const s of this.sources.values()) {
      if (s.uid !== uid) continue;
      if (s.gain) setParam(s.gain.gain, this.volumeOf(uid), this.ctx); else this.applyElement(s);
    }
  }
  setMuted(m) {
    this.muted = !!m;
    if (this.master) setParam(this.master.gain, this.muted ? 0 : 1, this.ctx);
    for (const s of this.sources.values()) if (!s.gain) this.applyElement(s);
  }
  setSpatial(on) {
    this.spatial = !!on;
    for (const s of this.sources.values()) this.wire(s);
  }

  // 듣는 사람(나): 위치 + 바라보는 수평 방향
  setListener(x, y, z, fx, fz) {
    const ctx = this.ctx;
    if (!ctx || !this.spatial) return;
    const L = ctx.listener;
    if (L.positionX) {
      setParam(L.positionX, x, ctx); setParam(L.positionY, y, ctx); setParam(L.positionZ, z, ctx);
      setParam(L.forwardX, fx, ctx); setParam(L.forwardY, 0, ctx); setParam(L.forwardZ, fz, ctx);
      setParam(L.upX, 0, ctx); setParam(L.upY, 1, ctx); setParam(L.upZ, 0, ctx);
    } else {
      L.setPosition?.(x, y, z);
      L.setOrientation?.(fx, 0, fz, 0, 1, 0);
    }
  }
  setSourcePos(uid, x, y, z) {
    const s = this.sources.get(uid + ':mic');
    if (!s?.panner || !this.spatial) return;
    const p = s.panner;
    if (p.positionX) { setParam(p.positionX, x, this.ctx); setParam(p.positionY, y, this.ctx); setParam(p.positionZ, z, this.ctx); } else p.setPosition?.(x, y, z);
  }

  // 스피커 선택: AudioContext.setSinkId(크롬 110+) 또는 <audio>.setSinkId
  get canPickSpeaker() {
    return typeof (window.AudioContext && AudioContext.prototype.setSinkId) === 'function' || typeof HTMLMediaElement.prototype.setSinkId === 'function';
  }
  async setSink(id) {
    this.sinkId = id || '';
    let ok = false;
    if (this.ctx?.setSinkId) { try { await this.ctx.setSinkId(this.sinkId); ok = true; } catch { ok = false; } }
    for (const s of this.sources.values()) {
      if (!s.gain && s.el?.setSinkId) { try { await s.el.setSinkId(this.sinkId); ok = true; } catch { /* 지원 안 함 */ } }
    }
    return ok || !this.sinkId;
  }

  close() {
    for (const k of [...this.sources.keys()]) this.detach(k);
    try { this.master?.disconnect(); } catch { /* noop */ }
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.master = null;
  }
}
