// WebRTC 보이스 · 영상 · 화면 공유 · 포즈 데이터 (풀 메시) — 시그널링은 Firebase Realtime Database 사용
// - 참여자 쌍마다 RTCPeerConnection 1개. uid가 작은 쪽이 offer를 보냄
// - 트랜시버 4개를 처음부터 sendrecv 로 협상: [0] 마이크 · [1] 카메라 · [2] 화면 영상 · [3] 화면 소리
//   → 켜고 끄기는 replaceTrack 만으로 (재협상 없음). 예전 클라이언트(오디오 1개)와도 [0] 으로 호환돼요.
// - DataChannel 'pose' (순서 없음 · 재전송 없음): 모션 트래킹 관절 값 (72바이트 고정, 받는 쪽에서 검증)
// - 상대 소리는 AudioMixer(공간 오디오 · 개인 볼륨)를 거쳐 재생돼요.
import { ref, push, remove, onChildAdded } from './firebase.js';
import { MicPipeline } from './media.js';
import { tr } from './i18n.js';

// 연결을 '죽었다'고 보고 새로 맺기까지 기다리는 시간. 너무 짧으면 일시적인 끊김마다 연결이 갈아엎어져 소리가 끊겨요.
const DISCONNECT_GRACE_MS = 10000;
const CONNECT_TIMEOUT_MS = { initiator: 12000, answerer: 16000 };
const YOUNG_PEER_MS = 3000; // 방금 만든 연결은 참여자 목록이 늦게 갱신돼도 지우지 않아요
const RQ_SKIP_MS = 20000; // 막 연결된 상대가 보낸 오래된 재연결 요청은 무시
const MAX_RETRIES = 6; // 도달 불가 상대에 대한 무한 시그널링 방지
const BACKOFF_MS = [0, 4000, 8000, 16000, 30000, 30000];

export const SLOTS = ['mic', 'cam', 'scr', 'scra'];
const KINDS = ['audio', 'video', 'video', 'audio'];
const POSE_MAX_BYTES = 256;
const POSE_MAX_PER_SEC = 40; // 받는 쪽 속도 제한 (넘치면 버려요)

