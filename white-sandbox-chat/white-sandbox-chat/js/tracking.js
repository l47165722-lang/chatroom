// 모션 트래킹 (MediaPipe Tasks Vision) — 켤 때만 CDN 에서 동적으로 불러와요
// - 얼굴: 고개 회전 · 눈 깜빡임 · 입 벌림 · 미소   - 상체: 어깨 기울기 · 위팔 · 아래팔   - 손: 손가락 굽힘
// - 결과는 posing.js 의 포즈 프레임(아바타 기준 좌표)으로 만들어 onFrame 으로 넘겨요. 부드럽게 따라가는 처리는 stepPose 가 해요.
// - 추론은 워커(track-worker.js)에서 돌려서 화면을 그리는 메인 스레드를 막지 않아요. 워커를 못 쓰는 브라우저에서만 메인에서 돌려요.
// - 영상은 기기 밖으로 나가지 않아요. 다른 사람에게는 관절 값(72바이트)만 DataChannel 로 보내요.
import * as THREE from 'three';
import { TaskSet } from './track-core.js';

const MAX_HEAD = 1.1; // 고개 최대 회전(rad)
const VIS = 0.55; // 관절 신뢰도 기준

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const IDENT = new THREE.Quaternion();

// MediaPipe 세계 좌표(x 오른쪽, y 아래, z 카메라 쪽이 작음) → 아바타 기준(+X 왼쪽, +Y 위, +Z 앞)
// 카메라에 비친 사람의 왼쪽은 영상의 오른쪽(+x) 이라 x 는 그대로예요.
const toAv = (l) => new THREE.Vector3(l.x, -l.y, -l.z);
const vis = (l) => !!l && (l.visibility === undefined || l.visibility > VIS);

function clampQuat(q, max) {
  const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
  if (ang <= max) return q;
  return IDENT.clone().slerp(q, max / ang);
}

function faceFrame(res, out) {
  const m = res.facialTransformationMatrixes?.[0];
  if (m?.data?.length === 16) {
    _m.fromArray(m.data);
    const q = new THREE.Quaternion();
    _m.decompose(_p, q, _s);
    out.head = clampQuat(q.normalize(), MAX_HEAD);
  }
  const cats = res.faceBlendshapes?.[0]?.categories;
  if (cats?.length) {
    const g = (n) => cats.find((c) => c.categoryName === n)?.score || 0;
    out.face = {
      blinkL: Math.min(1, g('eyeBlinkLeft') * 1.25),
      blinkR: Math.min(1, g('eyeBlinkRight') * 1.25),
      jaw: Math.min(1, g('jawOpen') * 1.3),
      smile: Math.min(1, (g('mouthSmileLeft') + g('mouthSmileRight')) * 0.6),
    };
  }
}

function poseFrame(res, out) {
  const w = res.worldLandmarks?.[0];
  if (!w || w.length < 25) return;
  const ls = w[11], rs = w[12], le = w[13], re = w[14], lw = w[15], rw = w[16], lh = w[23], rh = w[24];
  if (vis(ls) && vis(rs)) {
    const L = toAv(ls), R = toAv(rs);
    _x.subVectors(L, R).normalize(); // 오른쪽 어깨 → 왼쪽 어깨 = 아바타 +X
    if (vis(lh) && vis(rh)) _y.addVectors(L, R).multiplyScalar(0.5).sub(toAv(lh).add(toAv(rh)).multiplyScalar(0.5)).normalize();
    else _y.copy(UP);
    _z.crossVectors(_x, _y).normalize();
    _y.crossVectors(_z, _x).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    out.torso = clampQuat(IDENT.clone().slerp(q, 0.7), 0.6); // 과장되지 않게 70% · 최대 약 34°
  }
  const arm = (s, e, wr, ua, la) => {
    if (!(vis(s) && vis(e) && vis(wr))) return;
    out[ua] = toAv(e).sub(toAv(s)).normalize();
    out[la] = toAv(wr).sub(toAv(e)).normalize();
  };
  arm(ls, le, lw, 'lua', 'lla');
  arm(rs, re, rw, 'rua', 'rla');
}

