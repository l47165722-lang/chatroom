// 앱 진입점: 로그인 → 프로필 → 로비 → 방
import * as THREE from 'three';
import {
  auth, db, isConfigured, useEmulator, loginWithGoogle, emulatorLogin, onAuthStateChanged, signOut,
  ref, get, set, onValue, runTransaction, serverTimestamp, update, query, orderByChild, equalTo,
} from './firebase.js';
import { $, $$, esc, toast, showModal, loading, showScreen, renderChoices, renderThemeGrid, bindRange, icon, setPhoto, photoChip, imageToAvatarData, safePhotoUrl, safeColor } from './ui.js';
import { createAvatar, AVATAR_COLORS, EAR_TYPES, ACC_TYPES, DEFAULT_PROFILE } from './avatar.js';
import { createWorld, THEMES, normalizeTheme } from './world.js';
import { AVATAR_MODELS, avatarModel, avatarUrl, probeFile, disposeObject } from './assets.js';
import { Room, emptyRoomPaths } from './room.js';
import { listFiles, isCustomId, bus as libBus } from './library.js';
import { initLibraryUI, openLibrary } from './library-ui.js';
import { isSharedId, uploadShared, sharedFor, localIdFor, sharingAvailable, deleteShared } from './storage.js';

const state = {
  user: null,
  profile: null,
  room: null,
  joining: false,
  lobbyUnsubs: [],
  roomWatchers: new Map(),
  lobbyData: { rooms: {}, members: {}, bans: {} },
};

// ================= 로그인 =================
if (!isConfigured && !useEmulator) $('#configWarn').hidden = false;
if (useEmulator) $('#emuLogin').hidden = false;

$('#googleBtn').onclick = async () => {
  $('#loginError').hidden = true;
  if (!isConfigured && !useEmulator) { showLoginError('js/firebase-config.js 에 Firebase 설정을 먼저 입력해 주세요.'); return; }
  try { await loginWithGoogle(); } catch (e) { showLoginError(authErrorText(e)); }
};
$('#emuBtn').onclick = () => emulatorLogin($('#emuName').value.trim() || 'tester').catch((e) => showLoginError(e.message));

function showLoginError(t) { $('#loginError').textContent = t; $('#loginError').hidden = false; }
function authErrorText(e) {
  const m = {
    'auth/popup-closed-by-user': '로그인 창이 닫혔어요.',
    'auth/unauthorized-domain': '이 도메인이 Firebase 승인된 도메인에 없어요. (README 4단계 참고)',
    'auth/network-request-failed': '네트워크 오류가 발생했어요.',
  };
  return m[e.code] || `로그인 실패: ${e.message}`;
}

// 로그인 화면 배경: 챗룸 화이트 맵 + 미니미들이 아장아장
let hero = null;
function startHero() {
  if (hero) return;
  const el = $('#heroBg');
  const w = createWorld(el, 'white');
  const avs = [];
  const prof = [
    { color: '#ffb3c7', ears: 'cat', acc: 'ribbon' }, { color: '#a8e6ff', ears: 'bunny', acc: 'none' },
    { color: '#fff09e', ears: 'bear', acc: 'sprout' }, { color: '#c7c2ff', ears: 'fox', acc: 'flower' },
    { color: '#bdf2c0', ears: 'mouse', acc: 'beanie' },
  ];
  prof.forEach((p, i) => {
    const a = createAvatar(p);
    const ang = (i / prof.length) * Math.PI * 2;
    a.group.position.set(Math.cos(ang) * 2.4, 0, Math.sin(ang) * 2.4 + 1);
    a.setHost(i === 0);
    w.scene.add(a.group);
    avs.push({ a, ang, speed: 0.25 + i * 0.05 });
  });
  let t = 0, last = performance.now(), raf;
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    for (const v of avs) {
      v.ang += dt * v.speed;
      const x = Math.cos(v.ang) * 2.6, z = Math.sin(v.ang) * 2.6 + 1;
      v.a.group.rotation.y = Math.atan2(x - v.a.group.position.x, z - v.a.group.position.z);
      v.a.group.position.set(x, 0, z);
      v.a.update(dt, true);
      if (Math.random() < dt * 0.15) v.a.jump();
    }
    w.update(dt);
    w.camera.position.set(Math.sin(t * 0.05) * 9, 5.5, Math.cos(t * 0.05) * 9 + 1);
    w.camera.lookAt(0, 0.6, 1);
    w.renderer.render(w.scene, w.camera);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  const onResize = () => w.resize();
  addEventListener('resize', onResize);
  hero = { stop() { cancelAnimationFrame(raf); removeEventListener('resize', onResize); w.dispose(); } };
}
function stopHero() { hero?.stop(); hero = null; }

