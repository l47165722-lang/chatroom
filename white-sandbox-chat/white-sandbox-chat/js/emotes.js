// 이모트(제스처) · 리액션 파티클 · 상태 배지
// - 이모트는 posing.js 의 '포즈 프레임'을 시간에 따라 만들어요 → 미니미 · VRM · 일반 .glb 모두 같은 방식으로 움직여요.
// - 카메라가 없어도 쓸 수 있고, pos/{code}/{uid} 의 e(이모트 번호) · eq(순번)로 다른 사람 화면에 동기화돼요.
import * as THREE from 'three';
import { tr } from './i18n.js';

export const EMOTES = [
  { id: 1, name: 'wave', label: tr('손 흔들기'), icon: '👋', dur: 2.4 },
  { id: 2, name: 'clap', label: tr('박수'), icon: '👏', dur: 2.2 },
  { id: 3, name: 'nod', label: tr('끄덕끄덕'), icon: '🙂', dur: 1.6 },
  { id: 4, name: 'sit', label: tr('앉기'), icon: '🪑', dur: 0 }, // 0 = 움직이기 전까지 유지
  { id: 5, name: 'dance', label: tr('춤추기'), icon: '💃', dur: 0 },
  { id: 6, name: 'cheer', label: tr('환호'), icon: '🙌', dur: 2.2 },
];
export const emoteById = (id) => EMOTES.find((e) => e.id === id) || null;

export const REACTIONS = [
  { id: 1, emoji: '❤️', label: tr('하트'), cmd: ['heart', '하트'] },
  { id: 2, emoji: '👏', label: tr('박수'), cmd: ['clap', '박수'] },
  { id: 3, emoji: '🎉', label: tr('폭죽'), cmd: ['party', '폭죽', 'tada'] },
  { id: 4, emoji: '😂', label: tr('웃음'), cmd: ['lol', '웃음', 'ㅋㅋ'] },
  { id: 5, emoji: '👍', label: tr('좋아요'), cmd: ['like', '좋아요'] },
  { id: 6, emoji: '😮', label: tr('놀람'), cmd: ['wow', '놀람'] },
];
export const reactionById = (id) => REACTIONS.find((r) => r.id === id) || null;

// 채팅 명령: "/heart", "/wave" 등 → { kind: 'reaction' | 'emote', id }
export function parseCommand(text) {
  const m = /^\/(\S+)\s*$/.exec(String(text || '').trim());
  if (!m) return null;
  const c = m[1].toLowerCase();
  const r = REACTIONS.find((x) => x.cmd.includes(c));
  if (r) return { kind: 'reaction', id: r.id };
  const e = EMOTES.find((x) => x.name === c || x.label.replace(/\s/g, '') === c);
  if (e) return { kind: 'emote', id: e.id };
  return null;
}

// 저장 · 전송은 한국어 원문 그대로 하고, 보여 줄 때만 보는 사람의 언어로 바꿔요
export const STATUS_PRESETS = ['자리비움', '듣는 중', '작업 중', '잠시 음소거'];
export const statusText = (s) => (STATUS_PRESETS.includes(s) ? tr(s) : s);
export const STATUS_MAX = 16;
export const cleanStatus = (s) => String(s || '').replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, STATUS_MAX);

// ---------------------------------------------------------------- 이모트 → 포즈 프레임
const v = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const qe = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const DOWN = v(0, -1, 0);

// 앉은 자세(의자 · 바닥 공통): 허벅지는 앞으로, 정강이는 아래로, 손은 무릎 위
export function sitFrame(t = 0) {
  const sway = Math.sin(t * 1.2) * 0.02;
  return {
    lul: v(0.12, -0.05, 1), rul: v(-0.12, -0.05, 1),
    lll: v(0.04, -1, 0.15), rll: v(-0.04, -1, 0.15),
    lua: v(0.2, -0.9, 0.35), lla: v(0.05, -0.25, 1),
    rua: v(-0.2, -0.9, 0.35), rla: v(-0.05, -0.25, 1),
    torso: qe(0.08 + sway, 0, 0),
  };
}
// 누운 자세: 아바타 전체를 눕히고(room 에서 회전), 팔다리는 편하게
export function lieFrame(t = 0) {
  const b = Math.sin(t * 0.8) * 0.02;
  return {
    lul: v(0.05, -1, 0.04), rul: v(-0.05, -1, 0.04), lll: DOWN, rll: DOWN,
    lua: v(0.35, -0.9, 0.05 + b), lla: v(0.3, -0.9, 0.2),
    rua: v(-0.35, -0.9, 0.05 + b), rla: v(-0.3, -0.9, 0.2),
  };
}

