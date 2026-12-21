// 모션 트래킹 (MediaPipe Tasks Vision) — 켤 때만 CDN 에서 동적으로 불러와요
// - 얼굴: 고개 회전 · 눈 깜빡임 · 입 벌림 · 미소   - 상체: 어깨 기울기 · 위팔 · 아래팔   - 손: 손가락 굽힘
// - 결과는 posing.js 의 포즈 프레임(아바타 기준 좌표)으로 만들어 onFrame 으로 넘겨요. 부드럽게 따라가는 처리는 stepPose 가 해요.
// - 영상은 기기 밖으로 나가지 않아요. 다른 사람에게는 관절 값(72바이트)만 DataChannel 로 보내요.
import * as THREE from 'three';

const VER = '1.5.0';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = {
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  hands: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
};
const MAX_HEAD = 1.1; // 고개 최대 회전(rad)
const VIS = 0.55; // 관절 신뢰도 기준

let libP = null, filesetP = null;
const lib = () => (libP ||= import(`${BASE}/vision_bundle.mjs`));
async function fileset() {
  const { FilesetResolver } = await lib();
  return (filesetP ||= FilesetResolver.forVisionTasks(`${BASE}/wasm`));
}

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

export class Tracker {
  constructor({ onFrame, onState }) {
    this.onFrame = onFrame;
    this.onState = onState;
    this.opts = { face: true, body: true, hands: false, fps: 15 };
    this.tasks = { face: null, pose: null, hands: null };
    this.loading = {};
    this.video = null;
    this.running = false;
    this.timer = null;
    this.lastTs = 0;
    this.gen = 0;
  }

  async start(video, opts = {}) {
    this.video = video;
    this.opts = { ...this.opts, ...opts };
    if (this.running) { await this.ensureTasks(); return; }
    this.running = true;
    const gen = ++this.gen;
    this.onState?.('loading');
    try {
      await this.ensureTasks();
    } catch (e) {
      if (gen === this.gen) { this.stop(); this.onState?.('error', e); }
      throw e;
    }
    if (gen !== this.gen || !this.running) return;
    this.onState?.('running');
    this.loop(gen);
  }

  async setOptions(opts) {
    this.opts = { ...this.opts, ...opts };
    if (this.running) await this.ensureTasks().catch((e) => this.onState?.('error', e));
    // 끈 항목의 모델은 바로 닫아 메모리를 돌려줘요
    for (const k of ['face', 'pose', 'hands']) {
      const want = k === 'pose' ? this.opts.body : this.opts[k];
      if (!want && this.tasks[k]) { try { this.tasks[k].close(); } catch { /* noop */ } this.tasks[k] = null; }
    }
  }

  async ensureTasks() {
    const want = { face: this.opts.face, pose: this.opts.body, hands: this.opts.hands };
    const vision = await lib();
    const fs = await fileset();
    for (const k of Object.keys(want)) {
      if (!want[k] || this.tasks[k] || this.loading[k]) continue;
      this.loading[k] = (async () => {
        const mk = async (delegate) => {
          const base = { baseOptions: { modelAssetPath: MODEL[k], delegate }, runningMode: 'VIDEO' };
          if (k === 'face') return vision.FaceLandmarker.createFromOptions(fs, { ...base, numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
          if (k === 'pose') return vision.PoseLandmarker.createFromOptions(fs, { ...base, numPoses: 1 });
          return vision.HandLandmarker.createFromOptions(fs, { ...base, numHands: 2 });
        };
        let t;
        try { t = await mk('GPU'); } catch { t = await mk('CPU'); } // WebGL 이 없거나 실패하면 CPU
        if (!this.running) { t.close(); return; }
        this.tasks[k] = t;
      })().finally(() => { delete this.loading[k]; });
    }
    await Promise.all(Object.values(this.loading));
  }

  loop(gen) {
    if (gen !== this.gen || !this.running) return;
    const interval = 1000 / (this.opts.fps || 15);
    const t0 = performance.now();
    try {
      if (!document.hidden && this.video?.readyState >= 2 && this.video.videoWidth > 0) {
        let ts = Math.round(performance.now());
        if (ts <= this.lastTs) ts = this.lastTs + 1; // detectForVideo 는 시간이 계속 늘어나야 해요
        this.lastTs = ts;
        const out = {};
        if (this.tasks.face && this.opts.face) faceFrame(this.tasks.face.detectForVideo(this.video, ts), out);
        if (this.tasks.pose && this.opts.body) poseFrame(this.tasks.pose.detectForVideo(this.video, ts), out);
        if (this.tasks.hands && this.opts.hands) handFrame(this.tasks.hands.detectForVideo(this.video, ts), out);
        this.onFrame?.(Object.keys(out).length ? out : null);
      }
    } catch (e) {
      console.warn('[tracking]', e);
      this.stop();
      this.onState?.('error', e);
      return;
    }
    // 추론이 느린 기기는 간격을 늘려 화면이 버벅이지 않게 해요
    const spent = performance.now() - t0;
    this.timer = setTimeout(() => this.loop(gen), Math.max(interval - spent, spent * 0.5, 8));
  }

  stop() {
    this.running = false;
    this.gen++;
    clearTimeout(this.timer);
    for (const k of Object.keys(this.tasks)) {
      try { this.tasks[k]?.close(); } catch { /* noop */ }
      this.tasks[k] = null;
    }
    this.video = null;
    this.onFrame?.(null);
    this.onState?.('off');
  }
}