// ================= 인증 상태 =================
onAuthStateChanged(auth, async (user) => {
  state.user = user;
  if (!user) {
    await leaveRoomQuietly();
    stopLobby();
    showScreen('loginScreen');
    startHero();
    return;
  }
  stopHero();
  loading(true);
  try {
    const snap = await get(ref(db, `users/${user.uid}`));
    state.profile = snap.exists() ? { ...DEFAULT_PROFILE, ...snap.val() } : null;
  } catch (e) {
    console.error(e);
    toast('프로필을 불러오지 못했어요: ' + e.message, 'err');
  }
  loading(false);
  showScreen('lobbyScreen');
  startLobby();
  if (!state.profile || !validNick(state.profile.nickname)) {
    openProfile(true);
  } else {
    renderMe();
    // 공유 링크(?room=1234)로 들어온 경우 바로 입장
    const qRoom = new URLSearchParams(location.search).get('room');
    if (qRoom && /^\d{4}$/.test(qRoom)) joinRoom(qRoom);
  }
});

$('#logoutBtn').onclick = () => signOut(auth);

const validNick = (n) => typeof n === 'string' && n.trim().length >= 2 && n.trim().length <= 12;

function renderMe() {
  const p = state.profile;
  $('#meName').textContent = p?.nickname || '-';
  if (state.user) setPhoto(state.user.uid, p?.photo || null);
  $('#meAvatar').innerHTML = photoChip(state.user?.uid || 'me', p?.nickname || '?', p?.color);
}

// ================= 내 3D 파일 (아바타 · 맵) =================
initLibraryUI({
  getAvatarId: () => localModel(state.profile?.model),
  applyAvatar: applyAvatarModel,
  shareAvatar,
  onRemove: async (id) => {
    const s = sharedFor(id);
    if (s && state.profile?.model === s.id) await applyAvatarModel('mini');
    await deleteShared(id);
  },
});
$('#lobbyFiles').onclick = () => openLibrary('avatar');
$('#roomFiles').onclick = () => openLibrary('avatar');
$('#profileFiles').onclick = () => openLibrary('avatar');
libBus.addEventListener('change', () => { if (!$('#profileModal').hidden) renderModelGrid(); });

const toDb = (p) => {
  const o = { nickname: p.nickname, color: p.color, ears: p.ears, acc: p.acc, model: p.model || 'mini', updatedAt: serverTimestamp() };
  if (p.photo) { o.photo = p.photo; o.pv = p.pv || Date.now(); }
  if (isSharedId(p.model) && (p.mf === 'glb' || p.mf === 'vrm')) o.mf = p.mf;
  return o;
};
// 내 파일(u-…)을 공유 저장소에 올려 두었으면 공유 id(s-…)로 바꿔 저장해요 → 다른 사람 화면에도 보여요
function resolveModel(id) {
  if (isCustomId(id)) { const s = sharedFor(id); if (s) return { model: s.id, mf: s.fmt }; }
  if (isSharedId(id)) return { model: id, mf: state.profile?.mf === 'vrm' ? 'vrm' : 'glb' };
  return { model: id || 'mini', mf: null };
}
const localModel = (m) => (isSharedId(m) ? localIdFor(m) || m : m || 'mini');

async function shareAvatar(localId) {
  if (!sharingAvailable()) { toast('공유 저장소가 설정되지 않았어요 · 이 아바타는 이 기기에서만 보여요 (README 참고)', 'err'); return false; }
  try {
    loading(true);
    await uploadShared(localId);
  } catch (e) {
    toast(e.message + ' · 이 기기에만 저장돼요 (다른 사람에게는 미니미로 보여요)', 'err');
    return false;
  } finally { loading(false); }
  await applyAvatarModel(localId);
  return true;
}

