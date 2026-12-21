// WebRTC 보이스 채팅 (풀 메시) — 시그널링은 Firebase Realtime Database 사용
// - 참여자 쌍마다 RTCPeerConnection 1개. uid가 작은 쪽이 offer를 보냄
// - 오디오 트랜시버를 처음부터 sendrecv로 협상 → 마이크 on/off는 replaceTrack만으로 (재협상 없음)
// - Web Audio API AnalyserNode로 내 음성 크기를 측정해 "말하는 중" 판정
import { ref, push, remove, onChildAdded } from './firebase.js';

const SPEAK_THRESHOLD = 0.035; // RMS
const SPEAK_HOLD_MS = 350;
// 연결을 '죽었다'고 보고 새로 맺기까지 기다리는 시간. 너무 짧으면 일시적인 끊김마다 연결이 갈아엎어져 소리가 끊겨요.
const DISCONNECT_GRACE_MS = 10000;
const CONNECT_TIMEOUT_MS = { initiator: 12000, answerer: 16000 };
const YOUNG_PEER_MS = 3000; // 방금 만든 연결은 참여자 목록이 늦게 갱신돼도 지우지 않아요
const RQ_SKIP_MS = 20000; // 막 연결된 상대가 보낸 오래된 재연결 요청은 무시
const MAX_RETRIES = 6; // 도달 불가 상대에 대한 무한 시그널링 방지
const BACKOFF_MS = [0, 4000, 8000, 16000, 30000, 30000];

export class Voice {
  constructor({ db, code, uid, iceServers, onError }) {
    this.db = db;
    this.code = code;
    this.uid = uid;
    this.iceServers = iceServers;
    this.onError = onError;
    this.peers = new Map(); // uid -> {pc, sid, initiator, pending:[], audio, sender}
    this.micOn = false;
    this.speakerMuted = false;
    this.speaking = false;
    this.stopped = false;
    this.stream = null;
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
    this.monT = setInterval(() => this.monitor(), 1000);
    this._statsFn = () => this.stats().then((r) => { console.log(JSON.stringify(r, null, 2)); return r; });
    window.voiceStats = this._statsFn;
  }

  // 콘솔에서 voiceStats() 로 연결/재생/수신 상태를 확인할 수 있어요 (문제 진단용)
  async stats() {
    const out = { 내마이크: this.micOn, 내마이크트랙: this.stream?.getAudioTracks().map((t) => ({ enabled: t.enabled, muted: t.muted, state: t.readyState })), 스피커음소거: this.speakerMuted, 상대: {} };
    for (const [id, p] of [...this.peers.entries()]) {
      const o = { 연결: p.pc.connectionState, ice: p.pc.iceConnectionState, 재생요소: !!p.audio, 일시정지: p.audio?.paused, 음소거: p.audio?.muted };
      try {
        (await p.pc.getStats()).forEach((r) => {
          if (r.type === 'inbound-rtp' && r.kind === 'audio') { o.받은바이트 = r.bytesReceived; o.받은소리크기 = r.audioLevel; }
          if (r.type === 'outbound-rtp' && r.kind === 'audio') o.보낸바이트 = r.bytesSent;
        });
      } catch { /* 피어가 닫힌 경우 무시 */ }
      out.상대[id.slice(0, 6)] = o;
    }
    return out;
  }

  playPeer(peer) {
    peer.audio.muted = this.speakerMuted;
    return peer.audio.play().then(() => { this.blockedNotified = false; }).catch((e) => {
      if (e?.name === 'NotAllowedError' && !this.blockedNotified) {
        this.blockedNotified = true;
        this.onError?.('브라우저가 상대 소리를 막고 있어요. 화면을 한 번 클릭하면 들려요');
      }
    });
  }

  resumeAudio() {
    if (this.speakerMuted) return;
    for (const p of this.peers.values()) if (p.audio?.srcObject && p.audio.paused) this.playPeer(p);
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
    const pc = new RTCPeerConnection({ iceServers: this.iceServers, iceCandidatePoolSize: 2 });
    const peer = { pc, sid, initiator, pending: [], audio: null, sender: null, retries: 0, session: this.sessions?.[id], born: performance.now(), stateAt: performance.now() };
    this.peers.set(id, peer);

    if (initiator) {
      const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
      peer.sender = tr.sender;
      if (this.track()) tr.sender.replaceTrack(this.track());
    }
    pc.onicecandidate = (e) => { if (e.candidate) this.send(id, 'cand', e.candidate.toJSON(), sid); };
    pc.ontrack = (e) => {
      if (!peer.audio) {
        peer.audio = document.createElement('audio');
        peer.audio.autoplay = true;
        peer.audio.playsInline = true;
        peer.audio.style.display = 'none';
        document.body.append(peer.audio);
      }
      peer.audio.srcObject = e.streams[0] || new MediaStream([e.track]);
      this.playPeer(peer);
    };
    pc.onconnectionstatechange = () => {
      peer.stateAt = performance.now();
      if (pc.connectionState === 'connected') {
        peer.retries = 0;
        peer.connectedAt = performance.now();
        this.retryState.delete(id);
        this.rqState.delete(id);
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

  // 직접 연결이 계속 실패하면(대칭형 NAT·모바일 망 등) TURN 서버가 필요하다고 한 번만 안내
  warnUnreachable() {
    if (this.warned) return;
    this.warned = true;
    this.onError?.('상대와 음성 연결에 실패했어요. 서로 다른 망에서는 TURN 서버 설정이 필요해요 (README 7번)');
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
      const tr = pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio') || pc.getTransceivers()[0];
      if (tr) {
        tr.direction = 'sendrecv';
        peer.sender = tr.sender;
        if (this.track()) await tr.sender.replaceTrack(this.track());
      }
      if (this.stopped || this.peers.get(from) !== peer) return;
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
    try { p.pc.close(); } catch { /* noop */ }
    if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
  }

  track() { return this.micOn ? this.stream?.getAudioTracks()[0] || null : null; }

  async setMic(on) {
    if (on === this.micOn) return;
    if (on) {
      if (this.stopped) return;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('이 브라우저는 마이크를 지원하지 않아요 (HTTPS 필요)');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (this.stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.micOn = true;
      this.startMeter();
    } else {
      this.micOn = false;
      this.stopMeter();
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    const t = this.track();
    for (const p of this.peers.values()) p.sender?.replaceTrack(t).catch(() => {});
  }

  setSpeakerMuted(m) {
    this.speakerMuted = m;
    for (const p of this.peers.values()) {
      if (p.audio) { p.audio.muted = m; if (!m) p.audio.play().catch(() => {}); }
    }
  }

  // ---- 말하기 감지 (Web Audio API) ----
  startMeter() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.actx = new Ctx();
    this.actx.resume?.();
    const src = this.actx.createMediaStreamSource(this.stream);
    const an = this.actx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    let lastLoud = 0;
    this.meterT = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      if (rms > SPEAK_THRESHOLD) lastLoud = now;
      this.level = rms;
      this.speaking = this.micOn && now - lastLoud < SPEAK_HOLD_MS;
    }, 60);
  }

  stopMeter() {
    clearInterval(this.meterT);
    this.actx?.close().catch(() => {});
    this.actx = null;
    this.speaking = false;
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
    for (const ev of ['pointerdown', 'keydown', 'touchend']) removeEventListener(ev, this.kick, true);
    this.unsub?.();
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.setMic(false).catch(() => {});
    this.stopMeter();
    if (window.voiceStats === this._statsFn) delete window.voiceStats;
  }
}