/** t: 이모트 시작 후 경과(초). extra.bounce(위아래 통통) · extra.sway(좌우 기울기)는 뼈대가 없는 모델용 */
export function emoteFrame(id, t, extra = {}) {
  extra.bounce = 0; extra.sway = 0; extra.spin = 0;
  const s = Math.sin;
  switch (id) {
    case 1: { // 손 흔들기 (오른손)
      const w = s(t * 11) * 0.45;
      extra.sway = s(t * 5.5) * 0.04;
      return { rua: v(-0.55, 0.8, 0.15), rla: v(-0.05 + w, 1, 0.2), head: qe(0, -0.15, 0.08) };
    }
    case 2: { // 박수
      const c = (s(t * 14) + 1) / 2; // 0(벌림) ~ 1(맞닿음)
      extra.bounce = Math.abs(s(t * 7)) * 0.03;
      return {
        lua: v(0.45, -0.35, 0.85), lla: v(-0.25 - c * 0.6, 0.15, 1),
        rua: v(-0.45, -0.35, 0.85), rla: v(0.25 + c * 0.6, 0.15, 1),
        head: qe(-0.08, 0, 0),
      };
    }
    case 3: { // 끄덕끄덕
      const n = Math.max(0, s(t * 9)) * 0.35;
      extra.bounce = n * 0.05;
      return { head: qe(n, 0, 0), torso: qe(n * 0.15, 0, 0) };
    }
    case 4: return sitFrame(t);
    case 5: { // 춤
      const b = s(t * 7);
      extra.bounce = Math.abs(s(t * 7)) * 0.08;
      extra.sway = b * 0.12;
      extra.spin = s(t * 1.5) * 0.3;
      return {
        lua: v(0.7, 0.4 + b * 0.5, 0.2), lla: v(0.3, 0.9 + b * 0.3, 0.3),
        rua: v(-0.7, 0.4 - b * 0.5, 0.2), rla: v(-0.3, 0.9 - b * 0.3, 0.3),
        torso: qe(0, b * 0.25, b * 0.12), head: qe(0, -b * 0.2, -b * 0.15),
        lul: v(0.08 + Math.max(0, b) * 0.2, -1, Math.max(0, b) * 0.35), rul: v(-0.08 - Math.max(0, -b) * 0.2, -1, Math.max(0, -b) * 0.35),
      };
    }
    case 6: { // 환호
      const u = s(t * 9) * 0.2;
      extra.bounce = Math.abs(s(t * 6)) * 0.12;
      return { lua: v(0.45, 0.9, 0.1), lla: v(0.25 + u, 1, 0.1), rua: v(-0.45, 0.9, 0.1), rla: v(-0.25 - u, 1, 0.1), head: qe(-0.25, 0, 0) };
    }
    default: return null;
  }
}

// ---------------------------------------------------------------- 리액션 파티클 (스프라이트)
const texCache = new Map();
function emojiTexture(emoji) {
  if (texCache.has(emoji)) return texCache.get(emoji);
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '72px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  g.fillText(emoji, 48, 54);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(emoji, t);
  return t;
}

export class ReactionFX {
  constructor(scene, { max = 60 } = {}) {
    this.scene = scene;
    this.max = max;
    this.items = [];
    this.mats = new Map();
    this.enabled = true;
  }
  setLimit(max) { this.max = Math.max(0, max | 0); while (this.items.length > this.max) this.kill(0); }
  mat(emoji) {
    if (!this.mats.has(emoji)) this.mats.set(emoji, new THREE.SpriteMaterial({ map: emojiTexture(emoji), transparent: true, depthWrite: false }));
    return this.mats.get(emoji);
  }
  spawn(pos, emoji, count = 6) {
    if (!this.enabled || this.max <= 0) return;
    for (let i = 0; i < count; i++) {
      if (this.items.length >= this.max) this.kill(0);
      const s = new THREE.Sprite(this.mat(emoji).clone());
      const sc = 0.32 + Math.random() * 0.18;
      s.scale.set(sc, sc, sc);
      s.position.set(pos.x + (Math.random() - 0.5) * 0.5, pos.y + Math.random() * 0.2, pos.z + (Math.random() - 0.5) * 0.5);
      s.renderOrder = 5;
      this.scene.add(s);
      this.items.push({ s, life: 0, max: 1.4 + Math.random() * 0.5, vx: (Math.random() - 0.5) * 0.5, vy: 1.1 + Math.random() * 0.7, vz: (Math.random() - 0.5) * 0.5, delay: i * 0.06 });
    }
  }
  kill(i) {
    const it = this.items[i];
    if (!it) return;
    this.scene.remove(it.s);
    it.s.material.dispose();
    this.items.splice(i, 1);
  }
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.delay > 0) { it.delay -= dt; it.s.visible = false; continue; }
      it.s.visible = true;
      it.life += dt;
      if (it.life >= it.max) { this.kill(i); continue; }
      it.s.position.x += it.vx * dt;
      it.s.position.y += it.vy * dt;
      it.s.position.z += it.vz * dt;
      it.vy *= 1 - dt * 0.6;
      it.s.material.opacity = Math.min(1, (it.max - it.life) / 0.4);
    }
  }
  dispose() {
    while (this.items.length) this.kill(this.items.length - 1);
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }
}