// 프리셋의 외형(캐릭터 · 컬러 · 귀 · 장식)을 프로필에 반영
async function applyLook(look) {
  if (!state.profile) return;
  const next = { ...state.profile, color: look.color, ears: look.ears, acc: look.acc, model: look.model || 'mini', mf: look.mf || null };
  if (isCustomId(next.model)) Object.assign(next, resolveModel(next.model));
  try { await set(ref(db, `users/${state.user.uid}`), toDb(next)); } catch (err) { toast('외형을 바꾸지 못했어요: ' + err.message, 'err'); return; }
  state.profile = { ...next, updatedAt: Date.now() };
  renderMe();
  state.room?.updateMyProfile(state.profile);
}
// 보관함에서 고른 아바타를 프로필에 바로 반영
async function applyAvatarModel(id) {
  if (!state.profile) { toast('먼저 프로필을 만들어 주세요', 'err'); return; }
  const r = resolveModel(id);
  const next = { ...state.profile, model: r.model, mf: r.mf };
  try {
    await set(ref(db, `users/${state.user.uid}`), toDb(next));
  } catch (err) { toast('적용 실패: ' + err.message, 'err'); return; }
  state.profile = { ...next, updatedAt: Date.now() };
  renderMe();
  state.room?.updateMyProfile(state.profile);
  if (draft) { draft.model = id; renderModelGrid(); preview?.update(); }
  toast(id === 'mini' ? '기본 미니미로 바꿨어요'
    : isSharedId(r.model) ? '아바타를 적용했어요 · 모두에게 보여요'
      : isCustomId(r.model) ? `아바타를 적용했어요 · 다른 사람에게는 미니미로 보여요${sharingAvailable() ? " ('모두에게 공유'를 누르면 함께 보여요)" : ''}`
        : '아바타를 적용했어요');
}

// ================= 프로필 =================
let preview = null;
let draft = null;
function openProfile(required = false) {
  draft = { ...DEFAULT_PROFILE, ...(state.profile || {}) };
  draft.model = localModel(draft.model);
  draft.owner = state.user?.uid;
  if (!draft.nickname && state.user?.displayName) draft.nickname = state.user.displayName.slice(0, 12);
  $('#profileTitle').textContent = required ? '프로필 만들기' : '프로필';
  $('#profileCancel').hidden = required;
  $('#nickInput').value = draft.nickname;
  $('#profileError').hidden = true;
  paintPhotoPreview();
  renderModelGrid();
  renderChoices($('#colorSwatches'), AVATAR_COLORS.map((c) => ({ id: c })), draft.color, (v) => { draft.color = v; preview?.update(); }, 'sw');
  renderChoices($('#earChips'), EAR_TYPES, draft.ears, (v) => { draft.ears = v; preview?.update(); });
  renderChoices($('#accChips'), ACC_TYPES, draft.acc, (v) => { draft.acc = v; preview?.update(); });
  showModal('profileModal');
  startPreview();
}
function closeProfile() {
  showModal('profileModal', false);
  preview?.stop();
  preview = null;
}
$('#meChip').onclick = () => openProfile(false);

// 프로필 사진: 가운데를 정사각형으로 잘라 작게 줄여서 저장해요
function paintPhotoPreview() {
  const el = $('#photoPreview');
  const photo = safePhotoUrl(draft?.photo);
  el.classList.toggle('has', !!photo);
  el.style.backgroundImage = photo ? `url("${photo}")` : '';
  el.style.backgroundColor = safeColor(draft?.color);
  el.textContent = ($('#nickInput').value || draft?.nickname || '?').trim().slice(0, 1);
}
$('#photoInput').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    draft.photo = await imageToAvatarData(f);
    draft.pv = Date.now();
    paintPhotoPreview();
  } catch (err) { toast(err.message, 'err'); }
};
$('#photoClear').onclick = () => { draft.photo = null; draft.pv = null; paintPhotoPreview(); };
$('#nickInput').addEventListener('input', () => { if (!draft?.photo) paintPhotoPreview(); });
$('#profileCancel').onclick = closeProfile;
$('#profileForm').onsubmit = async (e) => {
  e.preventDefault();
  const nickname = $('#nickInput').value.trim();
  if (!validNick(nickname)) { $('#profileError').textContent = '닉네임은 2~12자로 입력해 주세요.'; $('#profileError').hidden = false; return; }
  const r = resolveModel(draft.model || 'mini');
  const next = { nickname, color: draft.color, ears: draft.ears, acc: draft.acc, model: r.model, mf: r.mf, photo: draft.photo || null, pv: draft.pv || null };
  try {
    await set(ref(db, `users/${state.user.uid}`), toDb(next));
    state.profile = { ...next, pv: next.photo ? (next.pv || Date.now()) : null, updatedAt: Date.now() };
    renderMe();
    state.room?.updateMyProfile(state.profile);
    closeProfile();
    toast('프로필을 저장했어요');
  } catch (err) {
    $('#profileError').textContent = '저장 실패: ' + err.message + (/permission/i.test(err.message) ? ' (database.rules.json 최신 규칙을 게시했는지 확인해 주세요)' : '');
    $('#profileError').hidden = false;
  }
};

