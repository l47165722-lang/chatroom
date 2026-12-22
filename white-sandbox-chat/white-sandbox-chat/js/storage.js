// 아바타 공유 저장소 어댑터 — Firebase Storage 또는 Cloudflare R2(presigned URL)
// - 공유 아바타 id 는 's-' + 8자리. 실제 주소는 '주인 uid + id + 형식' 으로 이 코드가 직접 만들어요.
//   → 다른 사용자가 임의의 외부 URL 을 넣어 내 브라우저가 그 주소를 불러오게 만들 수 없어요(화이트리스트).
// - 받은 파일은 크기 · 'glTF' 매직 바이트를 확인한 뒤 blob URL 로 넘겨요.
// - 설정이 없거나 업로드가 실패하면 이 기기(IndexedDB) 저장으로 자동 폴백하고 안내해요.
import { SHARED_STORAGE, firebaseConfig } from './firebase-config.js';
import { app, auth, useEmulator, appCheckToken } from './firebase.js';
import { getFileUrl, getFileMeta, MAX_BYTES } from './library.js';
import { tr } from './i18n.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js';
const LINK_KEY = 'whiteSandbox.sharedLinks.v1'; // 내 로컬 파일 id ↔ 공유 id
export const isSharedId = (id) => typeof id === 'string' && /^s-[a-z0-9]{8}$/.test(id);
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const maxBytes = () => Math.min(MAX_BYTES, SHARED_STORAGE?.maxBytes || 30 * 1024 * 1024);

export function storageMode() {
  const m = SHARED_STORAGE?.mode;
  if (useEmulator) return 'off';
  if (m === 'firebase' && firebaseConfig.storageBucket) return 'firebase';
  if (m === 'r2' && /^https:\/\/[^/]+/.test(SHARED_STORAGE.r2?.presign || '') && /^https:\/\/[^/]+/.test(SHARED_STORAGE.r2?.publicBase || '')) return 'r2';
  return 'off';
}
// 공유 저장소가 실패한 적이 있으면 이번 세션에서는 다시 시도하지 않아요(반복 오류 방지)
let broken = false;
export const sharingAvailable = () => storageMode() !== 'off' && !broken;

// ---------------------------------------------------------------- 로컬 ↔ 공유 연결
function links() { try { return JSON.parse(localStorage.getItem(LINK_KEY) || '{}') || {}; } catch { return {}; } }
function saveLinks(m) { try { localStorage.setItem(LINK_KEY, JSON.stringify(m)); } catch { /* 저장 불가 */ } }
export const sharedIdFor = (localId) => links()[localId]?.id || null;
export const sharedFor = (localId) => { const v = links()[localId]; return v && isSharedId(v.id) ? { id: v.id, fmt: v.fmt === 'vrm' ? 'vrm' : 'glb' } : null; };
export function localIdFor(sharedId) {
  for (const [k, v] of Object.entries(links())) if (v?.id === sharedId) return k;
  return null;
}
export function forgetShared(localId) { const m = links(); delete m[localId]; saveLinks(m); }

// ---------------------------------------------------------------- 주소 (화이트리스트)
const path = (uid, id, fmt) => `avatars/${uid}/${id}.${fmt === 'vrm' ? 'vrm' : 'glb'}`;
function firebaseUrl(uid, id, fmt) {
  const b = firebaseConfig.storageBucket;
  return `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(b)}/o/${encodeURIComponent(path(uid, id, fmt))}?alt=media`;
}
function r2Url(uid, id, fmt) {
  return SHARED_STORAGE.r2.publicBase.replace(/\/+$/, '') + '/' + path(uid, id, fmt);
}
function allowed(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const mode = storageMode();
    if (mode === 'firebase') return u.origin === 'https://firebasestorage.googleapis.com' && u.pathname.startsWith(`/v0/b/${encodeURIComponent(firebaseConfig.storageBucket)}/o/`);
    if (mode === 'r2') return u.origin === new URL(SHARED_STORAGE.r2.publicBase).origin;
  } catch { /* 잘못된 주소 */ }
  return false;
}

async function isGlbBlob(blob) {
  const h = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  return h[0] === 0x67 && h[1] === 0x6c && h[2] === 0x54 && h[3] === 0x46; // 'glTF'
}

