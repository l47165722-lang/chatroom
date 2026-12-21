// 방 세션: 3D 월드, 위치·채팅·블록·권한(방장/모더레이터) 동기화, 보이스
import * as THREE from 'three';
import {
  ref, set, update, remove, get, push, onValue, onChildAdded, onChildChanged, onChildRemoved,
  onDisconnect, serverTimestamp, query, limitToLast, off,
} from './firebase.js';
import { ICE_SERVERS } from './firebase-config.js';
import { $, $$, esc, toast, fmtTime, showModal, renderChoices, icon, setIcon, bindRange, paintRange, renderThemeGrid, setThemeGridValue, setPhoto, photoChip, copyText } from './ui.js';
import { createAvatar } from './avatar.js';
import { createWorld, THEMES, normalizeTheme, BLOCK_COLORS, MAP_N, MAX_LEVEL, MAX_BLOCKS, cellToWorld, worldToCell } from './world.js';
import { FollowCamera, angleDiff } from './camera.js';
import { Voice } from './voice.js';
import { isCustomId, getActiveMap, setActiveMap, getFileUrl, getFileMeta, bus as libBus } from './library.js';

const SPEED = 3.3;
const BUBBLE_MS = 6000;
const POS_INTERVAL = 100;
const HOST_GRACE_MS = 12000; // 방장이 사라진 뒤(새로고침·네트워크 끊김) 돌아올 때까지 기다려 주는 시간
const CHAT_PLACEHOLDER = 'Enter 를 눌러 채팅';

// 방을 지울 때 함께 정리할 경로 (참여자가 없을 때만 규칙이 허용해요)
const SIDE_KEYS = ['chat', 'blocks', 'bans', 'kicks', 'signal', 'mods', 'pos'];
export function emptyRoomPaths(code) {
  const p = { [`rooms/${code}`]: null };
  for (const k of SIDE_KEYS) p[`${k}/${code}`] = null;
  return p;
}
// 방이 이미 지워졌거나 일부만 지울 수 있는 상황에서도 가능한 만큼 정리
async function purgeRoomData(db, code) {
  await Promise.allSettled(SIDE_KEYS.map((k) => update(ref(db), { [`${k}/${code}`]: null })));
}

export class Room {
  constructor({ db, user, profile, code, onExit }) {
    this.db = db;
    this.uid = user.uid;
    this.profile = { ...profile };
    this.code = code;
    this.onExit = onExit;
    this.meta = null;
    this.members = {};
    this.mods = {};
    this.membersLoaded = false;
    this.bans = {};
    this.avatars = new Map(); // uid -> {av, label, nameEl, bubbleEl, target, ry, m, j, mic, sp}
    this.photoVer = new Map(); // uid -> 마지막으로 받은 사진 버전
    this.unsubs = [];
    this.bansUnsub = null;
    this.ac = new AbortController();
    this.keys = new Set();
    this.dpad = new Set();
    this.clickTarget = null;
    this.buildOn = false;
    this.buildMode = 'place';
    this.blockColor = BLOCK_COLORS[2];
    this.leaving = false;
    this.kicked = null;
    this.lastChatAt = 0;
    this.unread = 0;
    this.chatTab = false;
    this.fp = false;
    this.mapTok = 0;
    this.hostGoneT = null;
  }

  r(path) { return path ? ref(this.db, path) : ref(this.db); }
  listen(q, type, cb) {
    const fn = { value: onValue, added: onChildAdded, changed: onChildChanged, removed: onChildRemoved }[type];
    const unsub = fn(q, cb, (e) => { if (!this.leaving) console.warn('listen error', e.message); });
    this.unsubs.push(unsub);
  }