const PACK_COLORS = { KayKit: ['#f1d9a8'], Kenney: ['#c5e6d6'], Quaternius: ['#d3d8f0'], '내 파일': ['#16150f'] };
async function renderModelGrid() {
  const grid = $('#modelGrid');
  grid.innerHTML = '';
  let mine = [];
  try { mine = (await listFiles('avatar')).map((f) => ({ id: f.id, label: f.name, pack: '내 파일', custom: true })); } catch { /* 저장소를 못 쓰는 환경이면 내 파일은 건너뛰어요 */ }
  if (!draft) return;
  for (const m of [...AVATAR_MODELS, ...mine]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = m.id;
    b.className = 'model-card' + (m.id === draft.model ? ' on' : '');
    const c = PACK_COLORS[m.pack] || ['#ffffff', '#cdd6e6'];
    b.innerHTML = `<span class="model-sw" style="background:${c[0]}${m.custom ? ';color:#fff' : ''}">${m.builtin ? icon('cube', 'sm') : esc(m.label.slice(0, 1))}</span><span class="model-name">${esc(m.label)}</span>${m.pack ? `<span class="model-pack">${esc(m.pack)}</span>` : ''}`;
    b.onclick = () => {
      draft.model = m.id;
      [...grid.children].forEach((x) => x.classList.toggle('on', x === b));
      $('#miniOptions').hidden = m.id !== 'mini';
      preview?.update();
    };
    grid.append(b);
    // 파일이 아직 없는 에셋은 흐리게 표시 (선택해도 미니미로 자동 대체)
    if (m.file) probeFile(avatarUrl(m)).then((ok) => { if (!ok) { b.classList.add('missing'); b.title = '파일이 없어요 (public/models/avatars/ 에 넣어 주세요) · 미니미로 대체돼요'; } });
  }
  $('#miniOptions').hidden = (draft.model || 'mini') !== 'mini';
}

function startPreview() {
  preview?.stop();
  const box = $('#avatarPreview');
  box.innerHTML = '';
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  box.append(renderer.domElement);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  cam.position.set(0, 1.0, 3.6);
  cam.lookAt(0, 0.62, 0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe5ee, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(2, 4, 3);
  sun.castShadow = true;
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.8, 0.12, 40), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  floor.position.y = -0.06;
  floor.receiveShadow = true;
  scene.add(floor);
  const av = createAvatar(draft);
  scene.add(av.group);
  const stateEl = $('#previewState');
  const stateText = { loading: '불러오는 중…', fallback: '파일이 없어 미니미로 표시돼요', ready: '', mini: '' };
  av.onModelState = (st) => { stateEl.textContent = stateText[st] || ''; stateEl.classList.toggle('warn', st === 'fallback'); };
  let raf, last = performance.now(), t = 0, camH = av.headHeight;
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    const s = box.clientWidth;
    if (renderer.domElement.width !== Math.round(s * renderer.getPixelRatio())) renderer.setSize(s, s, false);
    av.group.rotation.y = Math.sin(t * 0.8) * 0.7;
    av.update(dt, false);
    // 모델 키에 맞춰 카메라가 부드럽게 따라가요
    camH += (av.headHeight - camH) * Math.min(1, dt * 6);
    cam.position.set(0, camH * 0.64, Math.max(3.4, camH * 2.3));
    cam.lookAt(0, camH * 0.4, 0);
    renderer.render(scene, cam);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  box.onclick = () => av.jump();
  preview = {
    update() { av.setProfile(draft); },
    stop() {
      cancelAnimationFrame(raf);
      av.dispose?.();
      scene.remove(av.group);
      disposeObject(scene);
      renderer.dispose();
      renderer.forceContextLoss?.();
      box.innerHTML = '';
      $('#previewState').textContent = '';
    },
  };
}

