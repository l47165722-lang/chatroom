// 내 3D 파일 보관함: 사용자가 올린 .glb(아바타 · 맵) / .vrm(아바타)을 이 브라우저의 IndexedDB 에 저장합니다.
// - 이름은 언제든 바꿀 수 있고, 한 번 올린 파일은 지울 때까지 남아요.
// - 파일 자체는 서버로 올라가지 않아요(이 기기에서만 보임).
import { tr } from './i18n.js';
const DB_NAME = 'whiteSandbox.files';
const STORE = 'files';
const MAP_KEY = 'whiteSandbox.activeMap.v1';
export const MAX_BYTES = 60 * 1024 * 1024;
export const bus = new EventTarget();

let dbp = null;
function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const s = req.result.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('kind', 'kind');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}
const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
async function tx(mode, fn) {
  const db = await open();
  const t = db.transaction(STORE, mode);
  const out = await fn(t.objectStore(STORE));
  await new Promise((resolve, reject) => { t.oncomplete = resolve; t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); });
  return out;
}

export const isCustomId = (id) => typeof id === 'string' && /^u-[a-z0-9]{6,12}$/.test(id);
const newId = () => 'u-' + Math.random().toString(36).slice(2, 10).padEnd(8, '0');
const cleanName = (s) => String(s || '').replace(/\.(glb|gltf|vrm)$/i, '').replace(/\s+/g, ' ').trim().slice(0, 24);

// .glb · .vrm 첫 4바이트는 항상 'glTF' (.vrm 도 glTF 바이너리예요)
async function isGlb(file) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46;
}

export async function listFiles(kind) {
  const all = await tx('readonly', (s) => wrap(s.getAll()));
  return all
    .filter((f) => !kind || f.kind === kind)
    .map(({ id, kind: k, name, size, createdAt, fmt }) => ({ id, kind: k, name, size, createdAt, fmt: fmt || 'glb' }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function addFile(kind, file) {
  const fmt = /\.vrm$/i.test(file.name) ? 'vrm' : /\.glb$/i.test(file.name) ? 'glb' : null;
  if (!fmt) throw new Error(kind === 'avatar' ? tr('.glb 또는 .vrm 파일만 올릴 수 있어요') : tr('.glb 파일만 올릴 수 있어요'));
  if (fmt === 'vrm' && kind !== 'avatar') throw new Error(tr('.vrm 은 아바타 탭에서만 올릴 수 있어요'));
  if (file.size > MAX_BYTES) throw new Error(tr`파일이 너무 커요 (최대 ${MAX_BYTES / 1024 / 1024}MB)`);
  if (!(await isGlb(file))) throw new Error(tr`올바른 .${fmt} 파일이 아니에요`);
  const rec = {
    id: newId(), kind, name: cleanName(file.name) || (kind === 'map' ? tr('내 맵') : tr('내 아바타')),
    fmt, size: file.size, createdAt: Date.now(), blob: new Blob([await file.arrayBuffer()], { type: 'model/gltf-binary' }),
  };
  await tx('readwrite', (s) => wrap(s.add(rec)));
  bus.dispatchEvent(new Event('change'));
  const { blob, ...meta } = rec;
  return meta;
}

export async function renameFile(id, name) {
  const n = cleanName(name);
  if (!n) throw new Error(tr('이름을 입력해 주세요'));
  await tx('readwrite', async (s) => {
    const rec = await wrap(s.get(id));
    if (!rec) return;
    rec.name = n;
    await wrap(s.put(rec));
  });
  bus.dispatchEvent(new Event('change'));
  return n;
}

export async function removeFile(id) {
  await tx('readwrite', (s) => wrap(s.delete(id)));
  const u = urlCache.get(id);
  if (u) { URL.revokeObjectURL(u); urlCache.delete(id); }
  if (getActiveMap() === id) setActiveMap(null);
  bus.dispatchEvent(new Event('change'));
}

// 로더에 넘길 blob URL (파일 하나당 한 번만 만들어요)
const urlCache = new Map();
export async function getFileUrl(id) {
  if (urlCache.has(id)) return urlCache.get(id);
  const rec = await tx('readonly', (s) => wrap(s.get(id))).catch(() => null);
  if (!rec?.blob) return null;
  const u = URL.createObjectURL(rec.blob);
  urlCache.set(id, u);
  return u;
}
export async function getFileMeta(id) {
  const rec = await tx('readonly', (s) => wrap(s.get(id))).catch(() => null);
  return rec ? { id: rec.id, kind: rec.kind, name: rec.name, size: rec.size, fmt: rec.fmt || 'glb' } : null;
}

// 적용 중인 맵 (내 화면에만 적용되는 설정)
export const getActiveMap = () => { try { return localStorage.getItem(MAP_KEY) || null; } catch { return null; } };
export function setActiveMap(id) {
  try { id ? localStorage.setItem(MAP_KEY, id) : localStorage.removeItem(MAP_KEY); } catch { /* 저장 불가 환경은 무시 */ }
  bus.dispatchEvent(new Event('map'));
}

export const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
