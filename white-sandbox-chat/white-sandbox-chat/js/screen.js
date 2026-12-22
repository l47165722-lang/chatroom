// 화면 공유: getDisplayMedia → WebRTC 화면 슬롯, 방 안의 큰 스크린(3D) + 크게 보기(오버레이 · 전체 화면)
// - 한 번에 한 명만 공유해요. 누가 공유 중인지는 screen/{code} = { uid, name, ts } (보안 규칙이 권한 · 잠금을 확인)
// - 공유하는 사람이 나가면(onDisconnect) 노드가 지워지고, 방장 · 모더레이터는 언제든 중지시킬 수 있어요.
import * as THREE from 'three';
import { ref, set, remove, onValue, onDisconnect, serverTimestamp } from './firebase.js';
import { $, toast } from './ui.js';
import { canShareScreen } from './media.js';
import { ManualVideoTexture } from './facecam.js';
import { tr } from './i18n.js';

const W = 6.4, H = 3.6;

function buildScreen() {
  const group = new THREE.Group();
  group.visible = false;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 0.24, H + 0.24, 0.12), new THREE.MeshStandardMaterial({ color: 0x1d2130, roughness: 0.5 }));
  frame.position.z = -0.07;
  frame.castShadow = true;
  const mat = new THREE.MeshBasicMaterial({ color: 0x0b0d12, toneMapped: false });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.2, 12), frame.material);
  stand.position.y = -H / 2 - 0.6;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.06, 24), frame.material);
  foot.position.y = -H / 2 - 1.2;
  group.add(frame, panel, stand, foot);
  group.position.set(0, H / 2 + 1.23, -12.2);
  for (const m of [frame, panel, stand, foot]) m.raycast = () => {};
  return { group, mat, panel };
}

export class ScreenShare {
  constructor({ db, code, uid, scene, camera, voice, getName, canBypassLock, isLocked, onChange }) {
    Object.assign(this, { db, code, uid, scene, camera, voice, getName, canBypassLock, isLocked, onChange });
    this.state = null; // { uid, name, ts }
    this.local = null; // 내가 공유 중인 MediaStream
    this.remote = new Map(); // uid -> <video>
    this.video = null; // 지금 스크린에 보이는 <video>
    this.tex = null;
    this.hidden3d = false;
    this.frame = 0;
    this.stopped = false;
    const s = buildScreen();
    this.obj = s;
    scene.add(s.group);
    this.subscribe();
    this.bindUI();
  }

  // 연결이 끊겨 서버가 구독을 취소하면 lost 로 표시하고, 방이 재입장 뒤 다시 불러 줘요
  subscribe() {
    this.lost = false;
    this.unsub = onValue(ref(this.db, `screen/${this.code}`), (snap) => this.onState(snap.val()), () => { this.lost = true; });
  }

  get sharing() { return !!this.local; }
  get sharerUid() { return this.state?.uid || null; }

  bindUI() {
    $('#shareView').onclick = () => this.openView();
    $('#shareToggle3d').onclick = () => { this.hidden3d = !this.hidden3d; this.render(); };
    $('#shareStop').onclick = () => this.stopOrForce();
    $('#screenViewClose').onclick = () => this.closeView();
    $('#screenView').ondblclick = () => this.fullscreen();
  }

  onState(v) {
    if (this.stopped) return;
    const ok = v && typeof v.uid === 'string' && typeof v.name === 'string';
    this.state = ok ? { uid: v.uid, name: v.name.slice(0, 12), ts: v.ts } : null;
    // 다른 사람이 중지시켰거나(방장 · 모더레이터) 노드가 사라졌으면 내 공유도 멈춰요
    if (this.local && this.state?.uid !== this.uid) {
      this.stopLocal();
      toast(tr('화면 공유가 중지되었어요'));
    }
    this.pickVideo();
    this.onChange?.();
  }

  // 원격 화면 <video> (voice.onMedia 에서 'scr' 슬롯)
  setRemote(uid, el) {
    if (el) this.remote.set(uid, el); else this.remote.delete(uid);
    this.pickVideo();
  }

  pickVideo() {
    let v = null;
    if (this.state) v = this.state.uid === this.uid ? this.localVideo : this.remote.get(this.state.uid) || null;
    if (v !== this.video) {
      this.video = v;
      this.tex?.dispose();
      this.tex = null;
      if (v) {
        this.tex = new ManualVideoTexture(v);
      }
      this.obj.mat.map = this.tex;
      this.obj.mat.color.set(v ? 0xffffff : 0x0b0d12);
      this.obj.mat.needsUpdate = true;
      const sv = $('#screenViewVideo');
      if (!$('#screenView').hidden) sv.srcObject = v?.srcObject || null;
    }
    this.render();
  }