export class Voice {
  constructor({ db, code, uid, iceServers, relayOnly = false, turn = false, mixer, onError, onMedia, onPose }) {
    this.db = db;
    this.code = code;
    this.uid = uid;
    this.iceServers = iceServers;
    this.relayOnly = !!relayOnly && turn;
    this.turn = !!turn;
    this.mixer = mixer;
    this.onError = onError;
    this.onMedia = onMedia; // (uid, slot, <video>|null)
    this.onPose = onPose; // (uid, ArrayBuffer)
    this.peers = new Map(); // uid -> {pc, sid, initiator, pending:[], senders:[], els:{}, dc}
    this.micOn = false;
    this.mic = null; // MicPipeline
    this.micOpts = { deviceId: '', gate: 0.035, gateOn: true };
    this.local = [null, null, null, null]; // 슬롯별 보낼 트랙 (마이크는 track() 로)
    this.speakerMuted = false;
    this.stopped = false;
    this.chain = Promise.resolve();
    this.unsub = null;
    this.members = new Set();
    // 브라우저 자동재생 정책으로 상대 소리가 막혔을 때, 사용자가 화면을 만지는 순간/주기적으로 다시 재생
    this.kick = () => this.resumeAudio();
    for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, this.kick, true);
    this.audioT = setInterval(() => this.resumeAudio(), 1500);
    this.sessions = {}; // uid -> 입장 세션 표식(joinedAt). 상대가 나갔다 오면 값이 달라져요
    this.seen = new Map(); // uid -> 처음 목록에서 본 시각
    this.retryState = new Map(); // uid -> { attempts, nextAt }
    this.rqState = new Map(); // uid -> { attempts, nextAt }
    this.early = new Map(); // 'uid|sid' -> offer 보다 먼저 도착한 ICE 후보
    this.earlyTimers = new Map(); // 'uid|sid' -> timeout id
    this.tuned = new Map(); // 'uid|slot' -> 마지막으로 적용한 인코딩 설정
    this.monT = setInterval(() => this.monitor(), 1000);
    this._statsFn = () => this.stats().then((r) => { console.log(JSON.stringify(r, null, 2)); return r; });
    window.voiceStats = this._statsFn;
  }

  get speaking() { return !!(this.micOn && this.mic?.speaking); }
  get level() { return this.mic?.level || 0; }

  // 콘솔에서 voiceStats() 로 연결/재생/수신 상태를 확인할 수 있어요 (문제 진단용)
  async stats() {
    const out = { 내마이크: this.micOn, 카메라: !!this.local[1], 화면공유: !!this.local[2], 스피커음소거: this.speakerMuted, IP보호: this.relayOnly, 상대: {} };
    for (const [id, p] of [...this.peers.entries()]) {
      const o = { 연결: p.pc.connectionState, ice: p.pc.iceConnectionState, 데이터채널: p.dc?.readyState || '-', 재생: Object.fromEntries(Object.entries(p.els).map(([k, el]) => [k, el ? (el.paused ? '일시정지' : '재생') : '-'])) };
      try {
        (await p.pc.getStats()).forEach((r) => {
          if (r.type === 'inbound-rtp') o[`받음_${r.kind}`] = (o[`받음_${r.kind}`] || 0) + (r.bytesReceived || 0);
          if (r.type === 'outbound-rtp') o[`보냄_${r.kind}`] = (o[`보냄_${r.kind}`] || 0) + (r.bytesSent || 0);
          if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') o.경로 = r.currentRoundTripTime != null ? `${Math.round(r.currentRoundTripTime * 1000)}ms` : 'ok';
        });
      } catch { /* 피어가 닫힌 경우 무시 */ }
      out.상대[id.slice(0, 6)] = o;
    }
    return out;
  }

  playEl(el) {
    return el.play().then(() => { this.blockedNotified = false; }).catch((e) => {
      if (e?.name === 'NotAllowedError' && !this.blockedNotified) {
        this.blockedNotified = true;
        this.onError?.(tr('브라우저가 상대 소리를 막고 있어요. 화면을 한 번 클릭하면 들려요'));
      }
    });
  }

  resumeAudio() {
    if (this.stopped) return;
    this.mixer?.resume();
    if (this.speakerMuted) return;
    for (const p of this.peers.values()) {
      for (const slot of ['mic', 'scra']) { const el = p.els[slot]; if (el?.srcObject && el.paused) this.playEl(el); }
    }
  }

  inbox() { return ref(this.db, `signal/${this.code}/${this.uid}`); }

  async init() {
    await remove(this.inbox()).catch(() => {}); // 이전 세션의 오래된 신호 정리
    if (this.stopped) return;
    this.unsub = onChildAdded(this.inbox(), (s) => {
      if (this.stopped) return;
      const msg = s.val();
      remove(s.ref).catch(() => {});
      this.chain = this.chain.then(() => this.handle(msg)).catch((e) => console.warn('signal', e));
    });
  }

  send(to, type, data, sid) {
    if (this.stopped) return Promise.resolve();
    return push(ref(this.db, `signal/${this.code}/${to}`), { f: this.uid, t: type, d: JSON.stringify(data), s: sid })
      .catch((e) => console.warn('signal send', e.message));
  }

  // 참여자 목록이 바뀔 때마다 호출. sessions: {uid: joinedAt} — 값이 바뀌면 "나갔다 다시 온 사람"이라 연결을 새로 맺어요
  sync(uids, sessions = {}) {
    if (this.stopped) return;
    this.members = new Set(uids);
    this.sessions = sessions;
    const now = performance.now();
    for (const id of uids) if (!this.seen.has(id)) this.seen.set(id, now);
    for (const id of [...this.seen.keys()]) {
      if (!this.members.has(id)) {
        this.seen.delete(id);
        this.retryState.delete(id);
        this.rqState.delete(id);
      }
    }
    for (const id of uids) {
      const p = this.peers.get(id);
      if (id !== this.uid && p && sessions[id] !== undefined && p.session !== sessions[id]) {
        // 나갔다 다시 온 사람이면 새로 맺고, offer 가 목록 갱신보다 먼저 온 경우(방금 만든 연결)에는 그대로 써요
        if (p.session !== undefined && performance.now() - p.born > YOUNG_PEER_MS) {
          this.retryState.delete(id);
          this.rqState.delete(id);
          this.closePeer(id);
        } else p.session = sessions[id];
      }
    }
    for (const id of uids) {
      if (id === this.uid || this.peers.has(id)) continue;
      if (this.uid < id && (this.retryState.get(id)?.attempts || 0) < MAX_RETRIES) this.createPeer(id, true);
    }
    for (const id of [...this.peers.keys()]) {
      const p = this.peers.get(id);
      if (!this.members.has(id) && performance.now() - p.born > YOUNG_PEER_MS) this.closePeer(id);
    }
  }

  // 1초마다 연결 상태를 점검: 죽었거나 오래 연결 안 된 상대는 백오프를 두고 새로 맺음 (무한 재시도 방지)
  monitor() {
    if (this.stopped) return;
    const now = performance.now();
    for (const id of this.members) {
      if (id === this.uid) continue;
      const p = this.peers.get(id);
      const initiator = this.uid < id;
      const st = p?.pc.connectionState;
      const age = p ? now - p.stateAt : Infinity;
      const bad = !p || st === 'failed' || st === 'closed' || (st === 'disconnected' && age > DISCONNECT_GRACE_MS)
        || ((st === 'new' || st === 'connecting') && age > (initiator ? CONNECT_TIMEOUT_MS.initiator : CONNECT_TIMEOUT_MS.answerer));
      if (!bad) continue;
      if (initiator) {
        const rs = this.retryState.get(id) || { attempts: 0, nextAt: 0 };
        if (rs.attempts >= MAX_RETRIES) { this.warnUnreachable(); continue; }
        if (now < rs.nextAt) continue;
        const attempts = rs.attempts + 1;
        const delay = BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length - 1)];
        this.retryState.set(id, { attempts, nextAt: now + delay });
        if (attempts >= 4) this.warnUnreachable();
        this.createPeer(id, true).retries = attempts;
      } else if (p || now - (this.seen.get(id) || now) > 1500) {
        const rq = this.rqState.get(id) || { attempts: 0, nextAt: 0 };
        if (rq.attempts >= MAX_RETRIES || now < rq.nextAt) continue;
        const attempts = rq.attempts + 1;
        const delay = BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length - 1)] || 4000;
        this.rqState.set(id, { attempts, nextAt: now + delay });
        // 내가 offer 를 보내는 쪽이 아니면, 상대에게 새 연결을 요청
        this.send(id, 'rq', null, 'rq');
      }
    }
  }

  createPeer(id, initiator, sid = Math.random().toString(36).slice(2, 10)) {
    this.closePeer(id);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers, iceCandidatePoolSize: 2, iceTransportPolicy: this.relayOnly ? 'relay' : 'all' });
    const peer = { pc, sid, initiator, pending: [], senders: [null, null, null, null], els: {}, dc: null, poseN: 0, poseAt: 0, retries: 0, session: this.sessions?.[id], born: performance.now(), stateAt: performance.now() };
    this.peers.set(id, peer);

    if (initiator) {
      KINDS.forEach((kind, i) => {
        const tr = pc.addTransceiver(kind, { direction: 'sendrecv' });
        peer.senders[i] = tr.sender;
        const t = this.trackFor(i);
        if (t) tr.sender.replaceTrack(t).catch(() => {});
      });
      try { this.setupDc(id, peer, pc.createDataChannel('pose', { ordered: false, maxRetransmits: 0 })); } catch { /* DataChannel 미지원: 트래킹 동기화만 빠져요 */ }
    }
    pc.ondatachannel = (e) => {
      if (this.stopped || this.peers.get(id) !== peer) return;
      if (e.channel.label === 'pose' && !peer.dc) this.setupDc(id, peer, e.channel); else e.channel.close();
    };
    pc.onicecandidate = (e) => { if (e.candidate) this.send(id, 'cand', e.candidate.toJSON(), sid); };
    pc.ontrack = (e) => {
      if (this.stopped || this.peers.get(id) !== peer) return;
      const idx = pc.getTransceivers().indexOf(e.transceiver);
      const slot = SLOTS[idx] || (e.track.kind === 'audio' && idx <= 0 ? 'mic' : null);
      if (!slot || KINDS[SLOTS.indexOf(slot)] !== e.track.kind) return;
      const stream = new MediaStream([e.track]);
      let el = peer.els[slot];
      if (!el) {
        el = document.createElement(e.track.kind === 'audio' ? 'audio' : 'video');
        el.autoplay = true;
        el.playsInline = true;
        el.setAttribute('playsinline', '');
        if (e.track.kind === 'video') el.muted = true;
        (document.getElementById('mediaSink') || document.body).append(el);
        peer.els[slot] = el;
      }
      el.srcObject = stream;
      if (e.track.kind === 'audio') {
        this.mixer?.attach(id, slot, stream, el);
        if (!this.speakerMuted) this.playEl(el);
      } else {
        el.play().catch(() => {});
        this.onMedia?.(id, slot, el);
      }
    };
    pc.onconnectionstatechange = () => {
      peer.stateAt = performance.now();
      if (pc.connectionState === 'connected') {
        peer.retries = 0;
        peer.connectedAt = performance.now();
        this.retryState.delete(id);
        this.rqState.delete(id);
        this.tuned.forEach((_, k) => { if (k.startsWith(id + '|')) this.tuned.delete(k); }); // 새 연결이면 화질 설정 다시 적용
        if (this.local[2]) this.tuneScreen(id); // 공유 중에 들어온 사람에게도 화질 제한을 적용
      }
    };
    if (initiator) {
      (async () => {
        try {
          const offer = await pc.createOffer();
          if (this.stopped || this.peers.get(id) !== peer) return;
          await pc.setLocalDescription(offer);
          if (this.stopped || this.peers.get(id) !== peer) return;
          this.send(id, 'offer', pc.localDescription.toJSON(), sid);
        } catch (e) { if (!this.stopped) console.warn('offer', e); }
      })();
    }
    return peer;
  }

  setupDc(id, peer, dc) {
    peer.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.onmessage = (e) => {
      if (this.stopped || this.peers.get(id) !== peer) return;
      if (!(e.data instanceof ArrayBuffer) || e.data.byteLength > POSE_MAX_BYTES) return;
      const now = performance.now();
      if (now - peer.poseAt > 1000) { peer.poseAt = now; peer.poseN = 0; }
      if (++peer.poseN > POSE_MAX_PER_SEC) return;
      this.onPose?.(id, e.data);
    };
    dc.onclose = () => { if (peer.dc === dc) peer.dc = null; };
  }

  // 모든 상대에게 포즈 전송 (밀려 있으면 이번 프레임은 건너뛰어요)
  sendPose(buf) {
    if (this.stopped) return;
    for (const p of this.peers.values()) {
      const dc = p.dc;
      if (dc?.readyState === 'open' && dc.bufferedAmount < 8192) { try { dc.send(buf); } catch { /* 닫히는 중 */ } }
    }
  }

  // 직접 연결이 계속 실패하면(대칭형 NAT·모바일 망 등) 원인을 한 번만 안내
  warnUnreachable() {
    if (this.warned) return;
    this.warned = true;
    this.onError?.(this.turn
      ? tr('일부 참여자와 음성 · 영상 연결에 실패했어요. TURN 서버 상태나 방화벽을 확인해 주세요 (채팅 · 아바타는 계속 쓸 수 있어요)')
      : tr('일부 참여자와 음성 · 영상 연결에 실패했어요. 서로 다른 망(회사 · 모바일 데이터)에서는 TURN 서버 설정이 필요해요 (README 참고)'));
  }

  async handle(msg) {
    if (this.stopped) return;
    if (!msg || typeof msg.f !== 'string' || typeof msg.t !== 'string' || typeof msg.d !== 'string' || typeof msg.s !== 'string') return;
    if (msg.f === this.uid) return;
    const from = msg.f;
    let data;
    try { data = JSON.parse(msg.d); } catch { return; }

    if (msg.t === 'offer') {
      const same = this.peers.get(from);
      if (same && same.sid === msg.s) return; // 같은 연결의 중복 offer
      const peer = this.createPeer(from, false, msg.s);
      const pc = peer.pc;
      const key = from + '|' + msg.s;
      peer.pending.push(...(this.early.get(key) || []));
      this.early.delete(key);
      clearTimeout(this.earlyTimers.get(key));
      this.earlyTimers.delete(key);
      await pc.setRemoteDescription(data);
      if (this.stopped || this.peers.get(from) !== peer) return;
      // m-line 순서 = 슬롯 순서. 예전 클라이언트는 오디오 1개뿐이라 [0] 만 있어요
      const trs = pc.getTransceivers();
      for (let i = 0; i < Math.min(trs.length, KINDS.length); i++) {
        const tr = trs[i];
        if (tr.receiver.track?.kind !== KINDS[i]) continue;
        tr.direction = 'sendrecv';
        peer.senders[i] = tr.sender;
        const t = this.trackFor(i);
        if (t) await tr.sender.replaceTrack(t).catch(() => {});
        if (this.stopped || this.peers.get(from) !== peer) return;
      }
      const answer = await pc.createAnswer();
      if (this.stopped || this.peers.get(from) !== peer) return;
      await pc.setLocalDescription(answer);
      if (this.stopped || this.peers.get(from) !== peer) return;
      this.send(from, 'answer', pc.localDescription.toJSON(), msg.s);
      await this.flush(peer);
      return;
    }
    if (msg.t === 'rq') { // 응답하는 쪽의 재연결 요청: 새 offer 를 보냄
      if (this.uid < from && this.members.has(from)) {
        const cur = this.peers.get(from);
        const now = performance.now();
        if (cur && now - cur.born < 2500) return; // 방금 만든 연결이면 중복 방지
        if (cur?.pc.connectionState === 'connected' && now - cur.connectedAt < RQ_SKIP_MS) return; // 이미 연결됐는데 늦게 도착한 요청
        const rs = this.retryState.get(from);
        if (rs && rs.attempts >= MAX_RETRIES) return;
        this.createPeer(from, true).retries = cur?.retries || 0;
      }
      return;
    }
    const peer = this.peers.get(from);
    if (msg.t === 'cand' && (!peer || peer.sid !== msg.s) && msg.s !== 'rq') {
      // offer 보다 먼저 도착한 후보는 버리지 않고 잠깐 보관 (오래된 연결의 후보는 아래서 정리돼요)
      const key = from + '|' + msg.s;
      const list = this.early.get(key) || [];
      if (list.length < 60) list.push(data);
      this.early.set(key, list);
      clearTimeout(this.earlyTimers.get(key));
      this.earlyTimers.set(key, setTimeout(() => { this.early.delete(key); this.earlyTimers.delete(key); }, 20000));
      return;
    }
    if (!peer || peer.sid !== msg.s) return; // 이전 연결의 신호는 무시
    if (msg.t === 'answer') {
      if (peer.pc.signalingState !== 'have-local-offer') return;
      await peer.pc.setRemoteDescription(data);
      if (this.stopped || this.peers.get(from) !== peer) return;
      await this.flush(peer);
    } else if (msg.t === 'cand') {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data).catch(() => {});
      else peer.pending.push(data);
    }
  }

  async flush(peer) {
    const list = peer.pending.splice(0);
    for (const c of list) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  closePeer(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    try { p.dc?.close(); } catch { /* noop */ }
    p.dc = null;
    try { p.pc.close(); } catch { /* noop */ }
    this.mixer?.detachUser(id);
    for (const [slot, el] of Object.entries(p.els)) {
      if (!el) continue;
      el.pause?.();
      el.srcObject = null;
      el.remove();
      if (el.tagName === 'VIDEO') this.onMedia?.(id, slot, null);
    }
    p.els = {};
    for (const k of [...this.tuned.keys()]) if (k.startsWith(id + '|')) this.tuned.delete(k);
  }

  // ---- 보낼 트랙 ----
  track() { return this.micOn ? this.mic?.track || null : null; }
  trackFor(i) { return i === 0 ? this.track() : this.local[i]; }
  replaceSlot(i) {
    const t = this.trackFor(i);
    for (const p of this.peers.values()) p.senders[i]?.replaceTrack(t).catch(() => {});
  }

  async setMic(on, opts) {
    if (opts) this.micOpts = { ...this.micOpts, ...opts };
    if (on === this.micOn && !opts?.restart) return;
    if (on) {
      if (this.stopped) return;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(tr('이 브라우저는 마이크를 지원하지 않아요 (HTTPS 필요)'));
      const next = new MicPipeline(this.micOpts);
      this.pendingMic = next;
      try { await next.start(); } catch (e) { if (this.pendingMic === next) this.pendingMic = null; throw e; }
      if (this.stopped || this.pendingMic !== next) { next.stop(); return; }
      this.pendingMic = null;
      const old = this.mic;
      this.mic = next;
      this.micOn = true;
      this.replaceSlot(0);
      old?.stop();
      return;
    }
    this.micOn = false;
    this.pendingMic?.stop();
    this.pendingMic = null;
    this.replaceSlot(0);
    this.mic?.stop();
    this.mic = null;
  }
  setGate(gate, gateOn) {
    this.micOpts = { ...this.micOpts, gate, gateOn };
    this.mic?.setGate(gate, gateOn);
  }
  async setMicDevice(deviceId) {
    this.micOpts.deviceId = deviceId;
    if (this.micOn) await this.setMic(true, { deviceId, restart: true });
  }

  // 카메라 트랙 (null = 끔). 스트림 획득 · 해제는 CameraSource 가 맡아요
  setCam(track) {
    if (this.stopped) return;
    this.local[1] = track || null;
    this.replaceSlot(1);
    this.tuned.forEach((_, k) => { if (k.endsWith('|cam')) this.tuned.delete(k); });
  }
  // 화면 공유 트랙 (영상 · 소리). null 이면 중지
  setScreen(video, audio) {
    if (this.stopped) return;
    this.local[2] = video || null;
    this.local[3] = audio || null;
    if (video) video.contentHint = 'detail';
    this.replaceSlot(2);
    this.replaceSlot(3);
    if (video) for (const id of this.peers.keys()) this.tuneScreen(id);
  }
  tuneScreen(id) { this.tune(id, 'scr', { maxBitrate: 1_500_000, maxFramerate: 15, scale: 1, active: true }); }

  // 적응형 화질: 인원 수 · 거리 · 화면 안 보임 여부에 따라 상대별 카메라 인코딩을 바꿔요
  tune(id, slot, { maxBitrate, maxFramerate, scale = 1, active = true }) {
    const p = this.peers.get(id);
    const sender = p?.senders[SLOTS.indexOf(slot)];
    if (!sender || p.pc.connectionState !== 'connected') return;
    const key = id + '|' + slot, sig = `${maxBitrate}|${maxFramerate}|${scale}|${active}`;
    if (this.tuned.get(key) === sig) return;
    this.tuned.set(key, sig);
    try {
      const params = sender.getParameters();
      if (!params.encodings?.length) params.encodings = [{}];
      const enc = params.encodings[0];
      enc.active = active;
      enc.maxBitrate = maxBitrate;
      enc.maxFramerate = maxFramerate;
      if (sender.track?.kind === 'video') enc.scaleResolutionDownBy = scale;
      sender.setParameters(params).catch(() => this.tuned.delete(key));
    } catch { this.tuned.delete(key); }
  }

  setSpeakerMuted(m) {
    this.speakerMuted = m;
    this.mixer?.setMuted(m);
    if (!m) this.resumeAudio();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.audioT);
    clearInterval(this.monT);
    for (const t of this.earlyTimers.values()) clearTimeout(t);
    this.earlyTimers.clear();
    this.early.clear();
    this.retryState.clear();
    this.rqState.clear();
    this.tuned.clear();
    for (const ev of ['pointerdown', 'keydown', 'touchend']) removeEventListener(ev, this.kick, true);
    this.unsub?.();
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.micOn = false;
    this.pendingMic?.stop();
    this.pendingMic = null;
    this.mic?.stop();
    this.mic = null;
    this.local = [null, null, null, null]; // 카메라 · 화면 트랙 자체는 주인(CameraSource · ScreenShare)이 정지해요
    if (window.voiceStats === this._statsFn) delete window.voiceStats;
  }
}