  // ---------------------------------------------------------------- 권한
  get isHost() { return this.meta?.hostUid === this.uid; }
  get isMod() { return !this.isHost && !!this.mods[this.uid]; }
  get canMod() { return this.isHost || this.isMod; }
  roleOf(id) {
    if (id === this.meta?.hostUid) return 'host';
    if (this.mods[id] && this.members[id]) return 'mod';
    return null;
  }
  liveMods() {
    return Object.entries(this.members)
      .filter(([id]) => this.mods[id] && id !== this.meta?.hostUid)
      .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0) || a[0].localeCompare(b[0]))
      .map(([id]) => id);
  }
  canKickTarget(t) {
    if (!this.meta || t === this.uid || t === this.meta.hostUid) return false;
    return this.isHost || (this.isMod && !this.mods[t]);
  }
  roleIcon(id) {
    const role = this.roleOf(id);
    return role ? icon('crown', 'sm crown' + (role === 'mod' ? ' mod' : '')) : '';
  }

  // ---------------------------------------------------------------- 입장
  async enter() {
    const { code, uid } = this;
    const rs = await get(this.r(`rooms/${code}`));
    if (!rs.exists()) throw new Error('방이 존재하지 않아요');
    this.meta = rs.val();

    this.world = createWorld($('#scene'), this.meta.theme, { onLoading: (on) => this.setMapLoading(on) });
    const spawn = this.world.findSpawn();
    this.me = { x: spawn.x, z: spawn.z, ry: Math.atan2(-spawn.x, -spawn.z), moving: false, jumps: 0 };

    // 보이스 수신함은 참여자 등록 '전에' 준비해요. (등록 후에 비우면 먼저 도착한 연결 신호가 사라져 소리가 안 들려요)
    this.voice = new Voice({
      db: this.db, code, uid, iceServers: ICE_SERVERS,
      onError: (m) => toast(m, 'err'),
    });
    await this.voice.init();

    // 참여자 등록 (보안 규칙이 차단·잠금 여부를 최종 확인)
    try {
      await set(this.r(`members/${code}/${uid}`), this.memberData());
    } catch (e) {
      this.voice?.stop();
      this.world.dispose();
      throw new Error('입장이 거부되었어요 (차단·잠금 상태이거나, Firebase 보안 규칙이 최신이 아닐 수 있어요)');
    }
    if (this.destroyed) return;
    await this.armDisconnect();
    await remove(this.r(`kicks/${code}/${uid}`)).catch(() => {});
    await this.writePos(true);
    if (this.destroyed) return;

    // 내 프로필 사진
    setPhoto(uid, this.profile.photo || null);

    // 내 아바타
    this.addAvatar(uid, this.memberData());
    const mine = this.avatars.get(uid);
    mine.av.group.position.set(this.me.x, 0, this.me.z);
    mine.av.group.rotation.y = this.me.ry;

    // 카메라
    this.cam = new FollowCamera(this.world.camera, this.world.canvas, {
      onTap: (x, y, o) => this.onTap(x, y, o),
      onHover: (x, y) => this.onHover(x, y),
    });
    this.cam.reset(this.me.ry);
    this.cam.snap(new THREE.Vector3(this.me.x, 0, this.me.z));

    this.bindUI();
    this.subscribe();
    this.applyMap();
    this.joinTs = Date.now();
    this.addSys('방에 입장했어요. 방 번호를 친구에게 알려 주세요.');
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  memberData() {
    const p = this.profile;
    const d = { name: p.nickname, color: p.color, ears: p.ears, acc: p.acc, model: p.model || 'mini', joinedAt: this.joinedAt || serverTimestamp() };
    if (p.photo) d.pv = p.pv || 1;
    return d;
  }

  async armDisconnect() {
    const { code, uid } = this;
    await onDisconnect(this.r(`members/${code}/${uid}`)).remove();
    await onDisconnect(this.r(`pos/${code}/${uid}`)).remove();
  }

  // ---------------------------------------------------------------- 구독
  subscribe() {
    const { code, uid } = this;

    this.listen(this.r(`rooms/${code}`), 'value', (s) => {
      if (!s.exists()) { if (!this.leaving) this.exit('방장이 나가 방이 닫혔어요', true); return; }
      const prev = this.meta;
      this.meta = s.val();
      if (prev && prev.hostUid !== this.meta.hostUid && this.meta.hostUid === uid) toast('방장 권한을 받았어요');
      if (prev) this.announceChanges(prev, this.meta);
      this.applyTheme();
      this.syncModSubs();
      this.renderTop();
      this.renderPeople();
      this.renderSettings();
      this.refreshRoles();
      this.applyLocks();
      this.checkHost();
    });

    this.listen(this.r(`mods/${code}`), 'value', (s) => {
      const prev = this.mods;
      this.mods = s.val() || {};
      const was = !!prev[uid], now = !!this.mods[uid];
      if (!was && now) toast('모더레이터로 임명되었어요');
      if (was && !now) setTimeout(() => { if (!this.leaving && !this.isHost && !this.mods[uid]) toast('모더레이터 권한이 해제되었어요'); }, 500);
      this.syncModSubs();
      this.refreshRoles();
      this.renderTop();
      this.renderPeople();
      this.renderSettings();
      this.applyLocks();
      this.checkHost();
    });

    this.listen(this.r(`members/${code}`), 'value', (s) => {
      const prev = this.members;
      this.members = s.val() || {};
      if (!this.joinedAt && this.members[uid]?.joinedAt) this.joinedAt = this.members[uid].joinedAt;
      if (this.membersLoaded) {
        for (const id of Object.keys(this.members)) if (!prev[id]) this.addSys(`${this.members[id].name} 님이 들어왔어요`);
        for (const id of Object.keys(prev)) if (!this.members[id] && id !== uid) this.addSys(`${prev[id].name} 님이 나갔어요`);
      }
      this.membersLoaded = true;
      if (!this.members[uid]) this.onSelfRemoved();
      // 아바타 동기화
      for (const [id, m] of Object.entries(this.members)) {
        if (!this.avatars.has(id)) this.addAvatar(id, m);
        else this.refreshAvatar(id, m);
        this.ensurePhoto(id, m);
      }
      for (const id of [...this.avatars.keys()]) if (!this.members[id] && id !== uid) this.removeAvatar(id);
      this.voice?.sync(Object.keys(this.members), Object.fromEntries(Object.entries(this.members).map(([k, v]) => [k, v.joinedAt])));
      this.refreshRoles();
      this.renderTop();
      this.renderPeople();
      this.renderSettings();
      this.checkHost();
    });

    const posRef = this.r(`pos/${code}`);
    const onPos = (s) => {
      if (s.key === uid) return;
      const p = s.val();
      const a = this.avatars.get(s.key);
      if (!a || !p) return;
      if (!a.target) { a.av.group.position.set(p.x, 0, p.z); a.av.group.rotation.y = p.r || 0; }
      a.target = { x: p.x, z: p.z };
      a.ry = p.r || 0;
      a.m = !!p.m;
      if (a.j !== undefined && p.j !== a.j) a.av.jump();
      a.j = p.j;
      a.mic = !!p.mic;
      a.sp = !!p.sp && !!p.mic;
      a.av.setSpeaking(a.sp);
      this.renderNametag(s.key);
      this.markSpeaking(s.key, a.sp, a.mic);
    };
    this.listen(posRef, 'added', onPos);
    this.listen(posRef, 'changed', onPos);

    this.listen(query(this.r(`chat/${code}`), limitToLast(80)), 'added', (s) => this.onChat(s.val()));

    const bRef = this.r(`blocks/${code}`);
    const onBlock = (s) => {
      const [ix, iy, iz] = s.key.split('_').map(Number);
      this.world.setBlock(s.key, { ix, iy, iz, c: s.val().c });
    };
    this.listen(bRef, 'added', onBlock);
    this.listen(bRef, 'changed', onBlock);
    this.listen(bRef, 'removed', (s) => this.world.setBlock(s.key, null));

    // 본인 차단 여부만 구독 (전체 차단 목록은 방장·모더레이터만 syncModSubs 에서 구독)
    this.listen(this.r(`bans/${code}/${uid}`), 'value', (s) => {
      if (!s.exists()) return;
      this.kicked = 'ban';
      this.exit('차단되어 퇴장했어요');
    });
    this.syncModSubs();

    this.listen(this.r(`kicks/${code}/${uid}`), 'value', (s) => {
      if (!s.exists()) return;
      const k = s.val();
      this.kicked = k.ban ? 'ban' : 'kick';
      this.exit(k.ban ? '강퇴·차단되었어요' : '강퇴되었어요');
    });

    // 네트워크가 잠깐 끊겼다 돌아오면 다시 참여자로 등록
    this.listen(this.r('.info/connected'), 'value', (s) => {
      if (s.val() === true && this.wasDisconnected && !this.leaving) this.rejoin();
      if (s.val() === false) this.wasDisconnected = true;
    });
  }

  // 방 설정이 바뀌면 채팅창에 알려 줘요
  announceChanges(a, b) {
    if ((a.desc || '') !== (b.desc || '') && b.desc) this.addSys(`방 소개 · ${b.desc}`);
    if (!!a.locked !== !!b.locked) this.addSys(b.locked ? '입장이 제한되었어요' : '입장 제한이 풀렸어요');
    if (!!a.chatLocked !== !!b.chatLocked) this.addSys(b.chatLocked ? '채팅이 잠겼어요 (방장·모더레이터만 가능)' : '채팅이 열렸어요');
    if (!!a.buildLocked !== !!b.buildLocked) this.addSys(b.buildLocked ? '블록 편집이 잠겼어요' : '블록 편집이 열렸어요');
    if (a.title !== b.title) this.addSys(`방 제목이 '${b.title}'(으)로 바뀌었어요`);
  }

  async onSelfRemoved() {
    if (this.leaving || this.rejoining) return;
    this.rejoining = true;
    await new Promise((r) => setTimeout(r, 600)); // 강퇴 신호가 먼저 도착할 시간
    this.rejoining = false;
    if (this.leaving || this.kicked || this.members[this.uid]) return;
    this.rejoin();
  }

  syncModSubs() {
    if (this.leaving || this.destroyed) return;
    if (this.canMod && !this.bansUnsub) {
      this.bansUnsub = onValue(this.r(`bans/${this.code}`), (s) => {
        this.bans = s.val() || {};
        this.renderSettings();
      }, (e) => { if (!this.leaving) console.warn('bans listen error', e.message); });
    } else if (!this.canMod && this.bansUnsub) {
      this.bansUnsub();
      this.bansUnsub = null;
      this.bans = {};
    }
  }

  async rejoin() {
    try {
      this.joinedAt = null;
      await set(this.r(`members/${this.code}/${this.uid}`), this.memberData());
      await this.armDisconnect();
      await this.writePos(true);
      this.wasDisconnected = false;
    } catch {
      if (!this.leaving) this.exit('연결이 끊겨 방에서 나왔어요');
    }
  }

  // ---------------------------------------------------------------- 방장 부재 처리
  // 방장이 사라지면(잠시 기다린 뒤): 모더레이터가 있으면 가장 먼저 들어온 모더레이터가 방장을 이어받고,
  // 없으면 남은 참여자 중 한 명이 방을 닫아요.
  checkHost() {
    if (!this.meta || !this.membersLoaded || this.leaving) return;
    if (this.members[this.meta.hostUid]) { clearTimeout(this.hostGoneT); this.hostGoneT = null; return; }
    if (this.hostGoneT) return;
    this.hostGoneT = setTimeout(() => { this.hostGoneT = null; this.resolveHostGone(); }, HOST_GRACE_MS);
  }
  async resolveHostGone() {
    if (this.leaving || !this.meta || this.members[this.meta.hostUid]) return;
    const retry = () => { if (!this.hostGoneT && !this.leaving) this.hostGoneT = setTimeout(() => { this.hostGoneT = null; this.resolveHostGone(); }, HOST_GRACE_MS / 2); };
    const mods = this.liveMods();
    try {
      if (mods.length) {
        if (mods[0] !== this.uid) { retry(); return; } // 순서가 아닌 사람은 기다려요
        await update(this.r(''), {
          [`rooms/${this.code}/hostUid`]: this.uid,
          [`rooms/${this.code}/hostName`]: this.profile.nickname,
          [`mods/${this.code}/${this.uid}`]: null,
        });
        return;
      }
      const first = Object.entries(this.members)
        .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0) || a[0].localeCompare(b[0]))[0]?.[0];
      if (first !== this.uid) { retry(); return; }
      // 접속이 끊긴 모더레이터의 흔적을 지워야 규칙이 폐쇄를 허용해요
      await Promise.allSettled(Object.keys(this.mods).filter((id) => !this.members[id]).map((id) => remove(this.r(`mods/${this.code}/${id}`))));
      await remove(this.r(`rooms/${this.code}`));
    } catch (e) {
      console.warn('host takeover', e.message);
      retry();
    }
  }

  // ---------------------------------------------------------------- 아바타
  modelFor(id, m) {
    // 내가 올린 .glb 는 내 기기에만 있어서, 다른 사람 화면에서는 미니미로 보여요
    return isCustomId(m.model) && id !== this.uid ? 'mini' : (m.model || 'mini');
  }
  addAvatar(id, m) {
    const av = createAvatar({ color: m.color, ears: m.ears, acc: m.acc, model: this.modelFor(id, m) });
    av.group.userData.avatarUid = id;
    av.setRole(this.roleOf(id));
    this.world.scene.add(av.group);
    if (id !== this.uid) {
      av.group.position.set(9999, 0, 9999); // 위치를 받을 때까지 숨김
    }
    const label = document.createElement('div');
    label.className = 'label';
    label.innerHTML = '<div class="bubbles"></div><div class="nametag"></div>';
    $('#labels').append(label);
    const a = { av, m: false, label, nameEl: label.querySelector('.nametag'), bubbleBox: label.querySelector('.bubbles'), target: null, ry: 0, mic: false, sp: false, name: m.name, color: m.color };
    this.avatars.set(id, a);
    this.renderNametag(id);
  }

  refreshAvatar(id, m) {
    const a = this.avatars.get(id);
    const changed = a.name !== m.name || a.color !== m.color;
    a.name = m.name;
    a.color = m.color;
    a.av.setProfile({ color: m.color, ears: m.ears, acc: m.acc, model: this.modelFor(id, m) });
    if (changed) this.renderNametag(id);
  }

  refreshRoles() {
    for (const [id, a] of this.avatars) {
      const role = this.roleOf(id);
      if (a.role !== role) { a.role = role; a.av.setRole(role); this.renderNametag(id); }
    }
  }

  removeAvatar(id) {
    const a = this.avatars.get(id);
    if (!a) return;
    this.world.scene.remove(a.av.group);
    a.av.dispose?.();
    a.label.remove();
    this.avatars.delete(id);
  }

  renderNametag(id) {
    const a = this.avatars.get(id);
    if (!a) return;
    const mic = a.mic ? `<span class="mic ${a.sp ? 'speaking' : ''}">${icon('mic', 'sm')}</span>` : '';
    a.nameEl.className = 'nametag' + (id === this.uid ? ' me' : '') + (a.sp ? ' talking' : '');
    a.nameEl.innerHTML = `${photoChip(id, a.name, a.color, 'sm')}${this.roleIcon(id)}${esc(a.name)}${mic}`;
  }

  // 다른 사람의 프로필 사진은 필요할 때만(버전이 바뀔 때) 가져와요
  ensurePhoto(id, m) {
    if (id === this.uid) return;
    if (!m.pv) {
      if (this.photoVer.has(id)) { this.photoVer.delete(id); setPhoto(id, null); }
      return;
    }
    if (this.photoVer.get(id) === m.pv) return;
    this.photoVer.set(id, m.pv);
    get(this.r(`users/${id}/photo`)).then((s) => { if (this.photoVer.get(id) === m.pv) setPhoto(id, s.val() || null); }).catch(() => {});
  }

  showBubble(id, text) {
    const a = this.avatars.get(id);
    if (!a) return;
    a.bubbleBox.innerHTML = '';
    const b = document.createElement('div');
    b.className = 'bubble';
    b.textContent = text;
    a.bubbleBox.append(b);
    clearTimeout(a.bubbleT1); clearTimeout(a.bubbleT2);
    a.bubbleT1 = setTimeout(() => b.classList.add('fade'), BUBBLE_MS);
    a.bubbleT2 = setTimeout(() => b.remove(), BUBBLE_MS + 450);
  }

  // ---------------------------------------------------------------- 맵 (방 테마 + 내 맵)
  applyTheme() {
    const t = normalizeTheme(this.meta?.theme);
    if (!this.world || this.world.theme === t) return;
    this.world.setTheme(t);
    const spot = this.world.freeSpot(this.me.x, this.me.z); // 새 소품에 끼지 않도록
    if (spot.x !== this.me.x || spot.z !== this.me.z) { this.me.x = spot.x; this.me.z = spot.z; this.posDirty = true; }
    this.clickTarget = null;
    this.world.marker.visible = false;
    toast(`맵이 '${THEMES.find((x) => x.id === t)?.label || t}'(으)로 바뀌었어요`);
  }

  // 내 3D 파일 보관함에서 고른 맵을 내 화면에만 적용해요 (null 이면 방 기본 맵)
  async applyMap() {
    const tok = ++this.mapTok;
    const id = getActiveMap();
    try {
      if (!id) { await this.world.setCustomMap(null); return; }
      const url = await getFileUrl(id);
      if (tok !== this.mapTok || this.destroyed) return;
      if (!url) { setActiveMap(null); toast('저장된 맵 파일을 찾을 수 없어요', 'err'); return; }
      const ok = await this.world.setCustomMap(url);
      if (!ok || tok !== this.mapTok || this.destroyed) return;
      const spot = this.world.freeSpot(this.me.x, this.me.z);
      this.me.x = spot.x; this.me.z = spot.z; this.posDirty = true;
      this.clickTarget = null;
      const meta = await getFileMeta(id);
      toast(`내 맵 '${meta?.name || '맵'}' 적용 · 나에게만 보여요`);
    } catch (e) {
      if (tok !== this.mapTok || this.destroyed) return;
      console.warn('[map]', e);
      toast('맵을 불러오지 못했어요: ' + (e?.message || e), 'err');
      setActiveMap(null);
    }
  }

  // 짧게 끝나는 로딩은 깜빡이지 않도록 150ms 뒤에 표시
  setMapLoading(on) {
    clearTimeout(this.mapLoadT);
    const el = $('#mapLoading');
    if (!el) return;
    if (!on) { el.hidden = true; return; }
    this.mapLoadT = setTimeout(() => { el.hidden = false; }, 150);
  }

  // ---------------------------------------------------------------- 채팅
  onChat(msg) {
    if (!msg) return;
    const el = document.createElement('div');
    el.className = 'msg';
    const color = this.members[msg.uid]?.color || '#999';
    el.innerHTML = `${photoChip(msg.uid, msg.name, color)}<span><span class="n" style="color:${shadeText(color)}">${esc(msg.name)}</span>${esc(msg.text)}<span class="tm">${fmtTime(msg.ts)}</span></span>`;
    this.appendLog(el);
    const fresh = !msg.ts || Date.now() - msg.ts < 15000;
    if (fresh && this.joinTs) this.showBubble(msg.uid, msg.text);
    if (!this.chatTab && fresh && this.joinTs && msg.uid !== this.uid) {
      this.unread++;
      $('#chatBadge').textContent = this.unread;
      $('#chatBadge').hidden = false;
    }
  }
  addSys(text) {
    const el = document.createElement('div');
    el.className = 'msg sys';
    el.textContent = text;
    this.appendLog(el);
  }
  appendLog(el) {
    const log = $('#chatLog');
    const atBottom = log.parentElement.scrollHeight - log.parentElement.scrollTop - log.parentElement.clientHeight < 60;
    log.append(el);
    while (log.children.length > 200) log.firstChild.remove();
    if (atBottom || this.chatTab) log.parentElement.scrollTop = log.parentElement.scrollHeight;
  }
  get chatBlocked() { return !!this.meta?.chatLocked && !this.canMod; }
  async sendChat(text) {
    text = text.trim().slice(0, 200);
    if (!text) return;
    if (this.chatBlocked) { toast('채팅이 잠겨 있어요', 'err'); return; }
    if (Date.now() - this.lastChatAt < 600) { toast('조금 천천히 보내 주세요'); return; }
    this.lastChatAt = Date.now();
    try {
      await push(this.r(`chat/${this.code}`), { uid: this.uid, name: this.profile.nickname, text, ts: serverTimestamp() });
    } catch (e) { toast('전송 실패: ' + e.message, 'err'); }
  }

  // ---------------------------------------------------------------- 권한 기능
  async kick(target, ban) {
    if (!this.canKickTarget(target)) return;
    const name = this.members[target]?.name || '참여자';
    if (!confirm(ban ? `${name} 님을 강퇴하고 재입장을 차단할까요?` : `${name} 님을 강퇴할까요?`)) return;
    const c = this.code;
    const u = {
      [`members/${c}/${target}`]: null,
      [`pos/${c}/${target}`]: null,
      [`kicks/${c}/${target}`]: { by: this.uid, ban: !!ban, ts: serverTimestamp() },
    };
    if (ban) u[`bans/${c}/${target}`] = { name, by: this.uid, ts: serverTimestamp() };
    try {
      await update(this.r(''), u);
      toast(ban ? `${name} 님을 강퇴·차단했어요` : `${name} 님을 강퇴했어요`);
    } catch (e) { toast('실패: ' + e.message, 'err'); }
  }
  async delegate(target) {
    if (!this.isHost || !this.members[target]) return;
    const name = this.members[target].name;
    if (!confirm(`${name} 님에게 방장 권한을 넘길까요?\n나는 일반 참여자가 돼요.`)) return;
    try {
      await update(this.r(''), {
        [`rooms/${this.code}/hostUid`]: target,
        [`rooms/${this.code}/hostName`]: name,
        [`mods/${this.code}/${target}`]: null,
      });
      toast(`${name} 님이 새 방장이 되었어요`);
    } catch (e) { toast('실패: ' + e.message, 'err'); }
  }
  async setMod(target, on) {
    if (!this.isHost || target === this.uid || !this.members[target]) return;
    const name = this.members[target].name;
    try {
      if (on) await set(this.r(`mods/${this.code}/${target}`), true);
      else await remove(this.r(`mods/${this.code}/${target}`));
      toast(on ? `${name} 님을 모더레이터로 임명했어요` : `${name} 님의 모더레이터 권한을 해제했어요`);
    } catch (e) { toast('실패: ' + e.message, 'err'); }
  }
  async unban(target) {
    try { await remove(this.r(`bans/${this.code}/${target}`)); toast('차단을 해제했어요'); } catch (e) { toast('실패: ' + e.message, 'err'); }
  }
  async setRoom(patch) {
    try { await update(this.r(`rooms/${this.code}`), patch); } catch (e) { toast('실패: ' + e.message, 'err'); this.renderSettings(); }
  }
  async closeRoom() {
    if (!this.isHost) return;
    if (!confirm('이 방을 닫을까요? 모든 참여자가 나가게 되고 되돌릴 수 없어요.')) return;
    showModal('settingsModal', false);
    this.leave('방을 닫았어요', false, true);
  }

  // 권한에 따라 채팅·블록 입력을 잠그거나 풀어요
  applyLocks() {
    const input = $('#chatInput');
    const blocked = this.chatBlocked;
    input.disabled = blocked;
    input.placeholder = blocked ? '채팅이 잠겨 있어요' : CHAT_PLACEHOLDER;
    if (blocked && document.activeElement === input) input.blur();
    if (this.buildBlocked && this.buildOn) this.toggleBuild();
    $('#buildBtn').title = this.buildBlocked ? '블록 편집이 잠겨 있어요' : '블록 모드 (B)';
    $('#buildBtn').classList.toggle('locked', this.buildBlocked);
  }
  get buildBlocked() { return !!this.meta?.buildLocked && !this.canMod; }

  // ---------------------------------------------------------------- 블록
  async onBuildTap(hit) {
    if (!hit) return;
    if (this.buildBlocked) { toast('블록 편집이 잠겨 있어요', 'err'); return; }
    const c = this.code;
    if (this.buildMode === 'place') {
      let cell = null;
      if (hit.type === 'tile') cell = { ix: hit.ix, iy: this.world.columnHeight(hit.ix, hit.iz), iz: hit.iz };
      else if (hit.type === 'block') {
        const n = hit.normal || new THREE.Vector3(0, 1, 0);
        if (n.y > 0.5) cell = { ix: hit.ix, iy: hit.iy + 1, iz: hit.iz };
        else cell = { ix: hit.ix + Math.round(n.x), iy: hit.iy, iz: hit.iz + Math.round(n.z) };
      }
      if (!cell) return;
      if (cell.ix < 0 || cell.iz < 0 || cell.ix >= MAP_N || cell.iz >= MAP_N || cell.iy >= MAX_LEVEL) { toast(`최대 ${MAX_LEVEL}층까지 쌓을 수 있어요`); return; }
      const key = `${cell.ix}_${cell.iy}_${cell.iz}`;
      if (this.world.blocks.has(key)) return;
      if (this.world.blocks.size >= MAX_BLOCKS) { toast('블록이 너무 많아요'); return; }
      if (cell.iy === 0) {
        const wx = cellToWorld(cell.ix), wz = cellToWorld(cell.iz);
        for (const a of this.avatars.values()) {
          const p = a.av.group.position;
          if (Math.abs(p.x - wx) < 0.8 && Math.abs(p.z - wz) < 0.8) { toast('아바타가 있는 자리에는 놓을 수 없어요'); return; }
        }
      }
      await set(this.r(`blocks/${c}/${key}`), { c: this.blockColor, u: this.uid }).catch((e) => toast(e.message, 'err'));
    } else if (hit.type === 'block') {
      if (this.buildMode === 'paint') await set(this.r(`blocks/${c}/${hit.key}`), { c: this.blockColor, u: this.uid }).catch((e) => toast(e.message, 'err'));
      else await remove(this.r(`blocks/${c}/${hit.key}`)).catch((e) => toast(e.message, 'err'));
    }
  }

  // ---------------------------------------------------------------- 입력
  // 1인칭에서는 카메라가 내 몸 안에 있으니 내 아바타는 클릭 대상에서 빼요
  avatarGroups() { return [...this.avatars].filter(([id]) => !(this.fp && id === this.uid)).map(([, a]) => a.av.group); }

  onTap(x, y, { button } = {}) {
    this.hideMenu();
    const hit = this.world.pick(x, y, this.buildOn ? [] : this.avatarGroups());
    if (this.buildOn) {
      if (button === 2 && hit?.type === 'block') { const m = this.buildMode; this.buildMode = 'erase'; this.onBuildTap(hit); this.buildMode = m; return; }
      this.onBuildTap(hit);
      return;
    }
    if (!hit) return;
    if (hit.type === 'avatar') { this.openMenu(hit.uid, x, y); return; }
    if (hit.type === 'tile' || hit.type === 'block') {
      let px = hit.point.x, pz = hit.point.z;
      if (hit.type === 'block') { px = cellToWorld(hit.ix); pz = cellToWorld(hit.iz); }
      this.clickTarget = { x: px, z: pz, stuck: 0 };
      this.world.marker.position.set(px, 0.02, pz);
      this.world.marker.visible = true;
    }
  }

  onHover(x, y) {
    const g = this.world.ghost;
    if (!this.buildOn || this.buildMode !== 'place') { g.visible = false; return; }
    const hit = this.world.pick(x, y);
    let cell = null;
    if (hit?.type === 'tile') cell = { ix: hit.ix, iy: this.world.columnHeight(hit.ix, hit.iz), iz: hit.iz };
    else if (hit?.type === 'block') {
      const n = hit.normal || { x: 0, y: 1, z: 0 };
      cell = n.y > 0.5 ? { ix: hit.ix, iy: hit.iy + 1, iz: hit.iz } : { ix: hit.ix + Math.round(n.x), iy: hit.iy, iz: hit.iz + Math.round(n.z) };
    }
    if (!cell || cell.iy >= MAX_LEVEL || cell.ix < 0 || cell.iz < 0 || cell.ix >= MAP_N || cell.iz >= MAP_N) { g.visible = false; return; }
    g.position.set(cellToWorld(cell.ix), cell.iy + 0.5, cellToWorld(cell.iz));
    g.material.color.set(this.blockColor === '#ffffff' ? '#2f6df6' : this.blockColor);
    g.visible = true;
  }

  openMenu(id, x, y) {
    const m = this.members[id];
    if (!m) return;
    const menu = $('#avatarMenu');
    const me = id === this.uid;
    let html = `<div class="h">${this.roleIcon(id)}${esc(m.name)}${me ? ' <small>(나)</small>' : ''}</div>`;
    if (me) html += `<button data-a="jump">${icon('up', 'sm')}점프</button><button data-a="profile">${icon('pencil', 'sm')}프로필 수정</button>`;
    else {
      html += `<button data-a="mention">${icon('chat', 'sm')}말 걸기</button><button data-a="goto">${icon('walk', 'sm')}옆으로 가기</button>`;
      if (this.isHost) {
        html += `<button data-a="mod" class="blue">${icon('shield', 'sm')}${this.mods[id] ? '모더레이터 해제' : '모더레이터 임명'}</button><button data-a="delegate">${icon('crown', 'sm')}방장 위임</button>`;
      }
      if (this.canKickTarget(id)) html += `<button data-a="kick" class="red">${icon('logout', 'sm')}강퇴</button><button data-a="ban" class="red">${icon('ban', 'sm')}강퇴 + 차단</button>`;
    }
    menu.innerHTML = html;
    menu.hidden = false;
    const rect = $('#roomScreen').getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, rect.width - 190)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, rect.height - menu.offsetHeight - 10)) + 'px';
    menu.onclick = (e) => {
      const act = e.target.closest('button')?.dataset.a;
      if (!act) return;
      this.hideMenu();
      if (act === 'jump') this.jump();
      if (act === 'profile') $('#meChip').click();
      if (act === 'mention') { const i = $('#chatInput'); if (!i.disabled) { i.value = `@${m.name} `; i.focus(); } }
      if (act === 'goto') {
        const p = this.avatars.get(id)?.av.group.position;
        if (p) this.clickTarget = { x: p.x + 0.8, z: p.z + 0.8, stuck: 0 };
      }
      if (act === 'mod') this.setMod(id, !this.mods[id]);
      if (act === 'delegate') this.delegate(id);
      if (act === 'kick') this.kick(id, false);
      if (act === 'ban') this.kick(id, true);
    };
  }
  hideMenu() { $('#avatarMenu').hidden = true; }

  jump() {
    const a = this.avatars.get(this.uid);
    if (a?.av.jump()) { this.me.jumps = (this.me.jumps + 1) % 1000; this.posDirty = true; }
  }

  toggleFirstPerson(force) {
    this.fp = typeof force === 'boolean' ? force : !this.fp;
    this.cam.setFirstPerson(this.fp);
    $('#roomScreen').classList.toggle('first-person', this.fp);
    const b = $('#fpBtn');
    b.classList.toggle('on', this.fp);
    b.setAttribute('aria-pressed', String(this.fp));
    b.title = this.fp ? '3인칭으로 돌아가기 (V)' : '1인칭 시점 (V)';
    if (this.fp) { this.world.ghost.visible = false; toast('1인칭 시점 · V 키로 돌아와요'); }
  }

  bindUI() {
    const sig = { signal: this.ac.signal };
    const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    this.fp = false;
    $('#roomScreen').classList.remove('first-person');
    $('#fpBtn').classList.remove('on');

    addEventListener('keydown', (e) => {
      if (this.leaving) return;
      if (typing()) {
        if (e.key === 'Escape') document.activeElement.blur();
        return;
      }
      if (document.querySelector('.modal:not([hidden])')) return; // 설정·프로필 창이 열려 있으면 게임 키는 무시
      if (e.key === 'Enter' || e.code === 'KeyT') {
        e.preventDefault();
        if (this.chatBlocked) { toast('채팅이 잠겨 있어요', 'err'); return; }
        $('#chatInput').focus();
        return;
      }
      if (e.code === 'Space') { e.preventDefault(); this.jump(); return; }
      if (e.code === 'KeyB') { this.toggleBuild(); return; }
      if (e.code === 'KeyV') { this.toggleFirstPerson(); return; }
      if (e.code === 'KeyR') { this.cam.reset(this.me.ry); return; }
      if (/^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(e.code)) { e.preventDefault(); this.keys.add(e.code); this.clickTarget = null; this.world.marker.visible = false; }
    }, sig);
    addEventListener('keyup', (e) => this.keys.delete(e.code), sig);
    addEventListener('blur', () => { this.keys.clear(); this.dpad.clear(); }, sig);
    addEventListener('resize', () => this.world.resize(), sig);
    addEventListener('pagehide', () => { this.leave(null, true); }, sig);

    // 채팅은 한 번 보내면 입력창에서 빠져나와요 → 바로 걸어 다닐 수 있고, 다시 치려면 Enter
    $('#chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const i = $('#chatInput');
      this.sendChat(i.value);
      i.value = '';
      i.blur();
    }, sig);
    $('#chatInput').onblur = () => { $('#chatInput').placeholder = this.chatBlocked ? '채팅이 잠겨 있어요' : CHAT_PLACEHOLDER; };
    $('#chatInput').onfocus = () => { $('#chatInput').placeholder = '메시지를 입력하고 Enter'; };

    $('#leaveBtn').onclick = () => this.leave(null);
    $('#jumpBtn').onclick = () => this.jump();
    $('#fpBtn').onclick = () => this.toggleFirstPerson();
    this.bindCameraPanel(sig);
    $('#buildBtn').onclick = () => this.toggleBuild();
    $('#micBtn').onclick = () => this.toggleMic();
    $('#spkBtn').onclick = () => this.toggleSpeaker();
    $('#settingsBtn').onclick = () => { this.renderSettings(); showModal('settingsModal'); };
    libBus.addEventListener('map', () => this.applyMap(), sig);

    // 사이드바 (왼쪽, 모바일에선 기본 닫힘)
    const scr = $('#roomScreen');
    scr.classList.toggle('side-closed', innerWidth <= 900);
    const resizeSoon = () => setTimeout(() => this.world.resize(), 230);
    $('#sideToggle').onclick = () => { scr.classList.toggle('side-closed'); resizeSoon(); };
    $('#sideClose').onclick = () => { scr.classList.add('side-closed'); resizeSoon(); };
    $$('.tabs button').forEach((b) => {
      b.onclick = () => this.setTab(b.dataset.tab);
    });
    this.setTab('people');

    // 블록 툴바
    $$('#buildModes button').forEach((b) => {
      b.onclick = () => {
        $$('#buildModes button').forEach((x) => x.classList.toggle('on', x === b));
        this.buildMode = b.dataset.mode;
        this.world.ghost.visible = false;
      };
    });
    renderChoices($('#blockColors'), BLOCK_COLORS.map((c) => ({ id: c })), this.blockColor, (v) => { this.blockColor = v; }, 'sw');

    this.bindSettings();

    // D-패드
    $$('#dpad button').forEach((b) => {
      const dir = b.dataset.dir;
      const on = (e) => { e.preventDefault(); this.dpad.add(dir); b.classList.add('on'); this.clickTarget = null; };
      const offf = () => { this.dpad.delete(dir); b.classList.remove('on'); };
      b.addEventListener('pointerdown', on, sig);
      b.addEventListener('pointerup', offf, sig);
      b.addEventListener('pointerleave', offf, sig);
      b.addEventListener('pointercancel', offf, sig);
    });

    // 바깥 클릭 시 메뉴 닫기
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#avatarMenu') && e.target.tagName !== 'CANVAS') this.hideMenu(); }, sig);

    // 조작 안내는 잠깐 보여 주고 사라져요
    const hint = $('#helpHint');
    hint.classList.remove('gone');
    clearTimeout(this.hintT);
    this.hintT = setTimeout(() => hint.classList.add('gone'), 7000);

    this.renderMicBtn();
    this.renderSpkBtn();
    $('#buildBtn').classList.remove('on');
    $('#buildBar').hidden = true;
    $('#chatLog').innerHTML = '';
  }

  // 방 설정 창: 방장은 전부, 모더레이터는 일부만 바꿀 수 있어요 (서버 규칙이 한 번 더 막아요)
  bindSettings() {
    const panes = $$('#settingsModal .pane');
    $$('#setTabs button').forEach((b) => {
      b.onclick = () => {
        $$('#setTabs button').forEach((x) => x.classList.toggle('on', x === b));
        panes.forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.pane; });
      };
    });
    $('#setTabs button[data-pane="general"]').click();

    const saveTitle = () => {
      const v = $('#sTitle').value.trim();
      if (!v) { toast('방 제목을 입력해 주세요', 'err'); return; }
      if (v !== this.meta.title) this.setRoom({ title: v.slice(0, 30) }).then(() => toast('방 제목을 바꿨어요'));
    };
    $('#sTitleSave').onclick = saveTitle;
    $('#sTitle').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); saveTitle(); } };
    const saveDesc = () => {
      const v = $('#sDesc').value.trim().slice(0, 60);
      if (v !== (this.meta.desc || '')) this.setRoom({ desc: v }).then(() => toast('방 소개를 바꿨어요'));
    };
    $('#sDescSave').onclick = saveDesc;
    $('#sDesc').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); saveDesc(); } };

    renderThemeGrid($('#sThemeChips'), THEMES, normalizeTheme(this.meta?.theme), (id) => this.setRoom({ theme: id }));
    $('#sLock').onchange = (e) => this.setRoom({ locked: e.target.checked });
    $('#sPrivate').onchange = (e) => this.setRoom({ isPrivate: e.target.checked });
    $('#sChatLock').onchange = (e) => this.setRoom({ chatLocked: e.target.checked });
    $('#sBuildLock').onchange = (e) => this.setRoom({ buildLocked: e.target.checked });
    bindRange($('#sMax'), (v) => { $('#sMaxLabel').textContent = v; });
    $('#sMax').onchange = (e) => {
      const n = Object.keys(this.members).length;
      const v = Math.max(+e.target.value, n);
      if (v !== +e.target.value) toast(`현재 ${n}명이 있어서 ${n}명보다 줄일 수 없어요`);
      this.setRoom({ maxUsers: v });
    };
    $('#sCopyCode').onclick = async () => toast((await copyText(this.code)) ? '방 번호를 복사했어요' : '복사하지 못했어요', '');
    $('#sCopyLink').onclick = async () => {
      const url = new URL(location.href);
      url.search = '?room=' + this.code;
      toast((await copyText(url.toString())) ? '초대 링크를 복사했어요' : '복사하지 못했어요');
    };
    $('#sCloseRoom').onclick = () => this.closeRoom();
  }

  // 카메라(마우스 감도) 팝오버: 값은 localStorage 에 자동 저장
  bindCameraPanel(sig) {
    const pop = $('#camPop'), btn = $('#camBtn');
    const setOpen = (open) => { pop.hidden = !open; btn.setAttribute('aria-expanded', String(open)); btn.classList.toggle('on', open); };
    btn.onclick = () => setOpen(pop.hidden);
    document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !e.target.closest('#camPop, #camBtn')) setOpen(false); }, sig);
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) setOpen(false); }, sig);

    const rot = $('#camRot'), zoom = $('#camZoom'), inv = $('#camInvert');
    const fmt = (v) => v.toFixed(1) + 'x';
    const sync = () => {
      const s = this.cam.settings;
      rot.value = s.rotate; zoom.value = s.zoom; inv.checked = s.invertY;
      paintRange(rot); paintRange(zoom);
      $('#camRotVal').textContent = fmt(s.rotate); $('#camZoomVal').textContent = fmt(s.zoom);
    };
    bindRange(rot, (v) => { this.cam.setSettings({ rotate: v }); $('#camRotVal').textContent = fmt(v); });
    bindRange(zoom, (v) => { this.cam.setSettings({ zoom: v }); $('#camZoomVal').textContent = fmt(v); });
    inv.onchange = () => this.cam.setSettings({ invertY: inv.checked });
    $('#camReset').onclick = () => this.cam.reset(this.me.ry);
    $('#camDefault').onclick = () => { this.cam.resetSettings(); sync(); toast('카메라 설정을 기본값으로 되돌렸어요'); };
    sync();
    setOpen(false);
  }

  setTab(tab) {
    this.chatTab = tab === 'chat';
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $('#peopleTab').hidden = tab !== 'people';
    $('#chatTab').hidden = tab !== 'chat';
    if (this.chatTab) {
      this.unread = 0;
      $('#chatBadge').hidden = true;
      const box = $('#chatTab');
      box.scrollTop = box.scrollHeight;
    }
  }

  toggleBuild() {
    if (!this.buildOn && this.buildBlocked) { toast('블록 편집이 잠겨 있어요', 'err'); return; }
    this.buildOn = !this.buildOn;
    $('#buildBtn').classList.toggle('on', this.buildOn);
    $('#buildBar').hidden = !this.buildOn;
    this.world.ghost.visible = false;
    if (this.buildOn) {
      if (this.fp) this.toggleFirstPerson(false); // 블록은 3인칭에서 편해요
      toast('블록 모드 · 바닥이나 블록을 눌러 보세요');
    }
  }

  async toggleMic() {
    const want = !this.voice.micOn;
    try {
      await this.voice.setMic(want);
    } catch (e) {
      toast('마이크를 사용할 수 없어요: ' + (e.name === 'NotAllowedError' ? '브라우저에서 마이크 권한을 허용해 주세요' : e.message), 'err');
    }
    this.renderMicBtn();
    this.posDirty = true;
  }
  toggleSpeaker() {
    this.voice.setSpeakerMuted(!this.voice.speakerMuted);
    this.renderSpkBtn();
  }
  renderMicBtn() {
    const on = !!this.voice?.micOn;
    const b = $('#micBtn');
    b.classList.toggle('live', on);
    if (!on) b.classList.remove('speaking');
    setIcon(b, on ? 'mic' : 'mic-off');
    b.title = on ? '마이크 끄기' : '마이크 켜기';
    b.setAttribute('aria-pressed', String(on));
  }
  renderSpkBtn() {
    const m = !!this.voice?.speakerMuted;
    const b = $('#spkBtn');
    b.classList.toggle('mute', m);
    setIcon(b, m ? 'vol-off' : 'vol');
    b.title = m ? '음소거 해제' : '스피커 음소거';
    b.setAttribute('aria-pressed', String(m));
  }

  // ---------------------------------------------------------------- 렌더 (DOM)
  renderTop() {
    if (!this.meta) return;
    const n = Object.keys(this.members).length;
    $('#rTitle').textContent = this.meta.title;
    $('#rLock').hidden = !this.meta.locked;
    $('#rCode').textContent = '#' + this.code;
    $('#rCount').textContent = `${n}/${this.meta.maxUsers}`;
    $('#rHost').textContent = this.meta.hostName || '';
    $('#peopleCount').textContent = n;
    const note = $('#roomNote');
    note.hidden = !this.meta.desc;
    note.textContent = this.meta.desc || '';

    const btn = $('#settingsBtn');
    btn.hidden = !this.canMod;
    btn.classList.toggle('mod', this.isMod);
    btn.title = this.isHost ? '방 설정 (방장)' : '방 설정 (모더레이터)';
    if (!this.canMod) showModal('settingsModal', false);
  }

  renderPeople() {
    const ul = $('#peopleList');
    if (!ul || !this.meta) return;
    const host = this.meta.hostUid;
    const rank = (id) => (id === host ? 2 : this.roleOf(id) === 'mod' ? 1 : 0);
    const list = Object.entries(this.members).sort((a, b) =>
      rank(b[0]) - rank(a[0]) || (b[0] === this.uid) - (a[0] === this.uid) || (a[1].joinedAt || 0) - (b[1].joinedAt || 0));
    ul.innerHTML = '';
    for (const [id, m] of list) {
      const a = this.avatars.get(id);
      const mic = id === this.uid ? this.voice?.micOn : a?.mic;
      const li = document.createElement('li');
      li.className = 'person';
      li.dataset.uid = id;
      li.innerHTML = `${photoChip(id, m.name, m.color)}
        <span class="nm">${this.roleIcon(id)}${esc(m.name)}${id === this.uid ? '<small>나</small>' : ''}</span>
        <span class="st ${mic ? 'on' : ''}" title="${mic ? '마이크 켜짐' : '마이크 꺼짐'}">${icon(mic ? 'mic' : 'mic-off', 'sm')}</span>`;
      const canKick = this.canKickTarget(id);
      if (id !== this.uid && (this.isHost || canKick)) {
        const acts = document.createElement('span');
        acts.className = 'acts';
        let h = '';
        if (this.isHost) h += `<button data-a="m" class="blue" title="${this.mods[id] ? '모더레이터 해제' : '모더레이터 임명'}">${icon('shield', 'sm')}</button><button data-a="d" title="방장 위임">${icon('crown', 'sm')}</button>`;
        if (canKick) h += `<button data-a="k" class="red" title="강퇴">${icon('logout', 'sm')}</button><button data-a="b" class="red" title="강퇴 + 차단">${icon('ban', 'sm')}</button>`;
        acts.innerHTML = h;
        acts.onclick = (e) => {
          const a2 = e.target.closest('button')?.dataset.a;
          if (a2 === 'm') this.setMod(id, !this.mods[id]);
          if (a2 === 'd') this.delegate(id);
          if (a2 === 'k') this.kick(id, false);
          if (a2 === 'b') this.kick(id, true);
        };
        li.append(acts);
      }
      ul.append(li);
    }
  }

  markSpeaking(id, sp, mic) {
    const li = $(`#peopleList li[data-uid="${CSS.escape(id)}"]`);
    if (!li) return;
    li.classList.toggle('speaking', !!sp);
    const st = li.querySelector('.st');
    if (st) { st.classList.toggle('on', !!mic); st.innerHTML = icon(mic ? 'mic' : 'mic-off', 'sm'); }
  }

  renderSettings() {
    if (!this.meta) return;
    const m = this.meta;
    const badge = $('#roleBadge');
    badge.className = 'role-badge ' + (this.isHost ? 'host' : this.isMod ? 'mod' : '');
    badge.innerHTML = this.isHost ? `${icon('crown', 'sm crown')}방장` : this.isMod ? `${icon('crown', 'sm crown mod')}모더레이터` : '';

    // 권한이 없는 항목은 흐리게 + 비활성화
    for (const el of $$('#settingsModal [data-perm]')) {
      const ok = el.dataset.perm === 'host' ? this.isHost : this.canMod;
      el.classList.toggle('locked', !ok);
      el.querySelectorAll('input,button').forEach((x) => { x.disabled = !ok; });
    }

    if (document.activeElement !== $('#sTitle')) $('#sTitle').value = m.title || '';
    if (document.activeElement !== $('#sDesc')) $('#sDesc').value = m.desc || '';
    $('#sCode').textContent = '#' + this.code;
    $('#sLock').checked = !!m.locked;
    $('#sPrivate').checked = !!m.isPrivate;
    $('#sChatLock').checked = !!m.chatLocked;
    $('#sBuildLock').checked = !!m.buildLocked;
    $('#sMax').value = m.maxUsers;
    paintRange($('#sMax'));
    $('#sMaxLabel').textContent = m.maxUsers;
    setThemeGridValue($('#sThemeChips'), normalizeTheme(m.theme));

    this.renderManageList();

    const ul = $('#banList');
    const entries = Object.entries(this.bans);
    ul.innerHTML = entries.length ? '' : '<li class="muted empty-li">차단한 사람이 없어요</li>';
    for (const [id, b] of entries) {
      const li = document.createElement('li');
      li.innerHTML = `<span>${icon('ban', 'sm')} ${esc(b.name || id.slice(0, 6))} <span class="muted tiny">${fmtTime(b.ts)}</span></span>`;
      const btn = document.createElement('button');
      btn.className = 'btn small';
      btn.textContent = '해제';
      btn.disabled = !this.canMod;
      btn.onclick = () => this.unban(id);
      li.append(btn);
      ul.append(li);
    }
  }

  renderManageList() {
    const ul = $('#manageList');
    if (!ul) return;
    const rank = (id) => (id === this.meta.hostUid ? 2 : this.roleOf(id) === 'mod' ? 1 : 0);
    const list = Object.entries(this.members).sort((a, b) => rank(b[0]) - rank(a[0]) || (a[1].joinedAt || 0) - (b[1].joinedAt || 0));
    ul.innerHTML = '';
    for (const [id, m] of list) {
      const li = document.createElement('li');
      const role = this.roleOf(id);
      li.innerHTML = `${photoChip(id, m.name, m.color)}<span class="nm">${this.roleIcon(id)}${esc(m.name)}${id === this.uid ? ' <small class="muted">(나)</small>' : ''}</span>`;
      if (id !== this.uid) {
        const acts = document.createElement('span');
        acts.className = 'acts';
        let h = '';
        if (this.isHost) h += `<button data-a="m" class="blue">${this.mods[id] ? '모더레이터 해제' : '모더레이터 임명'}</button><button data-a="d">방장 위임</button>`;
        if (this.canKickTarget(id)) h += `<button data-a="k" class="red">강퇴</button><button data-a="b" class="red">차단</button>`;
        if (!h && role) h = `<span class="muted tiny">${role === 'host' ? '방장' : '모더레이터'}</span>`;
        acts.innerHTML = h;
        acts.onclick = (e) => {
          const a2 = e.target.closest('button')?.dataset.a;
          if (a2 === 'm') this.setMod(id, !this.mods[id]);
          if (a2 === 'd') { this.delegate(id); showModal('settingsModal', false); }
          if (a2 === 'k') this.kick(id, false);
          if (a2 === 'b') this.kick(id, true);
        };
        li.append(acts);
      }
      ul.append(li);
    }
  }

  updateMyProfile(p) {
    this.profile = { ...p };
    setPhoto(this.uid, p.photo || null);
    update(this.r(`members/${this.code}/${this.uid}`), {
      name: p.nickname, color: p.color, ears: p.ears, acc: p.acc, model: p.model || 'mini', pv: p.photo ? (p.pv || 1) : null,
    }).catch(() => {});
    if (this.isHost) update(this.r(`rooms/${this.code}`), { hostName: p.nickname }).catch(() => {});
  }

  // ---------------------------------------------------------------- 루프
  loop(now) {
    if (this.destroyed) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.updateMe(dt);
    this.updateOthers(dt);
    this.voiceTick();
    this.world.update(dt);
    this.world.renderer.render(this.world.scene, this.world.camera);
    this.updateLabels();
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  updateMe(dt) {
    const k = this.keys, d = this.dpad;
    const f = (k.has('KeyW') || k.has('ArrowUp') || d.has('up') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') || d.has('down') ? 1 : 0);
    const r = (k.has('KeyD') || k.has('ArrowRight') || d.has('right') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') || d.has('left') ? 1 : 0);
    const me = this.me;
    let dir = null, follow = false;
    if (f || r) {
      const { forward, right } = this.cam.basis();
      dir = forward.multiplyScalar(f).add(right.multiplyScalar(r)).normalize();
      follow = f > 0 && r === 0;
      this.world.marker.visible = false;
    } else if (this.clickTarget) {
      const dx = this.clickTarget.x - me.x, dz = this.clickTarget.z - me.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.12) { this.clickTarget = null; this.world.marker.visible = false; }
      else { dir = new THREE.Vector3(dx / dist, 0, dz / dist); follow = true; }
    }
    let moved = 0;
    if (dir) {
      const ox = me.x, oz = me.z;
      let step = SPEED * dt;
      if (this.clickTarget) step = Math.min(step, Math.hypot(this.clickTarget.x - me.x, this.clickTarget.z - me.z));
      this.world.moveWithCollision(me, dir.x * step, dir.z * step);
      moved = Math.hypot(me.x - ox, me.z - oz);
      if (!this.fp) {
        const want = Math.atan2(dir.x, dir.z);
        me.ry = angleDiff(me.ry + angleDiff(want, me.ry) * Math.min(1, dt * 12), 0);
      }
      if (this.clickTarget && moved < step * 0.2) {
        this.clickTarget.stuck += dt;
        if (this.clickTarget.stuck > 0.4) { this.clickTarget = null; this.world.marker.visible = false; }
      }
    }
    // 1인칭: 몸이 항상 바라보는 방향을 향해요 (다른 사람 화면에서도 같은 쪽을 봐요)
    if (this.fp) {
      const { forward } = this.cam.basis();
      const face = Math.atan2(forward.x, forward.z);
      const dd = angleDiff(face, me.ry);
      if (Math.abs(dd) > 0.01) { me.ry = angleDiff(me.ry + dd * Math.min(1, dt * 14), 0); this.posDirty = true; }
    }
    const moving = moved > 0.0005;
    if (moving !== me.moving) { me.moving = moving; this.posDirty = true; }
    if (moving) this.posDirty = true;

    const a = this.avatars.get(this.uid);
    if (a) {
      a.av.group.position.set(me.x, 0, me.z);
      a.av.group.rotation.y = me.ry;
      a.av.group.visible = !this.fp;
      a.av.update(dt, moving);
      this.cam.update(dt, a.av.group.position, me.ry, follow && moving, a.av.eyeHeight + a.av.jumpY);
    }
    if (this.world.marker.visible) this.world.marker.rotation.y += dt * 2;

    const t = performance.now();
    if (this.posDirty && t - (this.lastPosAt || 0) > POS_INTERVAL) { this.lastPosAt = t; this.writePos(); }
  }

  writePos(force) {
    this.posDirty = false;
    const me = this.me;
    const p = {
      x: Math.round(me.x * 100) / 100, z: Math.round(me.z * 100) / 100, r: Math.round(me.ry * 100) / 100,
      m: me.moving ? 1 : 0, j: me.jumps, mic: !!this.voice?.micOn, sp: !!this.voice?.speaking,
    };
    return set(this.r(`pos/${this.code}/${this.uid}`), p).catch((e) => { if (force) throw e; });
  }

  updateOthers(dt) {
    for (const [id, a] of this.avatars) {
      if (id === this.uid || !a.target) continue;
      const g = a.av.group.position;
      const dx = a.target.x - g.x, dz = a.target.z - g.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 6) g.set(a.target.x, 0, a.target.z);
      else { const kk = Math.min(1, dt * 10); g.x += dx * kk; g.z += dz * kk; }
      a.av.group.rotation.y += angleDiff(a.ry, a.av.group.rotation.y) * Math.min(1, dt * 10);
      a.av.update(dt, a.m || dist > 0.05);
    }
  }

  voiceTick() {
    const sp = !!this.voice?.speaking;
    const a = this.avatars.get(this.uid);
    if (a && (a.sp !== sp || a.mic !== !!this.voice?.micOn)) {
      a.sp = sp;
      a.mic = !!this.voice?.micOn;
      a.av.setSpeaking(sp);
      this.renderNametag(this.uid);
      this.markSpeaking(this.uid, sp, a.mic);
      $('#micBtn').classList.toggle('speaking', sp && a.mic);
      this.posDirty = true;
    }
  }

  updateLabels() {
    const cam = this.world.camera;
    const w = this.world.canvas.clientWidth, h = this.world.canvas.clientHeight;
    const v = new THREE.Vector3();
    for (const [id, a] of this.avatars) {
      const g = a.av.group;
      v.set(g.position.x, a.av.headHeight + a.av.jumpY, g.position.z);
      v.project(cam);
      const hideSelf = this.fp && id === this.uid;
      const visible = !hideSelf && v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.3;
      a.label.style.display = visible ? '' : 'none';
      if (!visible) continue;
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      a.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      a.label.style.zIndex = String(1000 - Math.round(v.z * 1000));
    }
  }

  // ---------------------------------------------------------------- 퇴장
  // unloading: 새로고침·탭 닫기. 이때는 방장/모더레이터 상태를 건드리지 않아요(곧 돌아오면 그대로 이어져요).
  // forceClose: 방장이 '방 닫기'를 누른 경우.
  async leave(reason, unloading = false, forceClose = false) {
    if (this.leaving) return;
    this.leaving = true;
    const { code, uid } = this;
    const others = Object.entries(this.members).filter(([id]) => id !== uid)
      .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0) || a[0].localeCompare(b[0]));
    const wasHost = this.isHost, wasMod = !!this.mods[uid];
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.bansUnsub?.();
    this.bansUnsub = null;
    try {
      const u = { [`members/${code}/${uid}`]: null, [`pos/${code}/${uid}`]: null };
      if (!unloading) {
        if (wasMod) u[`mods/${code}/${uid}`] = null;
        if (wasHost && others.length) {
          const nextMod = forceClose ? null : others.find(([id]) => this.mods[id]);
          if (nextMod) { // 모더레이터가 있으면 방은 계속돼요: 가장 먼저 들어온 모더레이터가 방장
            u[`rooms/${code}/hostUid`] = nextMod[0];
            u[`rooms/${code}/hostName`] = nextMod[1].name;
            u[`mods/${code}/${nextMod[0]}`] = null;
          } else { // 모더레이터가 없으면 방 폐쇄
            u[`rooms/${code}`] = null;
          }
        }
      }
      await update(this.r(''), u);
      onDisconnect(this.r(`members/${code}/${uid}`)).cancel();
      onDisconnect(this.r(`pos/${code}/${uid}`)).cancel();
      if (!others.length) await update(this.r(''), emptyRoomPaths(code)).catch(() => {});
    } catch (e) { console.warn('leave', e.message); }
    if (unloading) return;
    this.destroy();
    this.onExit?.(reason);
  }

  // 강퇴·방 폐쇄 등으로 밖에서 쫓겨난 경우. cleanup=true 이면 내 흔적과 남은 방 데이터를 정리해요.
  exit(reason, cleanup = false) {
    if (this.leaving) return;
    this.leaving = true;
    this.destroy();
    if (cleanup) this.selfCleanup();
    this.onExit?.(reason);
  }
  async selfCleanup() {
    const { code, uid, db } = this;
    await update(ref(db), { [`members/${code}/${uid}`]: null, [`pos/${code}/${uid}`]: null, [`mods/${code}/${uid}`]: null }).catch(() => {});
    await purgeRoomData(db, code); // 마지막으로 나가는 사람의 정리만 규칙을 통과해요
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.unsubs.forEach((u) => u());
    this.bansUnsub?.();
    this.bansUnsub = null;
    this.ac.abort();
    this.voice?.stop();
    this.cam?.dispose();
    clearTimeout(this.mapLoadT); clearTimeout(this.hintT); clearTimeout(this.hostGoneT);
    $('#mapLoading').hidden = true;
    $('#roomScreen').classList.remove('first-person');
    $('#chatInput').disabled = false;
    for (const a of this.avatars.values()) { a.av.dispose?.(); a.label.remove(); clearTimeout(a.bubbleT1); clearTimeout(a.bubbleT2); }
    this.avatars.clear();
    $('#labels').innerHTML = '';
    this.world?.dispose();
    $('#scene').innerHTML = '';
    showModal('settingsModal', false);
    this.hideMenu();
  }
}

// 밝은 아바타 색은 글자로 읽기 어려우므로 진하게
function shadeText(hex) {
  const safe = typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#999999';
  const c = new THREE.Color(safe);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * 0.9 + 0.1), Math.min(hsl.l, 0.42));
  return '#' + c.getHexString();
}