  render() {
    const on = !!this.state;
    this.obj.group.visible = on && !this.hidden3d;
    const chip = $('#shareChip');
    chip.hidden = !on;
    if (on) {
      const mine = this.state.uid === this.uid;
      $('#shareChipText').textContent = mine ? tr('내 화면을 공유 중') : tr`${this.state.name} 님이 화면 공유 중`;
      $('#shareToggle3d').textContent = this.hidden3d ? tr('스크린 보이기') : tr('스크린 숨기기');
      $('#shareStop').hidden = !(mine || this.canBypassLock());
      $('#shareStop').textContent = mine ? tr('공유 중지') : tr('공유 중지시키기');
      $('#screenViewTitle').textContent = mine ? tr('내 화면') : tr`${this.state.name} 님의 화면`;
    } else this.closeView();
    const b = $('#screenBtn');
    b.classList.toggle('live', this.sharing);
    b.setAttribute('aria-pressed', String(this.sharing));
    b.title = this.sharing ? tr('화면 공유 중지') : !canShareScreen() ? tr('이 기기에서는 화면 공유를 지원하지 않아요') : this.isLocked() && !this.canBypassLock() ? tr('화면 공유가 잠겨 있어요') : tr('화면 공유');
    b.classList.toggle('locked', !this.sharing && (!canShareScreen() || (this.isLocked() && !this.canBypassLock())));
  }

  async toggle() {
    if (this.sharing) { await this.stop(); return; }
    if (!canShareScreen()) { toast(tr('이 기기(브라우저)에서는 화면 공유를 지원하지 않아요'), 'err'); return; }
    if (this.isLocked() && !this.canBypassLock()) { toast(tr('화면 공유가 잠겨 있어요 (방장 · 모더레이터만 가능)'), 'err'); return; }
    if (this.state && this.state.uid !== this.uid) { toast(tr`${this.state.name} 님이 공유 중이에요`, 'err'); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 20 }, width: { max: 1920 }, height: { max: 1080 } },
        audio: true,
      });
    } catch (e) {
      if (e?.name !== 'NotAllowedError') toast(tr('화면 공유를 시작하지 못했어요: ') + (e?.message || e), 'err');
      return;
    }
    if (this.stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
    const r = ref(this.db, `screen/${this.code}`);
    try {
      await set(r, { uid: this.uid, name: this.getName(), ts: serverTimestamp() });
      await onDisconnect(r).remove();
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      toast(tr('지금은 화면을 공유할 수 없어요 (다른 사람이 공유 중이거나 잠겨 있어요)'), 'err');
      return;
    }
    if (this.stopped) { stream.getTracks().forEach((t) => t.stop()); remove(r).catch(() => {}); return; }
    this.local = stream;
    const vt = stream.getVideoTracks()[0];
    const at = stream.getAudioTracks()[0] || null;
    vt.onended = () => { if (this.local === stream) this.stop(); }; // 브라우저의 '공유 중지' 버튼
    this.localVideo = document.createElement('video');
    Object.assign(this.localVideo, { muted: true, playsInline: true, autoplay: true, srcObject: stream });
    this.localVideo.play().catch(() => {});
    this.voice?.setScreen(vt, at);
    this.pickVideo();
    toast(at ? tr('화면 공유를 시작했어요 (소리 포함)') : tr('화면 공유를 시작했어요'));
  }

  stopLocal() {
    if (!this.local) return;
    this.local.getTracks().forEach((t) => t.stop());
    this.local = null;
    if (this.localVideo) { this.localVideo.srcObject = null; this.localVideo = null; }
    this.voice?.setScreen(null, null);
    this.pickVideo();
  }

  async stop() {
    this.stopLocal();
    const r = ref(this.db, `screen/${this.code}`);
    onDisconnect(r).cancel().catch(() => {});
    if (this.state?.uid === this.uid) await remove(r).catch(() => {});
  }

  async stopOrForce() {
    if (this.sharing) { await this.stop(); return; }
    if (!this.state || !this.canBypassLock()) return;
    if (!confirm(tr`${this.state.name} 님의 화면 공유를 중지시킬까요?`)) return;
    await remove(ref(this.db, `screen/${this.code}`)).catch((e) => toast(tr('실패: ') + e.message, 'err'));
  }

  openView() {
    if (!this.video) { toast(tr('화면을 받아오는 중이에요')); return; }
    const sv = $('#screenViewVideo');
    sv.srcObject = this.video.srcObject;
    sv.play().catch(() => {});
    $('#screenView').hidden = false;
  }
  closeView() {
    const v = $('#screenView');
    if (v.hidden) return;
    v.hidden = true;
    $('#screenViewVideo').srcObject = null;
    if (document.fullscreenElement === v) document.exitFullscreen?.().catch(() => {});
  }
  fullscreen() {
    const v = $('#screenView'), sv = $('#screenViewVideo');
    if (v.requestFullscreen) v.requestFullscreen().catch(() => {});
    else sv.webkitEnterFullscreen?.(); // iOS Safari
  }

  // 매 프레임: 화면 안에 보이고 가까울수록 자주 갱신 (멀거나 화면 밖이면 건너뜀)
  tick(eye) {
    this.frame++;
    if (!this.tex || !this.obj.group.visible || !this.video || this.video.readyState < 2) return;
    const d = eye.distanceTo(this.obj.group.position);
    const every = d < 10 ? 2 : d < 18 ? 4 : 8;
    if (this.frame % every) return;
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.stopped = true;
    this.unsub?.();
    if (this.local) {
      this.local.getTracks().forEach((t) => t.stop());
      this.local = null;
      remove(ref(this.db, `screen/${this.code}`)).catch(() => {});
    }
    this.closeView();
    this.tex?.dispose();
    this.scene.remove(this.obj.group);
    this.obj.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    $('#shareChip').hidden = true;
  }
}
