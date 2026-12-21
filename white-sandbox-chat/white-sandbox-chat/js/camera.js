// 3인칭 추적 카메라 + 1인칭 전환: 드래그 회전, 휠/핀치 줌, 리셋, 아바타 뒤를 부드럽게 따라감
import * as THREE from 'three';
import { loadCamSettings, saveCamSettings, CAM_DEFAULTS } from './settings.js';

const DEF = { pitch: 0.42, dist: 6.5 };
const LIM = { minPitch: 0.12, maxPitch: 1.35, minDist: 3, maxDist: 18 };
const FOV = { third: 45, first: 74 };

export class FollowCamera {
  constructor(camera, dom, { onTap, onHover } = {}) {
    this.camera = camera;
    this.dom = dom;
    this.settings = loadCamSettings(); // 마우스 감도 (localStorage 에 유지)
    this.onTap = onTap;
    this.onHover = onHover;
    this.yaw = Math.PI; // 카메라 위치 방향 (타깃 기준)
    this.pitch = DEF.pitch;
    this.dist = DEF.dist;
    this.cur = { yaw: this.yaw, pitch: this.pitch, dist: this.dist, look: 0 };
    this.fp = false; // 1인칭
    this.look = 0; // 1인칭 상하 시선(+ 위)
    this.target = new THREE.Vector3();
    this.lastUserRotate = -1e9;
    this.pointers = new Map();
    this.dragging = false;
    this.pinchStart = 0;
    this.pinchDist = 0;
    this._bind();
  }

  _bind() {
    const d = this.dom;
    d.style.touchAction = 'none';
    this._down = (e) => {
      d.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), button: e.button });
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
        this.pinchDist = this.dist;
        this.dragging = true;
      }
    };
    this._move = (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) { this.onHover?.(e.clientX, e.clientY); return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const cur = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinchStart > 0) this.dist = clamp(this.pinchDist * (this.pinchStart / cur), LIM.minDist, LIM.maxDist);
        return;
      }
      if (!this.dragging && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 6) this.dragging = true;
      if (this.dragging) {
        const k = this.settings.rotate, inv = this.settings.invertY ? -1 : 1;
        this.yaw -= dx * 0.008 * k;
        if (this.fp) this.look = clamp(this.look - dy * 0.006 * k * inv, -1.35, 1.35);
        else this.pitch = clamp(this.pitch + dy * 0.006 * k * inv, LIM.minPitch, LIM.maxPitch);
        this.lastUserRotate = performance.now();
      }
    };
    this._up = (e) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (!p) return;
      if (!this.dragging && e.type === 'pointerup' && performance.now() - p.t < 600) {
        this.onTap?.(e.clientX, e.clientY, { button: p.button, shift: e.shiftKey });
      }
      if (this.pointers.size === 0) this.dragging = false;
    };
    this._wheel = (e) => {
      e.preventDefault();
      if (this.fp) return;
      this.dist = clamp(this.dist * (1 + Math.sign(e.deltaY) * Math.min(0.25 * this.settings.zoom, Math.abs(e.deltaY) * 0.0015 * this.settings.zoom)), LIM.minDist, LIM.maxDist);
    };
    this._ctx = (e) => e.preventDefault();
    d.addEventListener('pointerdown', this._down);
    d.addEventListener('pointermove', this._move);
    d.addEventListener('pointerup', this._up);
    d.addEventListener('pointercancel', this._up);
    d.addEventListener('wheel', this._wheel, { passive: false });
    d.addEventListener('contextmenu', this._ctx);
  }

  dispose() {
    const d = this.dom;
    d.removeEventListener('pointerdown', this._down);
    d.removeEventListener('pointermove', this._move);
    d.removeEventListener('pointerup', this._up);
    d.removeEventListener('pointercancel', this._up);
    d.removeEventListener('wheel', this._wheel);
    d.removeEventListener('contextmenu', this._ctx);
  }

  // 감도 설정 변경 + 자동 저장
  setSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    saveCamSettings(this.settings);
  }
  resetSettings() {
    this.settings = { ...CAM_DEFAULTS };
    saveCamSettings(this.settings);
  }

  // 1인칭 ↔ 3인칭 (바라보던 방향은 그대로 이어져요)
  setFirstPerson(on) {
    on = !!on;
    if (on === this.fp) return;
    this.fp = on;
    this.look = 0;
    this.cur.look = 0;
    this.camera.fov = on ? FOV.first : FOV.third;
    this.camera.updateProjectionMatrix();
  }

  zoom(f) { this.dist = clamp(this.dist * f, LIM.minDist, LIM.maxDist); }

  // 아바타 바로 뒤 기본 시점으로
  reset(heading) {
    this.yaw = heading + Math.PI;
    this.pitch = DEF.pitch;
    this.dist = DEF.dist;
    this.lastUserRotate = -1e9;
  }

  // 카메라가 보는 수평 방향(앞/오른쪽) — WASD 이동 기준
  basis() {
    const f = new THREE.Vector3(-Math.sin(this.cur.yaw), 0, -Math.cos(this.cur.yaw));
    const r = new THREE.Vector3(-f.z, 0, f.x);
    return { forward: f, right: r };
  }

  update(dt, pos, heading, follow, eyeY = 1.2) {
    if (this.fp) {
      const k = Math.min(1, dt * 16);
      this.cur.yaw += angleDiff(this.yaw, this.cur.yaw) * k;
      this.cur.look += (this.look - this.cur.look) * k;
      this.target.copy(pos);
      const { yaw, look } = this.cur;
      const c = this.camera;
      const cl = Math.cos(look);
      const fx = -Math.sin(yaw) * cl, fz = -Math.cos(yaw) * cl;
      c.position.set(pos.x + fx * 0.12, pos.y + eyeY, pos.z + fz * 0.12);
      c.lookAt(c.position.x + fx, c.position.y + Math.sin(look), c.position.z + fz);
      return;
    }
    // 이동 중이고 최근에 직접 돌리지 않았다면 아바타 뒤로 천천히 돌아감
    if (follow && !this.dragging && performance.now() - this.lastUserRotate > 1800) {
      const want = heading + Math.PI;
      this.yaw += angleDiff(want, this.yaw) * Math.min(1, dt * 1.6);
    }
    const k = Math.min(1, dt * 8);
    this.cur.yaw += angleDiff(this.yaw, this.cur.yaw) * k;
    this.cur.pitch += (this.pitch - this.cur.pitch) * k;
    this.cur.dist += (this.dist - this.cur.dist) * k;
    this.target.lerp(pos, Math.min(1, dt * 7));
    const { yaw, pitch, dist } = this.cur;
    const c = this.camera;
    c.position.set(
      this.target.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      this.target.y + 0.7 + Math.sin(pitch) * dist,
      this.target.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    c.lookAt(this.target.x, this.target.y + 0.7, this.target.z);
  }

  snap(pos) {
    this.target.copy(pos);
    this.cur = { yaw: this.yaw, pitch: this.pitch, dist: this.dist, look: this.look };
  }
}

export function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