const FINGERS = [[1, 2, 4], [5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
function handFrame(res, out) {
  const hands = res.worldLandmarks || [];
  if (!hands.length) return;
  const fing = { l: null, r: null };
  hands.forEach((lm, i) => {
    const name = res.handedness?.[i]?.[0]?.categoryName;
    if (!name || lm.length < 21) return;
    // MediaPipe 의 왼손/오른손 표시는 '좌우 반전된 영상' 기준이라, 반전하지 않은 카메라 입력에서는 반대예요
    const side = name === 'Left' ? 'r' : 'l';
    fing[side] = FINGERS.map(([a, b, tip], k) => {
      const base = k === 0 ? toAv(lm[b]).sub(toAv(lm[a])) : toAv(lm[a]).sub(toAv(lm[0]));
      const end = toAv(lm[tip]).sub(toAv(lm[b]));
      const ang = base.angleTo(end);
      return Math.max(0, Math.min(1, (ang - (k === 0 ? 0.25 : 0.3)) / (k === 0 ? 1.0 : 2.0)));
    });
  });
  if (fing.l || fing.r) out.fingers = { l: fing.l || [0, 0, 0, 0, 0], r: fing.r || [0, 0, 0, 0, 0] };
}

// ---------------------------------------------------------------- 추론 워커
const INPUT_W = 320; // 모델 입력(약 256px)에 충분한 크기로 줄여 보내요

class WorkerTasks {
  constructor(delegates) {
    this.delegates = delegates;
    this.wait = new Map();
    this.seq = 0;
    this.w = new Worker(new URL('./track-worker.js', import.meta.url), { type: 'module' });
    this.w.onmessage = ({ data }) => {
      const p = this.wait.get(data.id);
      this.wait.delete(data.id);
      if (data.error) p?.reject(new Error(data.error)); else p?.resolve(data.res);
    };
    this.w.onerror = (e) => { e.preventDefault?.(); this.fail(new Error(e.message || 'worker error')); };
  }
  call(msg, transfer = []) {
    return new Promise((resolve, reject) => {
      if (this.dead) { reject(this.dead); return; }
      const id = ++this.seq;
      this.wait.set(id, { resolve, reject });
      this.w.postMessage({ ...msg, id }, transfer);
    });
  }
  fail(err) {
    this.dead = err;
    for (const p of this.wait.values()) p.reject(err);
    this.wait.clear();
  }
  setWant(want) { return this.call({ type: 'want', want, delegates: this.delegates }); }
  async detect(video, ts) {
    const w = Math.min(INPUT_W, video.videoWidth), h = Math.round((video.videoHeight * w) / video.videoWidth);
    const bmp = await createImageBitmap(video, { resizeWidth: w, resizeHeight: h, resizeQuality: 'low' });
    return this.call({ type: 'frame', bmp, ts }, [bmp]);
  }
  close() { this.w.terminate(); this.fail(new Error('closed')); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wantOf = (o) => ({ face: !!o.face, pose: !!o.body, hands: !!o.hands });

export class Tracker {
  constructor({ onFrame, onState }) {
    this.onFrame = onFrame;
    this.onState = onState;
    this.opts = { face: true, body: true, hands: false, fps: 15 };
    this.tasks = null; // WorkerTasks 또는 TaskSet(폴백)
    this.video = null;
    this.running = false;
    this.lastTs = 0;
    this.gen = 0;
  }

  async start(video, opts = {}) {
    this.video = video;
    this.opts = { ...this.opts, ...opts };
    if (this.running) { await this.tasks?.setWant(wantOf(this.opts)); return; }
    this.running = true;
    const gen = ++this.gen;
    this.onState?.('loading');
    try {
      await this.open(gen);
    } catch (e) {
      if (gen !== this.gen) return; // 준비하는 사이에 껐어요
      this.stop();
      this.onState?.('error', e);
      throw e;
    }
    if (gen !== this.gen) return;
    this.onState?.('running');
    this.loop(gen);
  }

  async open(gen) {
    try {
      // 워커에서도 GPU 추론은 화면 그리기와 같은 GPU 를 나눠 써서 1초 넘게 멈추기도 했어요 → CPU 를 먼저 써요
      this.tasks = new WorkerTasks(['CPU', 'GPU']);
      await this.tasks.setWant(wantOf(this.opts));
    } catch (e) {
      if (gen !== this.gen) return;
      console.warn('[tracking] 워커를 쓸 수 없어 메인 스레드에서 실행해요', e?.message || e);
      this.tasks?.close();
      this.tasks = new TaskSet({ delegates: ['GPU', 'CPU'] });
      await this.tasks.setWant(wantOf(this.opts));
    }
  }

  async setOptions(opts) {
    this.opts = { ...this.opts, ...opts };
    const gen = this.gen;
    if (this.running) await this.tasks?.setWant(wantOf(this.opts)).catch((e) => { if (gen === this.gen) { this.stop(); this.onState?.('error', e); } });
  }

  async loop(gen) {
    const inWorker = this.tasks instanceof WorkerTasks;
    while (gen === this.gen) {
      const t0 = performance.now();
      try {
        if (!document.hidden && this.video?.readyState >= 2 && this.video.videoWidth > 0) {
          let ts = Math.round(t0);
          if (ts <= this.lastTs) ts = this.lastTs + 1; // detectForVideo 는 시간이 계속 늘어나야 해요
          this.lastTs = ts;
          const res = await this.tasks.detect(this.video, ts); // 앞 장의 결과가 온 뒤에만 다음 장을 보내요 (밀리지 않게)
          if (gen !== this.gen) return;
          const out = {};
          if (res.face) faceFrame(res.face, out);
          if (res.pose) poseFrame(res.pose, out);
          if (res.hands) handFrame(res.hands, out);
          this.onFrame?.(Object.keys(out).length ? out : null);
        }
      } catch (e) {
        if (gen !== this.gen) return;
        console.warn('[tracking]', e);
        this.stop();
        this.onState?.('error', e);
        return;
      }
      // 메인에서 돌릴 때는 추론이 느린 만큼 쉬어서 화면을 그릴 틈을 줘요
      const spent = performance.now() - t0;
      await sleep(Math.max(1000 / (this.opts.fps || 15) - spent, inWorker ? 4 : spent * 0.5, 4));
    }
  }

  stop() {
    this.running = false;
    this.gen++;
    this.tasks?.close();
    this.tasks = null;
    this.video = null;
    this.onFrame?.(null);
    this.onState?.('off');
  }
}
