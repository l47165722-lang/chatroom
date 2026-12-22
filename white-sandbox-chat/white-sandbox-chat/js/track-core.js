// 모션 트래킹의 추론 부분 (MediaPipe Tasks Vision). 워커(track-worker.js)와 메인 스레드(폴백)가 같은 코드를 써요.
// 워커에는 importmap 이 없어서 여기서는 three 를 쓰지 않아요. 결과를 자세로 바꾸는 계산은 tracking.js 가 해요.
const VER = '1.5.0';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = {
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  hands: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
};
const KINDS = ['face', 'pose', 'hands'];
const BLEND = new Set(['eyeBlinkLeft', 'eyeBlinkRight', 'jawOpen', 'mouthSmileLeft', 'mouthSmileRight']);

let visionP = null;
// 모듈 워커에서는 importScripts 를 쓸 수 없어서 wasm 로더도 ES 모듈 버전을 받아야 해요
function loadVision(inWorker) {
  visionP ||= (async () => {
    const lib = await import(`${BASE}/vision_bundle.mjs`);
    const files = await lib.FilesetResolver.forVisionTasks(`${BASE}/wasm`, inWorker);
    return { lib, files, factory: inWorker ? (await import(files.wasmLoaderPath)).default : null };
  })().catch((e) => { visionP = null; throw e; }); // 네트워크 오류면 다음에 다시 시도할 수 있게
  return visionP;
}

export class TaskSet {
  constructor({ delegates = ['GPU', 'CPU'], inWorker = false } = {}) {
    this.delegates = delegates; // 앞에서부터 시도해요
    this.inWorker = inWorker;
    this.want = {};
    this.tasks = {};
    this.loading = {};
    this.closed = false;
    this.queue = Promise.resolve();
  }

  // want: { face, pose, hands }. 켠 모델은 불러오고, 끈 모델은 바로 닫아 메모리를 돌려줘요
  async setWant(want) {
    this.want = { ...want };
    for (const k of KINDS) if (!this.want[k]) this.drop(k);
    for (const k of KINDS) {
      if (this.want[k] && !this.tasks[k]) this.loading[k] ||= this.enqueue(k).finally(() => { delete this.loading[k]; });
    }
    await Promise.all(Object.values(this.loading));
  }
  drop(k) { try { this.tasks[k]?.close(); } catch { /* noop */ } this.tasks[k] = null; }

  // 모델은 한 번에 하나씩 만들어요 (아래 ModuleFactory 를 서로 가로채지 않게)
  enqueue(k) {
    const p = this.queue.then(() => this.load(k));
    this.queue = p.catch(() => {});
    return p;
  }
  async load(k) {
    if (this.closed || !this.want[k]) return;
    const { lib, files, factory } = await loadVision(this.inWorker);
    let task = null, err = null;
    for (const delegate of this.delegates) {
      const base = { baseOptions: { modelAssetPath: MODEL[k], delegate }, runningMode: 'VIDEO' };
      // MediaPipe 는 모델을 만들 때마다 ModuleFactory 를 비우는데, ES 모듈 로더는 캐시돼서 두 번째부터 다시 등록되지 않아요
      if (factory) globalThis.ModuleFactory = factory;
      try {
        if (k === 'face') task = await lib.FaceLandmarker.createFromOptions(files, { ...base, numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
        else if (k === 'pose') task = await lib.PoseLandmarker.createFromOptions(files, { ...base, numPoses: 1 });
        else task = await lib.HandLandmarker.createFromOptions(files, { ...base, numHands: 2 });
        break;
      } catch (e) { err = e; }
    }
    if (!task) throw err;
    if (this.closed || !this.want[k]) { task.close(); return; } // 불러오는 사이에 껐어요
    this.tasks[k] = task;
  }

  // 자세 계산에 필요한 값만 골라 돌려줘요 (워커에서 메인으로 복사되는 양을 줄여요)
  detect(src, ts) {
    const out = {};
    const { face, pose, hands } = this.tasks;
    if (face) {
      const r = face.detectForVideo(src, ts);
      out.face = {
        facialTransformationMatrixes: (r.facialTransformationMatrixes || []).slice(0, 1).map((m) => ({ data: Array.from(m.data) })),
        faceBlendshapes: (r.faceBlendshapes || []).slice(0, 1).map((b) => ({
          categories: b.categories.filter((c) => BLEND.has(c.categoryName)).map((c) => ({ categoryName: c.categoryName, score: c.score })),
        })),
      };
    }
    if (pose) out.pose = { worldLandmarks: pose.detectForVideo(src, ts).worldLandmarks };
    if (hands) {
      const r = hands.detectForVideo(src, ts);
      out.hands = { worldLandmarks: r.worldLandmarks, handedness: r.handedness };
    }
    return out;
  }

  close() { this.closed = true; for (const k of KINDS) this.drop(k); }
}