// ================= 로비 =================
function startLobby() {
  stopLobby();
  const d = state.lobbyData;
  const uid = state.user?.uid;
  const q = query(ref(db, 'rooms'), orderByChild('isPrivate'), equalTo(false));
  const unsub = onValue(q, (s) => {
    d.rooms = s.val() || {};
    const liveCodes = new Set(Object.keys(d.rooms).filter((c) => /^\d{4}$/.test(c)));
    for (const [code, stop] of state.roomWatchers) {
      if (!liveCodes.has(code)) {
        stop();
        state.roomWatchers.delete(code);
        delete d.members[code];
        delete d.bans[code];
      }
    }
    for (const code of liveCodes) {
      if (state.roomWatchers.has(code)) continue;
      const mRef = ref(db, `members/${code}`);
      const bRef = uid ? ref(db, `bans/${code}/${uid}`) : null;
      const u1 = onValue(mRef, (ms) => { d.members[code] = ms.val() || {}; renderRooms(); }, (e) => console.warn('members', code, e.message));
      const u2 = bRef ? onValue(bRef, (bs) => { d.bans[code] = bs.exists(); renderRooms(); }, (e) => console.warn('bans', code, e.message)) : () => {};
      state.roomWatchers.set(code, () => { u1(); u2(); });
    }
    renderRooms();
  }, (e) => console.warn('rooms', e.message));
  state.lobbyUnsubs.push(unsub);
}
function stopLobby() {
  state.lobbyUnsubs.forEach((f) => f());
  state.lobbyUnsubs = [];
  for (const stop of state.roomWatchers.values()) stop();
  state.roomWatchers.clear();
  state.lobbyData = { rooms: {}, members: {}, bans: {} };
}

function renderRooms() {
  const { rooms, members, bans } = state.lobbyData;
  const uid = state.user?.uid;
  const list = $('#roomList');
  const now = Date.now();
  const items = Object.entries(rooms)
    .filter(([code]) => /^\d{4}$/.test(code) && code in members)
    .map(([code, r]) => ({ code, ...r, count: Object.keys(members[code] || {}).length, banned: !!bans[code] }))
    .filter((r) => {
      // 아무도 없는 방은 정리 (1분 이상 지난 경우)
      if (r.count === 0) {
        if (now - (r.createdAt || 0) > 60000) cleanupRoom(r.code);
        return false;
      }
      return !r.isPrivate;
    })
    .sort((a, b) => b.count - a.count || (b.createdAt || 0) - (a.createdAt || 0));
  $('#roomCount').textContent = items.length ? `${items.length}개` : '';
  if (!items.length) {
    list.innerHTML = '<div class="empty muted">열린 방이 없어요. 첫 방을 만들어 보세요</div>';
    return;
  }
  list.innerHTML = '';
  for (const r of items) {
    const full = r.count >= r.maxUsers;
    const blocked = r.banned || (r.locked && r.hostUid !== uid) || full;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'room surface' + (blocked ? ' disabled' : '');
    const th = THEMES.find((t) => t.id === normalizeTheme(r.theme)) || THEMES[0];
    const state = r.banned ? '차단됨' : full ? '가득 참' : r.locked ? '잠김' : '';
    el.innerHTML = `
      <span class="room-sw" style="background:linear-gradient(145deg, ${th.colors[0]}, ${th.colors[1]})"></span>
      <span class="room-body">
        <span class="t">${r.locked ? icon('lock', 'sm lock') : ''}<span class="tt">${esc(r.title)}</span></span>
        <span class="meta"><span class="code-pill">#${r.code}</span><span class="host">${icon('crown', 'sm crown')}${esc(r.hostName || '-')}</span><span class="theme-tag">${esc(th.label)}</span>${state ? `<span class="tag">${state}</span>` : ''}</span>
        ${r.desc ? `<span class="desc">${esc(r.desc)}</span>` : ''}
        <span class="bar"><i style="width:${Math.min(100, (r.count / r.maxUsers) * 100)}%"></i></span>
      </span>
      <span class="room-count">${icon('users', 'sm')}${r.count}/${r.maxUsers}</span>`;
    el.onclick = () => joinRoom(r.code);
    list.append(el);
  }
}

const cleaning = new Set();
async function cleanupRoom(code) {
  if (cleaning.has(code)) return;
  cleaning.add(code);
  try { await update(ref(db), emptyRoomPaths(code)); } catch { /* 다른 사람이 들어왔거나 이미 정리됨 */ }
  cleaning.delete(code);
}

// 방 번호로 입장
$('#codeForm').onsubmit = (e) => {
  e.preventDefault();
  const code = $('#codeInput').value.trim();
  if (!/^\d{4}$/.test(code)) { toast('4자리 숫자 방 번호를 입력해 주세요', 'err'); return; }
  joinRoom(code);
};
$('#codeInput').oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); };