// ---------------------------------------------------------------- 읽기
const cache = new Map(); // `${uid}/${id}` -> Promise<{url, fmt}|null>
export function sharedAvatarUrl(owner, id, fmt) {
  if (!isSharedId(id) || !UID_RE.test(owner || '')) return Promise.resolve(null);
  fmt = fmt === 'vrm' ? 'vrm' : 'glb';
  const key = `${owner}/${id}/${fmt}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    // 내 아바타면 이 기기에 있는 원본을 먼저 써요 (네트워크 절약)
    if (owner === auth.currentUser?.uid) {
      const local = localIdFor(id);
      if (local) {
        const u = await getFileUrl(local).catch(() => null);
        if (u) return { url: u, fmt: (await getFileMeta(local))?.fmt || fmt };
      }
    }
    if (storageMode() === 'off') return null;
    const url = storageMode() === 'firebase' ? firebaseUrl(owner, id, fmt) : r2Url(owner, id, fmt);
    if (!allowed(url)) return null;
    const headers = {};
    if (storageMode() === 'firebase') {
      const tok = await auth.currentUser?.getIdToken?.().catch(() => null);
      if (tok) headers.Authorization = 'Firebase ' + tok;
      const ac = await appCheckToken();
      if (ac) headers['X-Firebase-AppCheck'] = ac;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 60000);
    try {
      const r = await fetch(url, { headers, signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) return null;
      const len = Number(r.headers.get('content-length') || 0);
      if (len > maxBytes()) return null;
      const blob = await r.blob();
      if (blob.size > maxBytes() || !(await isGlbBlob(blob))) return null;
      return { url: URL.createObjectURL(new Blob([blob], { type: 'model/gltf-binary' })), fmt };
    } catch { return null; } finally { clearTimeout(timer); }
  })();
  cache.set(key, p);
  p.then((v) => { if (!v) setTimeout(() => cache.delete(key), 30000); }); // 실패는 잠시 뒤 다시 시도할 수 있게
  return p;
}

// ---------------------------------------------------------------- 업로드
const newId = () => 's-' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

/** 로컬 파일을 공유 저장소에 올리고 공유 id 를 돌려줘요. 실패하면 Error (호출한 쪽에서 로컬 폴백 안내) */
export async function uploadShared(localId) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error(tr('로그인이 필요해요'));
  if (!sharingAvailable()) throw new Error(tr('공유 저장소가 설정되지 않았어요'));
  const prev = links()[localId];
  if (prev?.id) return { id: prev.id, fmt: prev.fmt };
  const meta = await getFileMeta(localId);
  const url = await getFileUrl(localId);
  if (!meta || !url) throw new Error(tr('파일을 찾을 수 없어요'));
  const blob = await (await fetch(url)).blob();
  if (blob.size > maxBytes()) throw new Error(tr`공유는 ${Math.round(maxBytes() / 1048576)}MB 이하 파일만 가능해요`);
  if (!(await isGlbBlob(blob))) throw new Error(tr('올바른 .glb/.vrm 파일이 아니에요'));
  const fmt = meta.fmt === 'vrm' ? 'vrm' : 'glb';
  const id = newId();
  try {
    if (storageMode() === 'firebase') {
      const { getStorage, ref, uploadBytes } = await import(SDK);
      await uploadBytes(ref(getStorage(app), path(uid, id, fmt)), blob, { contentType: 'model/gltf-binary', cacheControl: 'public, max-age=604800' });
    } else {
      const tok = await auth.currentUser.getIdToken();
      const r = await fetch(SHARED_STORAGE.r2.presign, {
        method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: path(uid, id, fmt), size: blob.size, contentType: 'model/gltf-binary' }),
      });
      const j = r.ok ? await r.json() : null;
      if (!j?.url || !/^https:\/\//.test(j.url)) throw new Error(tr('업로드 주소를 받지 못했어요'));
      const put = await fetch(j.url, { method: 'PUT', body: blob, headers: { 'Content-Type': 'model/gltf-binary' } });
      if (!put.ok) throw new Error('HTTP ' + put.status);
    }
  } catch (e) {
    broken = true;
    throw new Error(tr('공유 저장소에 올리지 못했어요 (') + (e?.code || e?.message || e) + ')');
  }
  const m = links();
  m[localId] = { id, fmt };
  saveLinks(m);
  return { id, fmt };
}

/** 로컬 파일을 지울 때 공유 저장소의 사본도 지워요 (Firebase 만 · 실패해도 무시) */
export async function deleteShared(localId) {
  const v = sharedFor(localId);
  forgetShared(localId);
  const uid = auth.currentUser?.uid;
  if (!v || !uid || storageMode() !== 'firebase') return;
  try {
    const { getStorage, ref, deleteObject } = await import(SDK);
    await deleteObject(ref(getStorage(app), path(uid, v.id, v.fmt)));
  } catch { /* 이미 없거나 권한 없음 */ }
}

/** 계정 삭제: 공유 저장소의 내 폴더를 비워요. 지우지 못한 파일이 있으면 false */
export async function deleteAllShared(uid) {
  const had = Object.values(links()).some((v) => isSharedId(v?.id));
  try { localStorage.removeItem(LINK_KEY); } catch { /* 저장 불가 */ }
  if (storageMode() !== 'firebase') return !(had && storageMode() === 'r2'); // R2 는 이 앱에서 지울 수 없어요
  try {
    const { getStorage, ref, listAll, deleteObject } = await import(SDK);
    const st = getStorage(app);
    st.maxOperationRetryTime = 8000;
    const { items } = await listAll(ref(st, `avatars/${uid}`));
    await Promise.all(items.map((i) => deleteObject(i)));
    return true;
  } catch { return !had; } // 저장소를 켜지 않은 프로젝트면 지울 파일도 없어요
}
