// 아바타 얼굴 앞에 뜨는 동그란 카메라 화면 (평면 메시 + 비디오 텍스처)
// - 텍스처는 직접 갱신 주기를 정해요: 멀리 있거나 화면 밖이면 덜 자주(또는 아예 안) 갱신해서 GPU · 배터리를 아껴요.
// - 끄거나 퇴장하면 텍스처 · 재질을 확실히 dispose 해요.
import * as THREE from 'three';

// <video> 텍스처인데 자동 갱신은 하지 않는 버전.
// - isVideoTexture 가 있어야 three 가 videoWidth/Height 로 올리고 해상도 변화(적응형 화질)도 따라가요.
//   (그냥 THREE.Texture 로 감싸면 video.width 가 0 이라 검은 화면이 돼요)
// - VideoTexture 와 달리 스스로 갱신하지 않고, needsUpdate 는 tick() 에서만 켜요.
export class ManualVideoTexture extends THREE.Texture {
  constructor(video) {
    super(video);
    this.isVideoTexture = true;
    this.colorSpace = THREE.SRGBColorSpace;
    this.minFilter = THREE.LinearFilter;
    this.magFilter = THREE.LinearFilter;
    this.generateMipmaps = false;
  }
  update() {}
}

const MIN_GAP_MS = 45; // 카메라는 초당 15~24장이라 이보다 자주 올려도 같은 그림이에요
const NO_CB_MS = 250; // 새 프레임 알림이 이만큼 없으면 알림 없이도 한 번 올려요

const disc = new THREE.CircleGeometry(0.5, 40);
const ring = new THREE.RingGeometry(0.5, 0.545, 40);
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

export function createFacePlane() {
  const group = new THREE.Group();
  group.visible = false;
  group.renderOrder = 3;
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const face = new THREE.Mesh(disc, mat);
  face.position.z = 0.002;
  const rim = new THREE.Mesh(ring, ringMat);
  group.add(rim, face);
  // 레이캐스트(아바타 클릭)는 통과시켜요
  face.raycast = () => {}; rim.raycast = () => {};

  let video = null, tex = null, mirror = false, aspect = 0;
  let fresh = true, lastUp = 0;

  // 카메라에 새 그림이 들어왔을 때만 표시해 둬요 (같은 그림을 매 프레임 GPU 로 다시 올리지 않게)
  function watch(v) {
    v.requestVideoFrameCallback?.(() => { if (v !== video) return; fresh = true; watch(v); });
  }

  function fit() {
    if (!tex || !video) return;
    const w = video.videoWidth || 4, h = video.videoHeight || 3;
    const a = w / h;
    if (a === aspect && tex.userData.mirror === mirror) return;
    aspect = a;
    tex.userData.mirror = mirror;
    // 가운데를 정사각형으로 잘라 원 안에 채워요
    let rx = 1, ry = 1;
    if (a > 1) rx = 1 / a; else ry = a;
    tex.repeat.set(mirror ? -rx : rx, ry);
    tex.offset.set(mirror ? (1 + rx) / 2 : (1 - rx) / 2, (1 - ry) / 2);
  }

  return {
    group,
    get active() { return !!video; },
    setSource(v, opts = {}) {
      mirror = !!opts.mirror;
      if (v === video) { if (tex) { aspect = 0; fit(); } return; }
      this.clear();
      if (!v) return;
      video = v;
      tex = new ManualVideoTexture(video);
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      mat.map = tex;
      mat.needsUpdate = true;
      aspect = 0;
      fresh = true; lastUp = 0;
      watch(v);
    },
    setVisible(on) { group.visible = !!on && !!video; },
    // every: 0 = 갱신 안 함, 1 = 매 프레임, n = n 프레임마다
    tick(frame, every = 1) {
      if (!tex || !video || !group.visible || every <= 0) return;
      if (frame % every !== 0) return;
      const now = performance.now();
      if (now - lastUp < (fresh ? MIN_GAP_MS : video.requestVideoFrameCallback ? NO_CB_MS : MIN_GAP_MS)) return;
      if (video.readyState >= 2 && video.videoWidth > 0) { fit(); tex.needsUpdate = true; fresh = false; lastUp = now; }
    },
    clear() {
      if (tex) tex.dispose();
      tex = null; video = null; aspect = 0;
      mat.map = null;
      mat.needsUpdate = true;
      group.visible = false;
    },
    dispose() {
      this.clear();
      mat.dispose();
      group.parent?.remove(group);
    },
  };
}