// ================= 방 만들기 =================
let newTheme = 'white';
$('#openCreate').onclick = () => {
  if (!state.profile) { openProfile(true); return; }
  $('#cTitle').value = `${state.profile.nickname}의 챗룸`;
  $('#cPrivate').checked = false;
  $('#cMax').value = 8; $('#cMaxLabel').textContent = '8';
  $('#createError').hidden = true;
  renderThemeGrid($('#themeChips'), THEMES, newTheme, (v) => { newTheme = v; });
  paintCMax();
  showModal('createModal');
};
const paintCMax = () => $('#cMax').dispatchEvent(new Event('input'));
bindRange($('#cMax'), (v) => { $('#cMaxLabel').textContent = v; });
$$('[data-close]').forEach((b) => { b.onclick = () => { b.closest('.modal').hidden = true; }; });

$('#createForm').onsubmit = async (e) => {
  e.preventDefault();
  const title = $('#cTitle').value.trim();
  if (!title) return;
  const uid = state.user.uid;
  const room = {
    title, theme: newTheme, maxUsers: +$('#cMax').value, locked: false, isPrivate: $('#cPrivate').checked,
    hostUid: uid, hostName: state.profile.nickname, createdAt: serverTimestamp(),
  };
  loading(true);
  try {
    let code = null;
    for (let i = 0; i < 15 && !code; i++) {
      const c = String(Math.floor(1000 + Math.random() * 9000));
      const res = await runTransaction(ref(db, `rooms/${c}`), (cur) => (cur === null ? room : undefined), { applyLocally: false });
      if (res.committed) code = c;
    }
    if (!code) throw new Error('빈 방 번호를 찾지 못했어요. 다시 시도해 주세요.');
    showModal('createModal', false);
    await enterRoom(code);
  } catch (err) {
    $('#createError').textContent = '방 만들기 실패: ' + err.message + (/permission/i.test(err.message) ? ' (새 테마를 쓰려면 database.rules.json 최신 규칙을 게시해야 해요)' : '');
    $('#createError').hidden = false;
  } finally {
    loading(false);
  }
};

// ================= 방 입장 / 퇴장 =================
async function joinRoom(code) {
  if (state.joining) return;
  if (!state.profile) { openProfile(true); return; }
  state.joining = true;
  loading(true);
  try {
    const [rs, bs, ms] = await Promise.all([
      get(ref(db, `rooms/${code}`)), get(ref(db, `bans/${code}/${state.user.uid}`)), get(ref(db, `members/${code}`)),
    ]);
    if (!rs.exists()) throw new Error(`#${code} 방을 찾을 수 없어요`);
    const r = rs.val();
    if (bs.exists()) throw new Error('방장에 의해 차단된 방이라 입장할 수 없어요');
    const isMember = ms.hasChild(state.user.uid);
    if (r.locked && r.hostUid !== state.user.uid && !isMember) throw new Error('방장이 입장을 제한(잠금)한 방이에요');
    if (ms.size >= r.maxUsers && !isMember) throw new Error(`방이 가득 찼어요 (${ms.size}/${r.maxUsers})`);
    await enterRoom(code);
  } catch (e) {
    toast(e.message, 'err');
  } finally {
    state.joining = false;
    loading(false);
  }
}

async function enterRoom(code) {
  await leaveRoomQuietly();
  stopLobby();
  showScreen('roomScreen');
  const room = new Room({
    db, user: state.user, profile: state.profile, code, onApplyLook: applyLook,
    onExit: (reason) => {
      state.room = null;
      if (reason) toast(reason, reason.includes('강퇴') || reason.includes('차단') ? 'err' : '');
      history.replaceState(null, '', location.pathname + (useEmulator ? '?emulator=1' : ''));
      if (state.user) { showScreen('lobbyScreen'); startLobby(); }
    },
  });
  state.room = room;
  try {
    await room.enter();
    const q = new URLSearchParams(location.search);
    q.set('room', code);
    history.replaceState(null, '', '?' + q.toString());
  } catch (e) {
    state.room = null;
    room.destroy();
    showScreen('lobbyScreen');
    startLobby();
    throw e;
  }
}

async function leaveRoomQuietly() {
  if (state.room) { await state.room.leave(null).catch(() => {}); state.room = null; }
}
