// 블록 도구: 실행 취소(최대 50단계) · JSON 내보내기/불러오기(검증) · 방장 전용 로컬 슬롯
import { MAP_N, MAX_LEVEL, MAX_BLOCKS } from './world.js';
import { tr } from './i18n.js';

export const UNDO_MAX = 50;
const KEY_RE = /^([0-9]|1[0-9]|2[0-7])_[0-3]_([0-9]|1[0-9]|2[0-7])$/; // database.rules.json 과 같은 규칙
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const FILE_VERSION = 1;

// 내가 한 블록 변경만 기록해요: { key, before: 색|null, after: 색|null }
export class UndoStack {
  constructor(max = UNDO_MAX) { this.max = max; this.items = []; }
  push(op) {
    if (!op || op.before === op.after) return;
    this.items.push(op);
    if (this.items.length > this.max) this.items.shift();
  }
  pop() { return this.items.pop() || null; }
  remove(op) { const i = this.items.lastIndexOf(op); if (i >= 0) this.items.splice(i, 1); }
  get size() { return this.items.length; }
  clear() { this.items.length = 0; }
}

export const validKey = (k) => typeof k === 'string' && KEY_RE.test(k);
export const validColor = (c) => typeof c === 'string' && COLOR_RE.test(c);

// world.blocks(Map key -> {ix, iy, iz, c}) → 파일 객체
export function exportBlocks(blocks, meta = {}) {
  const list = [];
  for (const [k, b] of blocks) if (validKey(k) && validColor(b.c)) list.push([b.ix, b.iy, b.iz, b.c.toLowerCase()]);
  list.sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2]);
  return { app: 'chatroom-blocks', v: FILE_VERSION, at: new Date().toISOString(), ...meta, blocks: list };
}

/** 파일 내용 검증 → { map: Map(key -> color), skipped } . 형식이 틀리면 Error */
export function parseBlocks(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.blocks)) throw new Error(tr('블록 파일 형식이 아니에요'));
  if (data.v !== FILE_VERSION) throw new Error(tr('지원하지 않는 파일 버전이에요'));
  if (data.blocks.length > MAX_BLOCKS * 2) throw new Error(tr('블록 수가 너무 많아요'));
  const map = new Map();
  let skipped = 0;
  for (const b of data.blocks) {
    if (!Array.isArray(b) || b.length !== 4) { skipped++; continue; }
    const [ix, iy, iz, c] = b;
    const ok = [ix, iy, iz].every(Number.isInteger) && ix >= 0 && ix < MAP_N && iz >= 0 && iz < MAP_N && iy >= 0 && iy < MAX_LEVEL && validColor(c);
    if (!ok) { skipped++; continue; }
    map.set(`${ix}_${iy}_${iz}`, c.toLowerCase());
  }
  if (map.size > MAX_BLOCKS) throw new Error(tr`블록은 최대 ${MAX_BLOCKS}개까지예요 (파일: ${map.size}개)`);
  return { map, skipped };
}

// 현재 블록 → 파일 내용으로 바꾸는 multi-path 업데이트 (바뀐 칸만)
export function diffUpdate(code, current, next, uid) {
  const u = {};
  for (const k of current.keys()) if (!next.has(k)) u[`blocks/${code}/${k}`] = null;
  for (const [k, c] of next) if (current.get(k)?.c !== c) u[`blocks/${code}/${k}`] = { c, u: uid };
  return u;
}

export function readJsonFile(file, maxBytes = 512 * 1024) {
  if (!file) return Promise.reject(new Error(tr('파일이 없어요')));
  if (file.size > maxBytes) return Promise.reject(new Error(tr('파일이 너무 커요 (최대 512KB)')));
  return file.text().then((t) => { try { return JSON.parse(t); } catch { throw new Error(tr('JSON 형식이 아니에요')); } });
}

export function downloadJson(obj, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
