// 방 세션: 3D 월드, 위치(Y축 포함)·채팅·블록·권한(방장/모더레이터) 동기화,
// 보이스 · 영상 · 화면 공유 · 모션 트래킹 · 이모트 · 리액션 · 상태 배지
import * as THREE from 'three';
import {
  ref, set, update, remove, get, push, onValue, onChildAdded, onChildChanged, onChildRemoved,
  onDisconnect, serverTimestamp, query, limitToLast,
} from './firebase.js';
import { $, $$, esc, toast, fmtTime, showModal, renderChoices, icon, setIcon, bindRange, paintRange, renderThemeGrid, setThemeGridValue, setPhoto, photoChip, copyText, safeColor } from './ui.js';
import { createAvatar, JUMP_V, GRAVITY } from './avatar.js';
import { createWorld, THEMES, normalizeTheme, BLOCK_COLORS, MAP_N, MAX_LEVEL, MAX_BLOCKS, MAX_Y, BODY_H, cellToWorld } from './world.js';
import { FollowCamera, angleDiff } from './camera.js';
import { Voice } from './voice.js';
import { AudioMixer } from './spatial.js';
import { CameraSource, resolveIceServers, hasTurn, micErrorText, hasMedia } from './media.js';
import { ScreenShare } from './screen.js';
import { Tracker } from './tracking.js';
import { Joystick } from './joystick.js';
import { setGlassLite } from './glass.js';
import { ChatBox, ChatThrottle, throttleMessage } from './chatbox.js';
import { EMOTES, REACTIONS, emoteById, reactionById, parseCommand, STATUS_PRESETS, statusText, cleanStatus, ReactionFX } from './emotes.js';
import { encodePose, decodePose } from './posing.js';
import { UndoStack, exportBlocks, parseBlocks, diffUpdate, readJsonFile, downloadJson } from './blocktools.js';
import { initPrefs } from './prefs-ui.js';
import { openReport } from './report.js';
import { isSharedId } from './storage.js';
import {
  loadAV, loadVolumes, saveVolumes, loadHidden, saveHidden, loadStatus, saveStatus,
  loadTracking, saveTracking, loadGfx, saveGfx, resolveGfx, saveAV, loadBlockSlots, saveBlockSlots, BLOCK_SLOTS,
} from './settings.js';
import { isCustomId, getActiveMap, setActiveMap, getFileUrl, getFileMeta, bus as libBus } from './library.js';
import { tr, LOCALE } from './i18n.js';

const SPEED = 3.3;
const BUBBLE_MS = 6000;
const POS_INTERVAL = 100;
const HOST_GRACE_MS = 12000; // 방장이 사라진 뒤(새로고침·네트워크 끊김) 돌아올 때까지 기다려 주는 시간
const CHAT_PLACEHOLDER = tr('Enter 를 눌러 채팅');
const CHAT_HISTORY = 50; // 입장할 때 불러오는 최근 메시지 수
const R = 0.28; // 몸 반지름 (충돌)
const TERMINAL_V = 22;
const REACT_GAP_MS = 700;
const EAR_Y = 1.15; // 공간 오디오: 귀 · 입 높이

const num = (v, a, b, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d);
const int = (v, a, b) => (Number.isInteger(v) && v >= a && v <= b ? v : 0);

// 방을 지울 때 함께 정리할 경로 (참여자가 없을 때만 규칙이 허용해요)
const SIDE_KEYS = ['chat', 'chatRate', 'blocks', 'bans', 'kicks', 'signal', 'mods', 'pos', 'screen', 'seats', 'left'];
// 방 번호: 공개방은 숫자 4자리, 비공개방은 추측하기 어려운 영문 소문자 · 숫자 8자리
export const ROOM_CODE_RE = /^([0-9]{4}|[a-z0-9]{8})$/;
const LISTEN = { value: onValue, added: onChildAdded, changed: onChildChanged, removed: onChildRemoved };
const isDenied = (e) => /permission/i.test(e?.message || '');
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
  constructor({ db, user, profile, code, onExit, onApplyLook }) {
    this.db = db;
    this.user = user;
    this.uid = user.uid;
    this.profile = { ...profile };
    this.code = code;
    this.onExit = onExit;
    this.onApplyLook = onApplyLook;
    this.meta = null;
    this.members = {};
    this.mods = {};
    this.membersLoaded = false;
    this.bans = {};
    this.avatars = new Map(); // uid -> {av, label, nameEl, bubbleBox, target, ry, m, j, mic, sp, cam, seat, eq, rq}
    this.photoVer = new Map(); // uid -> 마지막으로 받은 사진 버전
    this.unsubs = [];
    this.lost = new Set(); // 서버가 취소한 구독
    this.chatSeen = new Set(); // 이미 보여 준 채팅 (구독을 되살릴 때 중복 방지)
    this.bansUnsub = null;
    this.ac = new AbortController();
    this.keys = new Set();
    this.stick = null; // 모바일 조이스틱 (bindUI)
    this.perf = { ms: 0, n: 0, base: 0, scale: 1, slow: 0, lite: false };
    this.clickTarget = null;
    this.buildOn = false;
    this.buildMode = 'place';
    this.blockColor = BLOCK_COLORS[2];
    this.leaving = false;
    this.kicked = null;
    this.fp = false;
    this.mapTok = 0;
    this.hostGoneT = null;
    this.frame = 0;
    // 개인 설정 (localStorage)
    this.av = loadAV();
    this.vols = loadVolumes();
    this.hidden = loadHidden();
    this.status = loadStatus();
    this.trackOpts = loadTracking();
    this.gfx = loadGfx();
    // 미디어
    this.camera = new CameraSource();
    this.videoOn = false;
    this.trackingOn = false;
    this.tracker = null;
    this.remoteCams = new Map(); // uid -> <video>
    this.lastPoseSent = 0;
    this.throttle = new ChatThrottle();
    this.undo = new UndoStack();
    this.lastReactAt = 0;
  }

  r(path) { return path ? ref(this.db, path) : ref(this.db); }
  listen(q, type, cb) {
    const l = { q, type, cb, retry: 0 };
    l.unsub = LISTEN[type](q, (s) => { l.retry = 0; cb(s); }, (e) => this.onListenLost(l, e));
    this.unsubs.push(() => l.unsub());
    return l;
  }
  // 연결이 끊기면 참여자 기록이 지워지고, 돌아온 순간에는 아직 참여자가 아니라서 서버가 구독을 취소해요.
  // 취소된 구독을 모아 뒀다가 다시 참여자로 등록된 뒤에 되살려요
  onListenLost(l, e) {
    if (this.leaving || this.destroyed) return;
    console.warn('listen lost', e.message);
    this.lost.add(l);
    clearTimeout(this.relistenT);
    this.relistenT = setTimeout(() => this.relisten(), 1500);
  }
  relisten() {
    clearTimeout(this.relistenT);
    if (this.leaving || this.destroyed || (!this.lost.size && !this.screen?.lost)) return;
    if (this.rejoinP) { this.relistenT = setTimeout(() => this.relisten(), 500); return; } // 등록이 끝난 뒤에
    const lost = [...this.lost];
    this.lost.clear();
    for (const l of lost) {
      if (++l.retry > 5) continue;
      l.unsub = LISTEN[l.type](l.q, (s) => { l.retry = 0; l.cb(s); }, (e) => this.onListenLost(l, e));
    }
    if (lost.includes(this.blockL)) this.dropGoneBlocks();
    if (this.screen?.lost) this.screen.subscribe();
  }
  // 끊긴 사이에 다른 사람이 지운 블록을 내 화면에서도 지워요
  async dropGoneBlocks() {
    const s = await get(this.r(`blocks/${this.code}`)).catch(() => null);
    if (!s || this.leaving || this.destroyed) return;
    for (const k of [...this.world.blocks.keys()]) if (!s.hasChild(k)) this.world.setBlock(k, null);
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
    if (!rs.exists()) throw new Error(tr('방이 존재하지 않아요'));
    this.meta = rs.val();

    this.world = createWorld($('#scene'), this.meta.theme, { onLoading: (on) => this.setMapLoading(on), gfx: resolveGfx(this.gfx) });
    const spawn = this.world.findSpawn();
    this.me = {
      x: spawn.x, z: spawn.z, y: spawn.y || 0, vy: 0, onGround: true, ry: Math.atan2(-spawn.x, -spawn.z),
      moving: false, jumps: 0, e: 0, eq: 0, rx: 0, rq: 0, seat: null,
    };
    this.fx = new ReactionFX(this.world.scene, { max: this.gfx.effects ? 60 : 18 });

    // 오디오 믹서 (공간 오디오 · 개인 볼륨)
    this.mixer = new AudioMixer({ spatial: this.av.spatial });
    for (const [id, v] of Object.entries(this.vols)) this.mixer.setVolume(id, v.v, v.m);
    this.mixer.setHidden(this.hidden);
    if (this.av.spkId) this.mixer.sinkId = this.av.spkId;

    // ICE 서버 (TURN 자격 증명은 설정된 경우에만 서버에서 받아와요)
    this.iceServers = await resolveIceServers(this.user);
    this.turnAvailable = hasTurn(this.iceServers);
    if (this.destroyed) return;

    // 보이스 수신함은 참여자 등록 '전에' 준비해요. (등록 후에 비우면 먼저 도착한 연결 신호가 사라져 소리가 안 들려요)
    this.voice = new Voice({
      db: this.db, code, uid, iceServers: this.iceServers, relayOnly: this.av.relayOnly, turn: this.turnAvailable, mixer: this.mixer,
      onError: (m) => toast(m, 'err'),
      onMedia: (id, slot, el) => this.onRemoteVideo(id, slot, el),
      onPose: (id, buf) => this.onRemotePose(id, buf),
    });
    await this.voice.init();

    // 참여자 등록 (보안 규칙이 차단·잠금·정원을 최종 확인)
    if (this.destroyed || this.leaving) return;
    await this.register();
    if (this.destroyed || this.leaving) { this.selfCleanup(false); return; } // 등록하는 사이에 나갔으면 흔적을 지워요
    await this.armDisconnect();
    await remove(this.r(`kicks/${code}/${uid}`)).catch(() => {});
    await this.writePos(true);
    if (this.destroyed) return;

    // 내 프로필 사진
    setPhoto(uid, this.profile.photo || null);

    // 내 아바타
    this.addAvatar(uid, this.memberData());
    this.placeAvatar(this.avatars.get(uid), this.me.x, this.me.y, this.me.z, this.me.ry, null);

    // 카메라
    this.cam = new FollowCamera(this.world.camera, this.world.canvas, {
      onTap: (x, y, o) => this.onTap(x, y, o),
      onHover: (x, y) => this.onHover(x, y),
    });
    this.cam.reset(this.me.ry);
    this.cam.snap(new THREE.Vector3(this.me.x, this.me.y, this.me.z));

    // 화면 공유
    this.screen = new ScreenShare({
      db: this.db, code, uid, scene: this.world.scene, camera: this.world.camera, voice: this.voice,
      getName: () => this.members[this.uid]?.name || this.profile.nickname,
      canBypassLock: () => this.canMod,
      isLocked: () => !!this.meta?.shareLocked,
      onChange: () => this.renderPeople(),
    });
    this.camera.onChange = () => this.onLocalCamera();

    this.chat = new ChatBox();
    this.chat.clear();
    this.bindUI();
    this.refreshGlass();
    this.subscribe();
    this.applyMap();
    this.joinTs = Date.now();
    this.chat.sys(tr('방에 입장했어요. 방 번호를 친구에게 알려 주세요.'));
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  memberData() {
    const p = this.profile;
    const d = { name: p.nickname, color: p.color, ears: p.ears, acc: p.acc, model: p.model || 'mini', joinedAt: this.joinedAt || serverTimestamp(), seat: this.seat };
    if (p.photo) d.pv = p.pv || 1;
    if (isSharedId(p.model) && (p.mf === 'glb' || p.mf === 'vrm')) d.mf = p.mf;
    if (this.status) d.st = this.status;
    return d;
  }

  // 자리(seats)를 하나 잡으면서 참여자로 등록해요. 자리 번호는 최대 인원보다 작아야 해서 서버가 정원을 지켜 줘요.
  async register() {
    const { code, uid } = this;
    const max = this.meta.maxUsers;
    const all = Array.from({ length: max }, (_, i) => String(i));
    let members = null, seats = {};
    try {
      const [m, s] = await Promise.all([get(this.r(`members/${code}`)), get(this.r(`seats/${code}`))]);
      members = m.val() || {};
      seats = s.val() || {};
    } catch (e) { if (!isDenied(e)) throw e; } // 공개방에서 비공개로 바뀐 4자리 방은 목록을 볼 수 없어요
    if (members?.[uid]) { this.seat = members[uid].seat; return; } // 이미 등록돼 있어요 (재연결)
    // 등록 직후 새로고침 · 끊김이 나도 내 흔적이 남지 않게 끊김 예약을 먼저 걸어요 (등록 후 armDisconnect 가 마저 채워요)
    await onDisconnect(this.r('')).update({ [`members/${code}/${uid}`]: null, [`pos/${code}/${uid}`]: null });
    let tries = [];
    if (members) {
      const free = all.filter((i) => !(seats[i] && members[seats[i]]?.seat === i));
      if (!free.length || Object.keys(members).length >= max) { this.disarmDisconnect(); throw new Error(tr('방이 가득 찼어요')); }
      // 아무도 없던 방에 들어가면 지난 대화를 비워요 (방장 본인은 그대로 이어서 볼 수 있어요)
      const wipe = !Object.keys(members).length && this.meta.hostUid !== uid;
      tries = free.slice(0, 4).map((i) => [i, wipe]);
    } else tries = [['0', true], ...all.map((i) => [i, false])];
    for (const [i, wipe] of tries) {
      this.seat = i;
      this.joinedAt = null;
      const u = { [`seats/${code}/${i}`]: uid, [`members/${code}/${uid}`]: this.memberData() };
      if (wipe) u[`chat/${code}`] = null;
      try { await update(this.r(''), u); return; } catch (e) { if (!isDenied(e)) throw e; } // 그 사이 자리를 뺏겼으면 다음 자리
    }
    this.disarmDisconnect();
    throw new Error(tr('입장이 거부되었어요 (차단·잠금 상태이거나 방이 가득 찼어요)'));
  }

  // 나갈 때 함께 지울 내 흔적. left 는 '방금까지 있던 사람' 표시라 잠긴 방에도 1분 안에는 돌아올 수 있어요
  goneUpdate() {
    const { code, uid } = this;
    const u = { [`members/${code}/${uid}`]: null, [`pos/${code}/${uid}`]: null, [`left/${code}/last`]: serverTimestamp(), [`left/${code}/u/${uid}`]: serverTimestamp() };
    if (this.seat != null) u[`seats/${code}/${this.seat}`] = null;
    return u;
  }
  async armDisconnect() {
    // 끊김 예약은 규칙이 경로를 하나씩 검사해서 좌석은 함께 못 지워요. 주인 없는 좌석은 다음 사람이 이어받아요 (register)
    const u = this.goneUpdate();
    delete u[`seats/${this.code}/${this.seat}`];
    await onDisconnect(this.r('')).update(u);
  }
  disarmDisconnect() { onDisconnect(this.r('')).cancel().catch(() => {}); }

  // ---------------------------------------------------------------- 구독
  subscribe() {
    const { code, uid } = this;

    this.listen(this.r(`rooms/${code}`), 'value', (s) => {
      if (!s.exists()) { if (!this.leaving) this.exit(tr('방장이 나가 방이 닫혔어요'), true); return; }
      const prev = this.meta;
      this.meta = s.val();
      if (prev && prev.hostUid !== this.meta.hostUid && this.meta.hostUid === uid) toast(tr('방장 권한을 받았어요'));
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
      if (!was && now) toast(tr('모더레이터로 임명되었어요'));
      if (was && !now) setTimeout(() => { if (!this.leaving && !this.isHost && !this.mods[uid]) toast(tr('모더레이터 권한이 해제되었어요')); }, 500);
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
        for (const id of Object.keys(this.members)) if (!prev[id] && id !== uid) this.chat.sys(tr`${this.members[id].name} 님이 들어왔어요`, 'join');
        for (const id of Object.keys(prev)) if (!this.members[id] && id !== uid) this.chat.sys(tr`${prev[id].name} 님이 나갔어요`, 'leave');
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
      if (!a || !p || typeof p.x !== 'number' || typeof p.z !== 'number') return;
      const legacy = typeof p.y !== 'number'; // y 를 보내지 않는 예전 클라이언트
      const y = legacy ? 0 : num(p.y, 0, MAX_Y);
      const x = num(p.x, -20, 20), z = num(p.z, -20, 20);
      if (!a.target) { a.dispY = y; a.dispRy = num(p.r, -7, 7); a.av.group.position.set(x, y, z); }
      a.target = { x, z, y };
      a.ry = num(p.r, -7, 7);
      a.m = !!p.m;
      if (a.j !== undefined && p.j !== a.j) a.av.jump(legacy);
      a.j = p.j;
      a.mic = !!p.mic;
      a.sp = !!p.sp && !!p.mic;
      a.av.setSpeaking(a.sp && !this.hidden.has(s.key));
      // 앉기 · 눕기
      a.seat = p.s === 1 ? 'sit' : p.s === 2 ? 'lie' : null;
      a.av.setSeat(a.seat);
      // 이모트: e = 지금 이모트, eq = 시작할 때마다 바뀌는 순번
      const e = int(p.e, 0, EMOTES.length), eq = int(p.eq, 0, 1000);
      if (a.eq === undefined) { if (e && emoteById(e)?.dur === 0) a.av.playEmote(e); } // 늦게 들어온 사람: 계속되는 이모트만
      else if (eq !== a.eq && e) a.av.playEmote(e);
      else if (!e && a.av.emoteId && emoteById(a.av.emoteId)?.dur === 0) a.av.stopEmote();
      a.eq = eq;
      // 리액션
      const rq = int(p.rq, 0, 1000);
      if (a.rq !== undefined && rq !== a.rq && p.rx) this.spawnReaction(s.key, int(p.rx, 1, REACTIONS.length));
      a.rq = rq;
      // 카메라 켜짐
      const cam = p.cam === true;
      if (cam !== a.cam) { a.cam = cam; this.refreshFace(s.key); }
      this.renderNametag(s.key);
      this.markSpeaking(s.key, a.sp, a.mic);
    };
    this.listen(posRef, 'added', onPos);
    this.listen(posRef, 'changed', onPos);

    this.listen(query(this.r(`chat/${code}`), limitToLast(CHAT_HISTORY)), 'added', (s) => {
      if (this.chatSeen.has(s.key)) return;
      this.chatSeen.add(s.key);
      this.onChat(s.val());
    });

    const bRef = this.r(`blocks/${code}`);
    const onBlock = (s) => {
      const [ix, iy, iz] = s.key.split('_').map(Number);
      this.world.setBlock(s.key, { ix, iy, iz, c: s.val().c });
    };
    this.listen(bRef, 'added', onBlock);
    this.listen(bRef, 'changed', onBlock);
    this.blockL = this.listen(bRef, 'removed', (s) => this.world.setBlock(s.key, null));

    // 본인 차단 여부만 구독 (전체 차단 목록은 방장·모더레이터만 syncModSubs 에서 구독)
    this.listen(this.r(`bans/${code}/${uid}`), 'value', (s) => {
      if (!s.exists()) return;
      this.kicked = 'ban';
      this.exit(tr('차단되어 퇴장했어요'));
    });
    this.syncModSubs();

    this.listen(this.r(`kicks/${code}/${uid}`), 'value', (s) => {
      if (!s.exists()) return;
      const k = s.val();
      this.kicked = k.ban ? 'ban' : 'kick';
      this.exit(k.ban ? tr('강퇴·차단되었어요') : tr('강퇴되었어요'));
    });

    // 네트워크가 잠깐 끊겼다 돌아오면 다시 참여자로 등록
    this.listen(this.r('.info/connected'), 'value', (s) => {
      if (s.val() === true && this.wasDisconnected && !this.leaving) this.rejoin();
      if (s.val() === false) this.wasDisconnected = true;
    });
  }

  // 방 설정이 바뀌면 채팅창에 알려 줘요
  announceChanges(a, b) {
    if ((a.desc || '') !== (b.desc || '') && b.desc) this.chat.sys(tr`방 소개 · ${b.desc}`);
    if (!!a.locked !== !!b.locked) this.chat.sys(b.locked ? tr('입장이 제한되었어요') : tr('입장 제한이 풀렸어요'));
    if (!!a.chatLocked !== !!b.chatLocked) this.chat.sys(b.chatLocked ? tr('채팅이 잠겼어요 (방장·모더레이터만 가능)') : tr('채팅이 열렸어요'));
    if (!!a.buildLocked !== !!b.buildLocked) this.chat.sys(b.buildLocked ? tr('블록 편집이 잠겼어요') : tr('블록 편집이 열렸어요'));
    if (!!a.shareLocked !== !!b.shareLocked) this.chat.sys(b.shareLocked ? tr('화면 공유가 잠겼어요 (방장·모더레이터만 가능)') : tr('화면 공유가 열렸어요'));
    if (a.title !== b.title) this.chat.sys(tr`방 제목이 '${b.title}'(으)로 바뀌었어요`);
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

  rejoin() {
    // 연결 복구와 '내가 목록에서 사라짐' 이 동시에 와도 한 번만 처리해요
    this.rejoinP ||= this.doRejoin().finally(() => { this.rejoinP = null; this.relisten(); });
    return this.rejoinP;
  }
  async doRejoin() {
    for (let n = 0; ; n++) {
      try {
        await this.register();
        if (this.leaving) { this.selfCleanup(false); return; }
        await this.armDisconnect();
        await this.writePos(true);
        this.wasDisconnected = false;
        return;
      } catch {
        if (this.leaving) return;
        if (n >= 2) { this.exit(tr('연결이 끊겨 방에서 나왔어요')); return; }
        await new Promise((r) => setTimeout(r, 1000));
        if (this.leaving) return;
      }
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
    // 이 기기에만 저장된 .glb 는 다른 사람 화면에서 미니미로 보여요 (공유 저장소에 올린 아바타는 모두에게 보여요)
    return isCustomId(m.model) && id !== this.uid ? 'mini' : (m.model || 'mini');
  }
  profileFor(id, m) {
    return { color: safeColor(m.color, '#a8e6ff'), ears: m.ears, acc: m.acc, model: this.modelFor(id, m), owner: id, mf: m.mf };
  }
  addAvatar(id, m) {
    const av = createAvatar(this.profileFor(id, m));
    av.group.userData.avatarUid = id;
    av.group.rotation.order = 'YXZ'; // 누울 때: 먼저 눕히고(X) 그 다음 방향(Y)
    av.setRole(this.roleOf(id));
    this.world.scene.add(av.group);
    if (id !== this.uid) {
      av.group.position.set(9999, 0, 9999); // 위치를 받을 때까지 숨김
    }
    const label = document.createElement('div');
    label.className = 'label';
    label.innerHTML = '<div class="bubbles"></div><div class="nametag"></div>';
    $('#labels').append(label);
    const a = { av, m: false, label, nameEl: label.querySelector('.nametag'), bubbleBox: label.querySelector('.bubbles'), target: null, ry: 0, dispRy: 0, dispY: 0, mic: false, sp: false, cam: false, seat: null, name: m.name, color: m.color, st: m.st || '' };
    this.avatars.set(id, a);
    this.renderNametag(id);
    if (this.remoteCams.has(id)) this.refreshFace(id);
  }

  refreshAvatar(id, m) {
    const a = this.avatars.get(id);
    const changed = a.name !== m.name || a.color !== m.color || a.st !== (m.st || '');
    a.name = m.name;
    a.color = m.color;
    a.st = m.st || '';
    a.av.setProfile(this.profileFor(id, m));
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
    clearTimeout(a.bubbleT1); clearTimeout(a.bubbleT2);
    this.avatars.delete(id);
  }

  // 아바타 위치 · 자세 (앉으면 몸을 내리고, 누우면 몸을 눕혀요)
  placeAvatar(a, x, y, z, ry, seat) {
    const g = a.av.group;
    let dy = 0;
    if (seat === 'lie') { dy = a.av.lieLift; g.rotation.set(-Math.PI / 2, ry, 0); } else {
      if (seat === 'sit' || a.av.emoteId === 4) dy = -a.av.sitDrop;
      g.rotation.set(0, ry, 0);
    }
    g.position.set(x, y + dy, z);
  }

  renderNametag(id) {
    const a = this.avatars.get(id);
    if (!a) return;
    // 위치는 초당 10번 오지만 이름표는 바뀐 게 있을 때만 다시 그려요 (사진 교체는 setPhoto 가 직접 해요)
    const sig = [a.name, a.color, a.st, a.mic, a.sp, id === this.uid ? this.videoOn : a.cam, this.roleOf(id)].join('|');
    if (a.tagSig === sig) return;
    a.tagSig = sig;
    const mic = a.mic ? `<span class="mic ${a.sp ? 'speaking' : ''}">${icon('mic', 'sm')}</span>` : '';
    const cam = (id === this.uid ? this.videoOn : a.cam) ? `<span class="cam">${icon('video', 'sm')}</span>` : '';
    const st = a.st ? `<span class="stat">${esc(statusText(a.st))}</span>` : '';
    a.nameEl.className = 'nametag' + (id === this.uid ? ' me' : '') + (a.sp ? ' talking' : '');
    a.nameEl.innerHTML = `${photoChip(id, a.name, a.color, 'sm')}${this.roleIcon(id)}${esc(a.name)}${st}${mic}${cam}`;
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
    this.standUp(true);
    this.unstick(); // 새 소품에 끼지 않도록
    this.clickTarget = null;
    this.world.marker.visible = false;
    toast(tr`맵이 '${THEMES.find((x) => x.id === t)?.label || t}'(으)로 바뀌었어요`);
  }

  // 지금 위치가 고체 안이면 위로 올리거나 가까운 빈 자리로 옮겨요
  unstick() {
    const me = this.me;
    if (!this.world.blocked(me.x, me.z, R, me.y)) return false;
    const up = this.world.liftOut(me.x, me.z, R, me.y);
    if (up !== null) { me.y = up; } else {
      const s = this.world.freeSpot(me.x, me.z, me.y);
      me.x = s.x; me.z = s.z; me.y = s.y;
    }
    me.vy = 0; me.onGround = true;
    this.posDirty = true;
    return true;
  }

  // 내 3D 파일 보관함에서 고른 맵을 내 화면에만 적용해요 (null 이면 방 기본 맵)
  async applyMap() {
    const tok = ++this.mapTok;
    const id = getActiveMap();
    try {
      if (!id) { await this.world.setCustomMap(null); return; }
      const url = await getFileUrl(id);
      if (tok !== this.mapTok || this.destroyed) return;
      if (!url) { setActiveMap(null); toast(tr('저장된 맵 파일을 찾을 수 없어요'), 'err'); return; }
      const ok = await this.world.setCustomMap(url);
      if (!ok || tok !== this.mapTok || this.destroyed) return;
      this.standUp(true);
      const spot = this.world.freeSpot(this.me.x, this.me.z, this.me.y);
      this.me.x = spot.x; this.me.z = spot.z; this.me.y = spot.y; this.posDirty = true;
      this.clickTarget = null;
      const meta = await getFileMeta(id);
      toast(tr`내 맵 '${meta?.name || tr('맵')}' 적용 · 나에게만 보여요`);
    } catch (e) {
      if (tok !== this.mapTok || this.destroyed) return;
      console.warn('[map]', e);
      toast(tr('맵을 불러오지 못했어요: ') + (e?.message || e), 'err');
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
    if (!msg || typeof msg.uid !== 'string' || typeof msg.text !== 'string' || typeof msg.name !== 'string') return;
    if (this.hidden.has(msg.uid)) return; // 내 화면에서 숨긴 사람
    const color = safeColor(this.members[msg.uid]?.color, '#999999');
    const mine = msg.uid === this.uid;
    const nick = this.profile.nickname;
    const fresh = !msg.ts || Date.now() - msg.ts < 15000;
    const mention = !mine && !!nick && msg.text.includes('@' + nick);
    this.chat.message(msg, { color, nameColor: shadeText(color), mine, mention, fresh });
    if (fresh && this.joinTs) this.showBubble(msg.uid, msg.text);
  }
  get chatBlocked() { return !!this.meta?.chatLocked && !this.canMod; }
  async sendChat(text) {
    text = String(text || '').trim().slice(0, 200);
    if (!text) return;
    // '/heart', '/wave' 같은 명령은 채팅 대신 리액션 · 이모트로
    const cmd = parseCommand(text);
    if (cmd) { if (cmd.kind === 'reaction') this.react(cmd.id); else this.emote(cmd.id); return; }
    if (this.chatBlocked) { toast(tr('채팅이 잠겨 있어요'), 'err'); return; }
    const r = this.throttle.check(text);
    if (!r.ok) { toast(throttleMessage(r), 'err'); return; }
    this.throttle.record(text);
    const key = push(this.r(`chat/${this.code}`)).key;
    try {
      // 서버 규칙이 chatRate 의 시간 간격을 한 번 더 확인해요 (도배 방지)
      await update(this.r(''), {
        [`chat/${this.code}/${key}`]: { uid: this.uid, name: this.members[this.uid]?.name || this.profile.nickname, text, ts: serverTimestamp() },
        [`chatRate/${this.code}/${this.uid}`]: serverTimestamp(),
      });
    } catch (e) {
      toast(/permission/i.test(e.message) ? tr('메시지를 너무 빨리 보내고 있어요 · 잠시 뒤에 보내 주세요') : tr('전송 실패: ') + e.message, 'err');
    }
  }

  // ---------------------------------------------------------------- 권한 기능
  async kick(target, ban) {
    if (!this.canKickTarget(target)) return;
    const name = this.members[target]?.name || tr('참여자');
    if (!confirm(ban ? tr`${name} 님을 강퇴하고 재입장을 차단할까요?` : tr`${name} 님을 강퇴할까요?`)) return;
    const c = this.code;
    const u = {
      [`members/${c}/${target}`]: null,
      [`pos/${c}/${target}`]: null,
      [`left/${c}/u/${target}`]: null, // 잠긴 방에 바로 돌아오지 못하게
      [`kicks/${c}/${target}`]: { by: this.uid, ban: !!ban, ts: serverTimestamp() },
    };
    if (ban) u[`bans/${c}/${target}`] = { name, by: this.uid, ts: serverTimestamp() };
    try {
      await update(this.r(''), u);
      if (this.screen?.sharerUid === target) await remove(this.r(`screen/${c}`)).catch(() => {});
      toast(ban ? tr`${name} 님을 강퇴·차단했어요` : tr`${name} 님을 강퇴했어요`);
    } catch (e) { toast(tr('실패: ') + e.message, 'err'); }
  }
  async delegate(target) {
    if (!this.isHost || !this.members[target]) return;
    const name = this.members[target].name;
    if (!confirm(tr`${name} 님에게 방장 권한을 넘길까요?\n나는 일반 참여자가 돼요.`)) return;
    try {
      await update(this.r(''), {
        [`rooms/${this.code}/hostUid`]: target,
        [`rooms/${this.code}/hostName`]: name,
        [`mods/${this.code}/${target}`]: null,
      });
      toast(tr`${name} 님이 새 방장이 되었어요`);
    } catch (e) { toast(tr('실패: ') + e.message, 'err'); }
  }
  async setMod(target, on) {
    if (!this.isHost || target === this.uid || !this.members[target]) return;
    const name = this.members[target].name;
    try {
      if (on) await set(this.r(`mods/${this.code}/${target}`), true);
      else await remove(this.r(`mods/${this.code}/${target}`));
      toast(on ? tr`${name} 님을 모더레이터로 임명했어요` : tr`${name} 님의 모더레이터 권한을 해제했어요`);
    } catch (e) { toast(tr('실패: ') + e.message, 'err'); }
  }
  async unban(target) {
    try { await remove(this.r(`bans/${this.code}/${target}`)); toast(tr('차단을 해제했어요')); } catch (e) { toast(tr('실패: ') + e.message, 'err'); }
  }
  async setRoom(patch) {
    try { await update(this.r(`rooms/${this.code}`), patch); return true; } catch (e) { toast(tr('실패: ') + e.message, 'err'); this.renderSettings(); return false; }
  }
  async closeRoom() {
    if (!this.isHost) return;
    if (!confirm(tr('이 방을 닫을까요? 모든 참여자가 나가게 되고 되돌릴 수 없어요.'))) return;
    showModal('settingsModal', false);
    this.leave(tr('방을 닫았어요'), false, true);
  }

  // 권한에 따라 채팅·블록 입력을 잠그거나 풀어요
  applyLocks() {
    const input = $('#chatInput');
    const blocked = this.chatBlocked;
    input.disabled = blocked;
    input.placeholder = blocked ? tr('채팅이 잠겨 있어요') : CHAT_PLACEHOLDER;
    if (blocked && document.activeElement === input) input.blur();
    if (this.buildBlocked && this.buildOn) this.toggleBuild();
    $('#buildBtn').title = this.buildBlocked ? tr('블록 편집이 잠겨 있어요') : tr('블록 모드 (B)');
    $('#buildBtn').classList.toggle('locked', this.buildBlocked);
    this.screen?.render();
  }
  get buildBlocked() { return !!this.meta?.buildLocked && !this.canMod; }

  // ---------------------------------------------------------------- 블록
  // 블록 칸(ix, iy, iz)이 누군가의 몸과 겹치면 놓지 않아요 (안에 갇히지 않게)
  cellHitsAvatar(cell) {
    const wx = cellToWorld(cell.ix), wz = cellToWorld(cell.iz);
    for (const [id, a] of this.avatars) {
      const p = id === this.uid ? this.me : a.target;
      if (!p) continue;
      const y = p.y || 0;
      if (Math.abs(p.x - wx) < 0.5 + R && Math.abs(p.z - wz) < 0.5 + R && cell.iy < y + BODY_H && cell.iy + 1 > y + 0.05) return true;
    }
    return false;
  }

  async writeBlock(key, color, record = true) {
    const before = this.world.blocks.get(key)?.c ?? null;
    const path = `blocks/${this.code}/${key}`;
    // 서버 응답 전에 바로 Ctrl+Z 해도 되돌릴 수 있게 먼저 기록하고, 실패하면 빼요
    const op = record ? { key, before, after: color || null } : null;
    if (op) this.undo.push(op);
    try {
      if (color) await set(this.r(path), { c: color, u: this.uid });
      else await remove(this.r(path));
      return true;
    } catch (e) { if (op) this.undo.remove(op); toast(e.message, 'err'); return false; }
  }

  async onBuildTap(hit) {
    if (!hit) return;
    if (this.buildBlocked) { toast(tr('블록 편집이 잠겨 있어요'), 'err'); return; }
    if (this.buildMode === 'place') {
      let cell = null;
      if (hit.type === 'tile') cell = { ix: hit.ix, iy: this.world.columnHeight(hit.ix, hit.iz), iz: hit.iz };
      else if (hit.type === 'block') {
        const n = hit.normal || new THREE.Vector3(0, 1, 0);
        if (n.y > 0.5) cell = { ix: hit.ix, iy: hit.iy + 1, iz: hit.iz };
        else cell = { ix: hit.ix + Math.round(n.x), iy: hit.iy, iz: hit.iz + Math.round(n.z) };
      }
      if (!cell) return;
      if (cell.ix < 0 || cell.iz < 0 || cell.ix >= MAP_N || cell.iz >= MAP_N || cell.iy >= MAX_LEVEL) { toast(tr`최대 ${MAX_LEVEL}층까지 쌓을 수 있어요`); return; }
      const key = `${cell.ix}_${cell.iy}_${cell.iz}`;
      if (this.world.blocks.has(key)) return;
      if (this.world.blocks.size >= MAX_BLOCKS) { toast(tr('블록이 너무 많아요')); return; }
      if (this.cellHitsAvatar(cell)) { toast(tr('아바타가 있는 자리에는 놓을 수 없어요')); return; }
      await this.writeBlock(key, this.blockColor);
    } else if (hit.type === 'block') {
      await this.writeBlock(hit.key, this.buildMode === 'paint' ? this.blockColor : null);
    }
  }

  // 실행 취소: 내가 한 변경을 거꾸로 (그 사이 다른 사람이 바꾼 칸은 건너뛰어요)
  async undoBlock() {
    if (this.buildBlocked) { toast(tr('블록 편집이 잠겨 있어요'), 'err'); return; }
    const op = this.undo.pop();
    if (!op) { toast(tr('되돌릴 블록 작업이 없어요')); return; }
    const cur = this.world.blocks.get(op.key)?.c ?? null;
    if (cur !== op.after) { toast(tr('다른 사람이 바꾼 블록이라 건너뛰었어요')); return; }
    if (op.before) {
      const [ix, iy, iz] = op.key.split('_').map(Number);
      if (!cur && this.world.blocks.size >= MAX_BLOCKS) { toast(tr('블록이 너무 많아요')); return; }
      if (!cur && this.cellHitsAvatar({ ix, iy, iz })) { toast(tr('아바타가 있는 자리라 되돌릴 수 없어요')); this.undo.push(op); return; }
    }
    if (await this.writeBlock(op.key, op.before, false)) toast(tr`되돌렸어요 (남은 ${this.undo.size}단계)`);
  }

  // JSON 내보내기 / 불러오기 · 방장 슬롯
  openBlockFiles() {
    this.renderBlockSlots();
    $('#blockImportHint').textContent = this.canMod ? tr('불러오면 지금 방의 블록이 파일 내용으로 바뀌어요.') : tr('불러오기는 방장 · 모더레이터만 할 수 있어요. 내보내기는 누구나 가능해요.');
    $('#blockImportLabel').classList.toggle('locked', !this.canMod);
    $('#blockImport').disabled = !this.canMod;
    showModal('blockModal');
  }
  async applyBlockMap(map, label) {
    if (!this.canMod) { toast(tr('블록 불러오기는 방장 · 모더레이터만 할 수 있어요'), 'err'); return; }
    const u = diffUpdate(this.code, this.world.blocks, map, this.uid);
    const n = Object.keys(u).length;
    if (!n) { toast(tr('바뀐 블록이 없어요')); return; }
    if (!confirm(tr`${label}: 블록 ${map.size}개로 바꿀까요? (바뀌는 칸 ${n}개)`)) return;
    try {
      await update(this.r(''), u);
      this.undo.clear();
      toast(tr`블록 ${map.size}개를 불러왔어요`);
    } catch (e) { toast(tr('불러오기 실패: ') + e.message, 'err'); }
  }
  renderBlockSlots() {
    const ul = $('#blockSlots');
    const slots = loadBlockSlots();
    ul.innerHTML = '';
    for (let i = 0; i < BLOCK_SLOTS; i++) {
      const s = slots[i];
      const li = document.createElement('li');
      li.innerHTML = `<span class="nm">${tr`슬롯 ${i + 1}`} <span class="muted tiny">${s ? tr`${s.blocks.length}개 · ${esc(new Date(s.at).toLocaleString(LOCALE))}` : tr('비어 있음')}</span></span>
        <span class="acts"><button type="button" class="btn small" data-a="save" ${this.isHost ? '' : 'disabled'}>${tr('저장')}</button><button type="button" class="btn small" data-a="load" ${this.isHost && s ? '' : 'disabled'}>${tr('불러오기')}</button><button type="button" class="ibtn flat" data-a="del" title="${tr('비우기')}" ${s ? '' : 'disabled'}>${icon('trash', 'sm')}</button></span>`;
      li.querySelector('.acts').onclick = async (e) => {
        const a = e.target.closest('button')?.dataset.a;
        if (!a) return;
        const cur = loadBlockSlots();
        if (a === 'save') {
          if (!this.isHost) return;
          if (cur[i] && !confirm(tr`슬롯 ${i + 1}을(를) 덮어쓸까요?`)) return;
          const data = exportBlocks(this.world.blocks, { theme: normalizeTheme(this.meta?.theme) });
          cur[i] = { at: Date.now(), v: data.v, blocks: data.blocks };
          saveBlockSlots(cur);
          toast(tr`슬롯 ${i + 1}에 저장했어요`);
        } else if (a === 'load' && cur[i]) {
          try { const { map } = parseBlocks({ v: cur[i].v || 1, blocks: cur[i].blocks }); await this.applyBlockMap(map, tr`슬롯 ${i + 1}`); } catch (err) { toast(err.message, 'err'); }
        } else if (a === 'del' && confirm(tr`슬롯 ${i + 1}을(를) 비울까요?`)) {
          cur[i] = null;
          saveBlockSlots(cur);
        }
        this.renderBlockSlots();
      };
      ul.append(li);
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
      let px = hit.point.x, pz = hit.point.z, py = 0;
      if (hit.type === 'block') { px = cellToWorld(hit.ix); pz = cellToWorld(hit.iz); py = this.world.columnHeight(hit.ix, hit.iz); }
      this.standUp();
      this.clickTarget = { x: px, z: pz, stuck: 0, hopped: false };
      this.world.marker.position.set(px, py + 0.02, pz);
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

  volOf(id) { return this.vols[id] || { v: 1, m: false }; }
  setVolume(id, v, m) {
    this.vols[id] = { v: Math.max(0, Math.min(2, v)), m: !!m };
    this.mixer.setVolume(id, this.vols[id].v, this.vols[id].m);
    clearTimeout(this.volSaveT);
    this.volSaveT = setTimeout(() => saveVolumes(this.vols), 400);
  }
  setHiddenUser(id, on) {
    if (id === this.uid) return;
    if (on) this.hidden.add(id); else this.hidden.delete(id);
    saveHidden(this.hidden);
    this.mixer.setHidden(this.hidden);
    const a = this.avatars.get(id);
    if (a) { a.bubbleBox.innerHTML = ''; a.av.setSpeaking(a.sp && !on); }
    this.refreshFace(id);
    this.renderPeople();
    toast(on ? tr('이 사람을 내 화면에서 숨겼어요 (채팅 · 말풍선 · 목소리 · 얼굴)') : tr('숨기기를 해제했어요'));
  }
  report(id) {
    const m = this.members[id];
    if (!m || id === this.uid) return;
    openReport({ db: this.db, code: this.code, uid: this.uid, target: id, name: m.name, onHide: (t) => { if (!this.hidden.has(t)) this.setHiddenUser(t, true); } });
  }

  openMenu(id, x, y) {
    const m = this.members[id];
    if (!m) return;
    const menu = $('#avatarMenu');
    const me = id === this.uid;
    let html = `<div class="h">${this.roleIcon(id)}${esc(m.name)}${me ? ` <small>${tr('(나)')}</small>` : ''}</div>`;
    if (me) html += `<button data-a="jump">${icon('up', 'sm')}${tr('점프')}</button><button data-a="emote">${icon('smile', 'sm')}${tr('이모트')}</button><button data-a="profile">${icon('pencil', 'sm')}${tr('프로필 수정')}</button>`;
    else {
      const v = this.volOf(id);
      html += `<div class="menu-vol"><button data-a="mute" class="${v.m ? 'on' : ''}" title="${v.m ? tr('음소거 해제') : tr('음소거')}">${icon(v.m ? 'vol-off' : 'vol', 'sm')}</button><input type="range" min="0" max="200" step="5" value="${Math.round(v.v * 100)}" aria-label="${tr`${esc(m.name)} 볼륨`}"><b>${Math.round(v.v * 100)}%</b></div>`;
      html += `<button data-a="mention">${icon('chat', 'sm')}${tr('말 걸기')}</button><button data-a="goto">${icon('walk', 'sm')}${tr('옆으로 가기')}</button>`;
      if (this.isHost) {
        html += `<button data-a="mod" class="blue">${icon('shield', 'sm')}${this.mods[id] ? tr('모더레이터 해제') : tr('모더레이터 임명')}</button><button data-a="delegate">${icon('crown', 'sm')}${tr('방장 위임')}</button>`;
      }
      if (this.canKickTarget(id)) html += `<button data-a="kick" class="red">${icon('logout', 'sm')}${tr('강퇴')}</button><button data-a="ban" class="red">${icon('ban', 'sm')}${tr('강퇴 + 차단')}</button>`;
      html += `<button data-a="hide">${icon('eye-off', 'sm')}${this.hidden.has(id) ? tr('숨기기 해제') : tr('내 화면에서 숨기기')}</button><button data-a="report" class="red">${icon('flag', 'sm')}${tr('신고')}</button>`;
    }
    menu.innerHTML = html;
    menu.hidden = false;
    const rect = $('#roomScreen').getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, rect.width - 210)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, rect.height - menu.offsetHeight - 10)) + 'px';
    const range = menu.querySelector('.menu-vol input');
    if (range) {
      paintRange(range);
      range.oninput = () => {
        paintRange(range);
        menu.querySelector('.menu-vol b').textContent = range.value + '%';
        this.setVolume(id, range.value / 100, this.volOf(id).m);
        this.syncPersonVol(id);
      };
    }
    menu.onclick = (e) => {
      const act = e.target.closest('button')?.dataset.a;
      if (!act) return;
      if (act === 'mute') {
        const v = this.volOf(id);
        this.setVolume(id, v.v, !v.m);
        this.syncPersonVol(id);
        this.openMenu(id, x, y);
        return;
      }
      this.hideMenu();
      if (act === 'jump') this.jump();
      if (act === 'emote') this.toggleEmoteBar(true);
      if (act === 'profile') $('#meChip').click();
      if (act === 'mention') { const i = $('#chatInput'); if (!i.disabled) { i.value = `@${m.name} `; i.focus(); } }
      if (act === 'goto') {
        const p = this.avatars.get(id)?.target;
        if (p) { this.standUp(); this.clickTarget = { x: p.x + 0.8, z: p.z + 0.8, stuck: 0, hopped: false }; }
      }
      if (act === 'mod') this.setMod(id, !this.mods[id]);
      if (act === 'delegate') this.delegate(id);
      if (act === 'kick') this.kick(id, false);
      if (act === 'ban') this.kick(id, true);
      if (act === 'hide') this.setHiddenUser(id, !this.hidden.has(id));
      if (act === 'report') this.report(id);
    };
  }
  hideMenu() { $('#avatarMenu').hidden = true; }

  // ---------------------------------------------------------------- 점프 · 앉기 · 이모트 · 리액션
  jump() {
    const me = this.me;
    if (me.seat || me.e === 4) { this.standUp(); return; } // 점프하면 일어나요
    if (!me.onGround) return;
    me.vy = JUMP_V;
    me.onGround = false;
    this.avatars.get(this.uid)?.av.jump();
    me.jumps = (me.jumps + 1) % 1000;
    this.posDirty = true;
  }

  seatTaken(seat) {
    for (const [id, a] of this.avatars) {
      if (id === this.uid || !a.seat || !a.target) continue;
      if (Math.hypot(a.target.x - seat.x, a.target.z - seat.z) < 0.4) return true;
    }
    return false;
  }
  sitDown(seat) {
    const me = this.me;
    if (this.seatTaken(seat)) { toast(tr('이미 누가 앉아 있어요')); return; }
    me.seat = seat;
    me.x = seat.x; me.z = seat.z; me.y = seat.y; me.vy = 0; me.onGround = true;
    me.ry = seat.rot;
    if (me.e) { me.e = 0; this.avatars.get(this.uid)?.av.stopEmote(); }
    this.clickTarget = null;
    this.world.marker.visible = false;
    this.avatars.get(this.uid)?.av.setSeat(seat.mode);
    if (this.fp) this.cam.reset(me.ry);
    this.posDirty = true;
  }
  // quiet=true: 맵이 바뀌는 등 강제로 일어나는 경우 (안내 없이)
  standUp(quiet = false) {
    const me = this.me;
    if (!me) return;
    const mine = this.avatars.get(this.uid);
    if (me.e === 4 || (me.e && emoteById(me.e)?.dur === 0)) { me.e = 0; mine?.av.stopEmote(); this.posDirty = true; }
    if (!me.seat) return;
    const s = me.seat;
    me.seat = null;
    mine?.av.setSeat(null);
    // 앉은 방향 앞쪽 빈자리로 내려와요
    const fx = Math.sin(s.rot), fz = Math.cos(s.rot);
    let placed = false;
    for (const d of [0.8, 1.15, 0.55, -0.8]) {
      const x = s.x + fx * d, z = s.z + fz * d;
      if (!this.world.blocked(x, z, R, 0)) { me.x = x; me.z = z; me.y = this.world.getGroundY(x, z, R, 0); placed = true; break; }
    }
    if (!placed) { const p = this.world.freeSpot(s.x, s.z, 0); me.x = p.x; me.z = p.z; me.y = p.y; }
    me.vy = 0; me.onGround = true;
    this.posDirty = true;
    if (!quiet) this.updateSitHint(true);
  }
  toggleSeat() {
    const me = this.me;
    if (me.seat || me.e === 4) { this.standUp(); return; }
    const seat = this.world.nearestSeat(me.x, me.z, 1.3);
    if (seat && Math.abs(seat.y - me.y) < 1.2) this.sitDown(seat);
    else this.emote(4); // 근처에 의자가 없으면 바닥에 앉아요
  }

  emote(id) {
    const def = emoteById(id);
    if (!def) return;
    const me = this.me;
    const mine = this.avatars.get(this.uid);
    if (id === 4 && me.seat) return;
    if (me.e === id && def.dur === 0) { me.e = 0; mine?.av.stopEmote(); this.posDirty = true; this.renderEmoteBar(); return; } // 다시 누르면 끝
    if (id === 4 && !me.onGround) return;
    me.e = id;
    me.eq = (me.eq + 1) % 1000;
    mine?.av.playEmote(id);
    if (id === 4) { this.clickTarget = null; this.world.marker.visible = false; }
    this.posDirty = true;
    this.renderEmoteBar();
  }
  react(id) {
    const r = reactionById(id);
    if (!r) return;
    const now = performance.now();
    if (now - this.lastReactAt < REACT_GAP_MS) return;
    this.lastReactAt = now;
    this.me.rx = id;
    this.me.rq = (this.me.rq + 1) % 1000;
    this.spawnReaction(this.uid, id);
    this.posDirty = true;
  }
  spawnReaction(uid, id) {
    const r = reactionById(id);
    const a = this.avatars.get(uid);
    if (!r || !a || this.hidden.has(uid)) return;
    const g = a.av.group.position;
    this.fx.spawn({ x: g.x, y: g.y + a.av.headHeight - 0.2, z: g.z }, r.emoji, this.gfx.effects ? 6 : 3);
  }

  toggleEmoteBar(force) {
    const bar = $('#emoteBar');
    const open = typeof force === 'boolean' ? force : bar.hidden;
    bar.hidden = !open;
    $('#emoteBtn').classList.toggle('on', open);
    $('#emoteBtn').setAttribute('aria-pressed', String(open));
    if (open) this.renderEmoteBar();
  }
  renderEmoteBar() {
    if ($('#emoteBar').hidden) return;
    const cur = this.me?.e || 0;
    $$('#emoteRow button').forEach((b) => b.classList.toggle('on', Number(b.dataset.id) === cur && emoteById(cur)?.dur === 0));
  }

  updateSitHint(force) {
    if (!force && this.frame % 8) return;
    const me = this.me, el = $('#sitHint');
    let text = null;
    if (me.seat || me.e === 4) text = tr('일어나기');
    else if (me.onGround && !this.buildOn) {
      const s = this.world.nearestSeat(me.x, me.z, 1.3);
      if (s && Math.abs(s.y - me.y) < 1.2) text = s.mode === 'lie' ? tr('눕기') : tr('앉기');
    }
    el.hidden = !text;
    if (text && $('#sitHintText').textContent !== text) $('#sitHintText').textContent = text;
  }

  // ---------------------------------------------------------------- 상태 배지
  async setStatus(text) {
    const st = cleanStatus(text);
    this.status = st;
    saveStatus(st);
    try { await update(this.r(`members/${this.code}/${this.uid}`), { st: st || null }); } catch (e) { toast(tr('상태를 바꾸지 못했어요: ') + e.message, 'err'); }
    this.renderStatus();
  }
  renderStatus() {
    const box = $('#statusChips');
    const opts = ['', ...STATUS_PRESETS];
    box.innerHTML = opts.map((s) => `<button type="button" class="chip ${s === this.status ? 'on' : ''}" data-s="${esc(s)}">${s ? esc(statusText(s)) : tr('없음')}</button>`).join('');
    const custom = this.status && !STATUS_PRESETS.includes(this.status);
    if (document.activeElement !== $('#statusInput')) $('#statusInput').value = custom ? this.status : '';
  }

  toggleFirstPerson(force) {
    this.fp = typeof force === 'boolean' ? force : !this.fp;
    this.cam.setFirstPerson(this.fp);
    $('#roomScreen').classList.toggle('first-person', this.fp);
    const b = $('#fpBtn');
    b.classList.toggle('on', this.fp);
    b.setAttribute('aria-pressed', String(this.fp));
    b.title = this.fp ? tr('3인칭으로 돌아가기 (V)') : tr('1인칭 시점 (V)');
    this.refreshFace(this.uid); // 1인칭에선 내 얼굴 화면을 숨겨요
    if (this.fp) { this.world.ghost.visible = false; toast(tr('1인칭 시점 · V 키로 돌아와요')); }
  }

  bindUI() {
    const sig = { signal: this.ac.signal };
    const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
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
      if (!$('#screenView').hidden) { if (e.key === 'Escape') this.screen.closeView(); return; }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); this.undoBlock(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter' || e.code === 'KeyT') {
        e.preventDefault();
        if (this.chatBlocked) { toast(tr('채팅이 잠겨 있어요'), 'err'); return; }
        $('#chatInput').focus();
        return;
      }
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this.jump(); return; }
      if (e.code === 'KeyB') { this.toggleBuild(); return; }
      if (e.code === 'KeyV') { this.toggleFirstPerson(); return; }
      if (e.code === 'KeyR') { this.cam.reset(this.me.ry); return; }
      if (e.code === 'KeyE') { if (!e.repeat) this.toggleSeat(); return; }
      const dg = /^Digit([1-6])$/.exec(e.code);
      if (dg) { this.emote(Number(dg[1])); return; }
      if (/^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(e.code)) { e.preventDefault(); this.keys.add(e.code); this.clickTarget = null; this.world.marker.visible = false; }
    }, sig);
    addEventListener('keyup', (e) => this.keys.delete(e.code), sig);
    addEventListener('blur', () => { this.keys.clear(); this.stick.reset(); }, sig);
    addEventListener('resize', () => this.world.resize(), sig);
    addEventListener('pagehide', () => { this.leave(null, true); }, sig);
    addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); }, sig); // 뒤로 가기로 되살아난 화면은 새로 입장

    // 채팅은 한 번 보내면 입력창에서 빠져나와요 → 바로 걸어 다닐 수 있고, 다시 치려면 Enter
    $('#chatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const i = $('#chatInput');
      this.sendChat(i.value);
      i.value = '';
      i.blur();
    }, sig);
    $('#chatInput').onblur = () => { $('#chatInput').placeholder = this.chatBlocked ? tr('채팅이 잠겨 있어요') : CHAT_PLACEHOLDER; };
    $('#chatInput').onfocus = () => { $('#chatInput').placeholder = tr('메시지 · /heart /wave 같은 명령'); };

    $('#leaveBtn').onclick = () => this.leave(null);
    $('#jumpBtn').onclick = () => this.jump();
    $('#fpBtn').onclick = () => this.toggleFirstPerson();
    this.bindCameraPanel(sig);
    $('#buildBtn').onclick = () => this.toggleBuild();
    $('#micBtn').onclick = () => this.toggleMic();
    $('#videoBtn').onclick = () => this.toggleVideo();
    $('#screenBtn').onclick = () => this.screen.toggle();
    $('#spkBtn').onclick = () => this.toggleSpeaker();
    $('#trackBtn').onclick = () => this.setTracking(!this.trackingOn);
    $('#emoteBtn').onclick = () => this.toggleEmoteBar();
    $('#sitHint').onclick = () => this.toggleSeat();
    $('#settingsBtn').onclick = () => { this.renderSettings(); showModal('settingsModal'); };
    this.prefs = initPrefs(this, this.ac.signal);
    $('#prefsBtn').onclick = () => this.prefs.open();
    libBus.addEventListener('map', () => this.applyMap(), sig);

    // 참여자 팝오버 (예전 왼쪽 사이드바)
    const pop = $('#peoplePop'), pbtn = $('#sideToggle');
    const setPeople = (open) => {
      pop.hidden = !open;
      pbtn.setAttribute('aria-expanded', String(open));
      pbtn.classList.toggle('on', open);
      if (open) { this.renderPeople(); this.renderStatus(); }
    };
    this.setPeople = setPeople;
    pbtn.onclick = () => setPeople(pop.hidden);
    document.addEventListener('pointerdown', (e) => {
      if (!pop.hidden && !e.target.closest('#peoplePop, #sideToggle, #avatarMenu, .modal')) setPeople(false);
    }, sig);
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden && !document.querySelector('.modal:not([hidden])')) setPeople(false); }, sig);
    setPeople(false);
    $('#statusChips').onclick = (e) => {
      const b = e.target.closest('button[data-s]');
      if (b) this.setStatus(b.dataset.s);
    };
    $('#statusForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#statusInput').value;
      $('#statusInput').blur();
      this.setStatus(v);
    }, sig);

    // 이모트 바
    $('#emoteRow').innerHTML = EMOTES.map((x) => `<button type="button" data-id="${x.id}" title="${esc(x.label)} (${x.id})">${x.icon}<small>${esc(x.label)}</small><kbd>${x.id}</kbd></button>`).join('');
    $('#reactRow').innerHTML = REACTIONS.map((x) => `<button type="button" data-id="${x.id}" title="${esc(x.label)} (/${esc(x.cmd[0])})">${x.emoji}</button>`).join('');
    $('#emoteRow').onclick = (e) => { const b = e.target.closest('button'); if (b) this.emote(Number(b.dataset.id)); };
    $('#reactRow').onclick = (e) => { const b = e.target.closest('button'); if (b) this.react(Number(b.dataset.id)); };
    this.toggleEmoteBar(false);

    // 블록 툴바
    $$('#buildModes button').forEach((b) => {
      b.onclick = () => {
        $$('#buildModes button').forEach((x) => x.classList.toggle('on', x === b));
        this.buildMode = b.dataset.mode;
        this.world.ghost.visible = false;
      };
    });
    renderChoices($('#blockColors'), BLOCK_COLORS.map((c) => ({ id: c })), this.blockColor, (v) => { this.blockColor = v; }, 'sw');
    $('#undoBtn').onclick = () => this.undoBlock();
    $('#blockFileBtn').onclick = () => this.openBlockFiles();
    $$('#blockModal [data-close]').forEach((b) => b.addEventListener('click', () => showModal('blockModal', false), sig));
    $('#blockExport').onclick = () => {
      downloadJson(exportBlocks(this.world.blocks, { theme: normalizeTheme(this.meta?.theme) }), `chatroom-blocks-${this.code}.json`);
    };
    $('#blockImport').onchange = async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        const { map, skipped } = parseBlocks(await readJsonFile(f));
        if (skipped) toast(tr`잘못된 블록 ${skipped}개는 건너뛰었어요`);
        await this.applyBlockMap(map, f.name.slice(0, 40));
      } catch (err) { toast(err.message, 'err'); }
    };

    this.bindSettings();

    // 조이스틱 (모바일)
    this.stick = new Joystick($('#stick'), { signal: this.ac.signal, onStart: () => { this.clickTarget = null; this.world.marker.visible = false; } });

    // 바깥 클릭 시 메뉴 닫기
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#avatarMenu') && e.target.tagName !== 'CANVAS') this.hideMenu(); }, sig);

    // 조작 안내는 잠깐 보여 주고 사라져요
    const hint = $('#helpHint');
    hint.classList.remove('gone');
    clearTimeout(this.hintT);
    this.hintT = setTimeout(() => hint.classList.add('gone'), 7000);

    this.renderMicBtn();
    this.renderSpkBtn();
    this.renderVideoBtn();
    this.renderTrackBtn();
    this.screen.render();
    $('#buildBtn').classList.remove('on');
    $('#buildBar').hidden = true;
    $('#sitHint').hidden = true;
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
      if (!v) { toast(tr('방 제목을 입력해 주세요'), 'err'); return; }
      if (v !== this.meta.title) this.setRoom({ title: v.slice(0, 30) }).then((ok) => { if (ok) toast(tr('방 제목을 바꿨어요')); });
    };
    $('#sTitleSave').onclick = saveTitle;
    $('#sTitle').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); saveTitle(); } };
    const saveDesc = () => {
      const v = $('#sDesc').value.trim().slice(0, 60);
      if (v !== (this.meta.desc || '')) this.setRoom({ desc: v }).then((ok) => { if (ok) toast(tr('방 소개를 바꿨어요')); });
    };
    $('#sDescSave').onclick = saveDesc;
    $('#sDesc').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); saveDesc(); } };

    renderThemeGrid($('#sThemeChips'), THEMES, normalizeTheme(this.meta?.theme), (id) => this.setRoom({ theme: id }));
    $('#sLock').onchange = (e) => this.setRoom({ locked: e.target.checked });
    $('#sPrivate').onchange = (e) => this.setRoom({ isPrivate: e.target.checked });
    $('#sChatLock').onchange = (e) => this.setRoom({ chatLocked: e.target.checked });
    $('#sBuildLock').onchange = (e) => this.setRoom({ buildLocked: e.target.checked });
    $('#sShareLock').onchange = (e) => this.setRoom({ shareLocked: e.target.checked });
    bindRange($('#sMax'), (v) => { $('#sMaxLabel').textContent = v; });
    $('#sMax').onchange = (e) => {
      const n = Object.keys(this.members).length;
      const v = Math.max(+e.target.value, n);
      if (v !== +e.target.value) toast(tr`현재 ${n}명이 있어서 ${n}명보다 줄일 수 없어요`);
      this.setRoom({ maxUsers: v });
    };
    $('#sCopyCode').onclick = async () => toast((await copyText(this.code)) ? tr('방 번호를 복사했어요') : tr('복사하지 못했어요'), '');
    $('#sCopyLink').onclick = async () => {
      const url = new URL(location.href);
      url.search = '?room=' + this.code;
      toast((await copyText(url.toString())) ? tr('초대 링크를 복사했어요') : tr('복사하지 못했어요'));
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
    this.syncCamPanel = sync;
    bindRange(rot, (v) => { this.cam.setSettings({ rotate: v }); $('#camRotVal').textContent = fmt(v); });
    bindRange(zoom, (v) => { this.cam.setSettings({ zoom: v }); $('#camZoomVal').textContent = fmt(v); });
    inv.onchange = () => this.cam.setSettings({ invertY: inv.checked });
    $('#camReset').onclick = () => this.cam.reset(this.me.ry);
    $('#camDefault').onclick = () => { this.cam.resetSettings(); sync(); toast(tr('카메라 설정을 기본값으로 되돌렸어요')); };
    sync();
    setOpen(false);
  }

  toggleBuild() {
    if (!this.buildOn && this.buildBlocked) { toast(tr('블록 편집이 잠겨 있어요'), 'err'); return; }
    this.buildOn = !this.buildOn;
    $('#buildBtn').classList.toggle('on', this.buildOn);
    $('#buildBar').hidden = !this.buildOn;
    this.world.ghost.visible = false;
    if (this.buildOn) {
      if (this.fp) this.toggleFirstPerson(false); // 블록은 3인칭에서 편해요
      toast(tr('블록 모드 · 바닥이나 블록을 눌러 보세요 (Ctrl+Z 되돌리기)'));
    }
  }

  // ---------------------------------------------------------------- 마이크 · 스피커 · 카메라
  async toggleMic() {
    const want = !this.voice.micOn;
    const b = $('#micBtn');
    b.classList.add('busy');
    try {
      await this.voice.setMic(want, { deviceId: this.av.micId, gate: this.av.gate, gateOn: this.av.gateOn });
      b.classList.remove('err');
    } catch (e) {
      b.classList.add('err');
      toast(tr('마이크를 사용할 수 없어요: ') + micErrorText(e) + tr(' · 채팅은 계속 쓸 수 있어요'), 'err');
    }
    b.classList.remove('busy');
    this.renderMicBtn();
    this.posDirty = true;
  }
  toggleSpeaker() {
    this.voice.setSpeakerMuted(!this.voice.speakerMuted);
    this.renderSpkBtn();
  }
  async toggleVideo() {
    const b = $('#videoBtn');
    if (this.videoOn) {
      this.videoOn = false;
      this.voice.setCam(null);
      this.camera.release('send');
    } else {
      if (!hasMedia()) { toast(tr('이 브라우저는 카메라를 지원하지 않아요 (HTTPS 필요)'), 'err'); return; }
      b.classList.add('busy');
      try {
        await this.camera.acquire('send', this.av.camId);
        b.classList.remove('err');
      } catch (e) {
        b.classList.remove('busy');
        b.classList.add('err');
        toast(tr('카메라를 사용할 수 없어요: ') + micErrorText(e), 'err');
        return;
      }
      b.classList.remove('busy');
      if (this.destroyed) { this.camera.release('send'); return; }
      this.videoOn = true;
      this.voice.setCam(this.camera.track);
    }
    this.refreshFace(this.uid);
    this.renderVideoBtn();
    this.renderNametag(this.uid);
    this.posDirty = true;
  }
  // 카메라 트랙이 바뀌거나(장치 변경) 끊겼을 때
  onLocalCamera() {
    if (this.destroyed || this.switchingCam) return;
    const t = this.camera.track;
    if (this.videoOn) {
      if (t) this.voice.setCam(t);
      else { this.videoOn = false; this.voice.setCam(null); toast(tr('카메라 연결이 끊겼어요')); this.posDirty = true; }
    }
    if (!t && this.trackingOn) this.setTracking(false);
    this.refreshFace(this.uid);
    this.renderVideoBtn();
    this.renderNametag(this.uid);
  }
  renderMicBtn() {
    const on = !!this.voice?.micOn;
    const b = $('#micBtn');
    b.classList.toggle('live', on);
    if (!on) b.classList.remove('speaking');
    setIcon(b, on ? 'mic' : 'mic-off');
    b.title = on ? tr('마이크 끄기') : tr('마이크 켜기');
    b.setAttribute('aria-pressed', String(on));
  }
  renderSpkBtn() {
    const m = !!this.voice?.speakerMuted;
    const b = $('#spkBtn');
    b.classList.toggle('mute', m);
    setIcon(b, m ? 'vol-off' : 'vol');
    b.title = m ? tr('음소거 해제') : tr('스피커 음소거');
    b.setAttribute('aria-pressed', String(m));
  }
  renderVideoBtn() {
    const b = $('#videoBtn');
    b.classList.toggle('cam-on', this.videoOn);
    setIcon(b, this.videoOn ? 'video' : 'video-off');
    b.title = this.videoOn ? tr('카메라 끄기') : hasMedia() ? tr('카메라 켜기 (얼굴이 아바타 앞에 보여요)') : tr('이 브라우저는 카메라를 지원하지 않아요');
    b.setAttribute('aria-pressed', String(this.videoOn));
  }
  renderTrackBtn() {
    const b = $('#trackBtn');
    b.classList.toggle('on', this.trackingOn);
    b.setAttribute('aria-pressed', String(this.trackingOn));
    b.title = this.trackingOn ? tr('모션 트래킹 끄기') : tr('모션 트래킹 (카메라로 내 아바타 움직이기)');
  }

  // 얼굴 화면: 내 것은 거울 모드 · 1인칭에서 숨김, 다른 사람은 '얼굴 보기' 설정 · 숨긴 사람 반영
  refreshFace(id) {
    const a = this.avatars.get(id);
    if (!a) return;
    if (id === this.uid) {
      const on = this.videoOn && this.camera.active;
      a.av.setFace(on ? this.camera.video : null, { mirror: this.av.mirror });
      a.av.setFaceVisible(on && !this.fp);
      return;
    }
    const el = this.remoteCams.get(id);
    const on = !!el && a.cam && this.av.showFaces && !this.hidden.has(id);
    a.av.setFace(on ? el : null, { mirror: false });
  }
  onRemoteVideo(id, slot, el) {
    if (this.destroyed) return;
    if (slot === 'cam') {
      if (el) this.remoteCams.set(id, el); else this.remoteCams.delete(id);
      this.refreshFace(id);
    } else if (slot === 'scr') this.screen?.setRemote(id, el);
  }

  // ---------------------------------------------------------------- 모션 트래킹
  async setTracking(on) {
    if (on === this.trackingOn) { this.renderTrackBtn(); return; }
    if (!on) {
      this.trackingOn = false;
      this.tracker?.stop();
      this.camera.release('track');
      this.renderTrackBtn();
      this.prefs?.renderTrack();
      return;
    }
    if (!hasMedia()) { toast(tr('이 브라우저는 카메라를 지원하지 않아요 (HTTPS 필요)'), 'err'); return; }
    if (!this.trackOpts.face && !this.trackOpts.body && !this.trackOpts.hands) { toast(tr('설정 > 모션 트래킹에서 얼굴 · 상체 · 손 중 하나를 켜 주세요'), 'err'); return; }
    this.trackingOn = true;
    this.renderTrackBtn();
    try {
      await this.camera.acquire('track', this.av.camId);
    } catch (e) {
      this.trackingOn = false;
      this.renderTrackBtn();
      toast(tr('카메라를 사용할 수 없어요: ') + micErrorText(e), 'err');
      return;
    }
    if (this.destroyed || !this.trackingOn) { this.camera.release('track'); return; }
    if (!this.tracker) this.tracker = new Tracker({ onFrame: (f) => this.onTrackFrame(f), onState: (s, e) => this.onTrackState(s, e) });
    toast(tr('모션 트래킹 준비 중… (처음에는 모델을 내려받느라 몇 초 걸려요)'));
    this.tracker.start(this.camera.video, this.trackOpts).catch(() => {});
  }
  applyTrackOpts(patch) {
    this.trackOpts = { ...this.trackOpts, ...patch };
    this.tracker?.setOptions(this.trackOpts);
  }
  onTrackFrame(f) {
    this.avatars.get(this.uid)?.av.setTracking(f);
    if (!f) return;
    const now = performance.now();
    if (now - this.lastPoseSent < 1000 / (this.trackOpts.fps || 15) - 5) return;
    this.lastPoseSent = now;
    this.voice?.sendPose(encodePose(f));
  }
  onTrackState(s, e) {
    const text = { loading: tr('모델을 불러오는 중…'), running: tr('작동 중 · 영상은 기기 밖으로 나가지 않아요'), off: tr('꺼짐'), error: tr('오류로 꺼졌어요') }[s] || s;
    const el = $('#tState');
    if (el) el.textContent = text;
    if (s === 'running') toast(tr('모션 트래킹 시작'));
    if (s === 'error') {
      console.warn('[tracking]', e);
      toast(tr('모션 트래킹을 시작하지 못했어요 (기기 성능 · 네트워크 · 브라우저 지원을 확인해 주세요)'), 'err');
      this.trackingOn = false;
      this.camera.release('track');
      this.renderTrackBtn();
      this.prefs?.renderTrack();
    }
  }
  onRemotePose(id, buf) {
    if (this.destroyed || this.hidden.has(id)) return;
    const f = decodePose(buf);
    if (f) this.avatars.get(id)?.av.setTracking(f);
  }

  // ---------------------------------------------------------------- 개인 설정 적용 (prefs-ui 에서 호출)
  applyAV(patch) {
    const prev = this.av;
    this.av = { ...prev, ...patch };
    if ('micId' in patch && patch.micId !== prev.micId) this.voice?.setMicDevice(patch.micId).catch((e) => toast(tr('마이크를 바꾸지 못했어요: ') + micErrorText(e), 'err'));
    if ('gate' in patch || 'gateOn' in patch) this.voice?.setGate(this.av.gate, this.av.gateOn);
    if ('camId' in patch && patch.camId !== prev.camId && this.camera.users.size) {
      this.switchingCam = true;
      this.camera.switchDevice(patch.camId)
        .catch((e) => toast(tr('카메라를 바꾸지 못했어요: ') + micErrorText(e), 'err'))
        .finally(() => { this.switchingCam = false; this.onLocalCamera(); });
    }
    if ('spkId' in patch && patch.spkId !== prev.spkId) {
      this.mixer.ensure();
      this.mixer.setSink(patch.spkId).then((ok) => { if (!ok) toast(tr('이 브라우저에서는 스피커를 고를 수 없어요'), 'err'); });
    }
    if ('spatial' in patch) this.mixer.setSpatial(this.av.spatial);
    if ('mirror' in patch) this.refreshFace(this.uid);
    if ('showFaces' in patch) for (const id of this.avatars.keys()) if (id !== this.uid) this.refreshFace(id);
  }
  applyGfx(g) {
    this.gfx = g;
    this.world.applyGfx(resolveGfx(g));
    this.fx.setLimit(g.effects ? 60 : 18);
    this.refreshGlass();
  }
  presetSnapshot() {
    const p = this.profile;
    const look = { color: p.color, ears: p.ears, acc: p.acc, model: p.model || 'mini' };
    if (p.mf) look.mf = p.mf;
    return { look, status: this.status, cam: { ...this.cam.settings }, track: { ...this.trackOpts }, spatial: this.av.spatial, gfx: { ...this.gfx } };
  }
  async applyPreset(p) {
    if (p.look) await this.onApplyLook?.(p.look);
    if (typeof p.status === 'string' && p.status !== this.status) await this.setStatus(p.status);
    if (p.cam) { this.cam.setSettings(p.cam); this.syncCamPanel?.(); }
    if (p.track) { this.applyTrackOpts(p.track); saveTracking(this.trackOpts); }
    if (typeof p.spatial === 'boolean') { this.applyAV({ spatial: p.spatial }); saveAV(this.av); }
    if (p.gfx) { this.applyGfx(p.gfx); saveGfx(this.gfx); }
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
    $('#peopleCount2').textContent = `${n}/${this.meta.maxUsers}`;
    const note = $('#roomNote');
    note.hidden = !this.meta.desc;
    note.textContent = this.meta.desc || '';

    const btn = $('#settingsBtn');
    btn.hidden = !this.canMod;
    btn.classList.toggle('mod', this.isMod);
    btn.title = this.isHost ? tr('방 설정 (방장)') : tr('방 설정 (모더레이터)');
    if (!this.canMod) showModal('settingsModal', false);
  }

  renderPeople() {
    const ul = $('#peopleList');
    if (!ul || !this.meta || $('#peoplePop').hidden) return;
    const open = new Set($$('#peopleList li.open').map((li) => li.dataset.uid));
    const host = this.meta.hostUid;
    const rank = (id) => (id === host ? 2 : this.roleOf(id) === 'mod' ? 1 : 0);
    const list = Object.entries(this.members).sort((a, b) =>
      rank(b[0]) - rank(a[0]) || (b[0] === this.uid) - (a[0] === this.uid) || (a[1].joinedAt || 0) - (b[1].joinedAt || 0));
    ul.innerHTML = '';
    for (const [id, m] of list) {
      const a = this.avatars.get(id);
      const me = id === this.uid;
      const mic = me ? this.voice?.micOn : a?.mic;
      const cam = me ? this.videoOn : a?.cam;
      const hid = this.hidden.has(id);
      const li = document.createElement('li');
      li.className = 'person' + (hid ? ' hidden-user' : '') + (open.has(id) ? ' open' : '');
      li.dataset.uid = id;
      const st = m.st ? `<span class="stat" title="${esc(statusText(m.st))}">${esc(statusText(m.st))}</span>` : '';
      const share = this.screen?.sharerUid === id ? ` <span class="muted tiny">${icon('screen', 'sm')}</span>` : '';
      li.innerHTML = `${photoChip(id, m.name, m.color)}
        <span class="nm">${this.roleIcon(id)}${esc(m.name)}${me ? `<small>${tr('나')}</small>` : ''}${st}${share}</span>
        <span class="st ${mic ? 'on' : ''}" title="${mic ? tr('마이크 켜짐') : tr('마이크 꺼짐')}">${icon(mic ? 'mic' : 'mic-off', 'sm')}${cam ? icon('video', 'sm') : ''}</span>`;
      if (!me) {
        const v = this.volOf(id);
        const canKick = this.canKickTarget(id);
        const acts = document.createElement('span');
        acts.className = 'acts';
        let h = `<button data-a="v" title="${tr('볼륨 · 음소거')}" class="${v.m ? 'on' : ''}">${icon(v.m ? 'vol-off' : 'vol', 'sm')}</button>`;
        if (this.isHost) h += `<button data-a="m" class="blue" title="${this.mods[id] ? tr('모더레이터 해제') : tr('모더레이터 임명')}">${icon('shield', 'sm')}</button><button data-a="d" title="${tr('방장 위임')}">${icon('crown', 'sm')}</button>`;
        if (canKick) h += `<button data-a="k" class="red" title="${tr('강퇴')}">${icon('logout', 'sm')}</button><button data-a="b" class="red" title="${tr('강퇴 + 차단')}">${icon('ban', 'sm')}</button>`;
        h += `<button data-a="h" class="${hid ? 'on' : ''}" title="${hid ? tr('숨기기 해제') : tr('내 화면에서 숨기기')}">${icon('eye-off', 'sm')}</button><button data-a="r" class="red" title="${tr('신고')}">${icon('flag', 'sm')}</button>`;
        acts.innerHTML = h;
        acts.onclick = (e) => {
          const a2 = e.target.closest('button')?.dataset.a;
          if (a2 === 'v') li.classList.toggle('open');
          if (a2 === 'm') this.setMod(id, !this.mods[id]);
          if (a2 === 'd') this.delegate(id);
          if (a2 === 'k') this.kick(id, false);
          if (a2 === 'b') this.kick(id, true);
          if (a2 === 'h') this.setHiddenUser(id, !hid);
          if (a2 === 'r') this.report(id);
        };
        li.append(acts);
        // 개인 볼륨 0~200% · 음소거 (이 기기에 저장)
        const vol = document.createElement('div');
        vol.className = 'vol';
        vol.innerHTML = `<button type="button" class="ibtn flat" data-a="mute" title="${v.m ? tr('음소거 해제') : tr('음소거')}">${icon(v.m ? 'vol-off' : 'vol', 'sm')}</button><input type="range" min="0" max="200" step="5" value="${Math.round(v.v * 100)}" aria-label="${tr`${esc(m.name)} 볼륨`}"><b>${Math.round(v.v * 100)}%</b>`;
        const range = vol.querySelector('input');
        paintRange(range);
        range.oninput = () => { paintRange(range); vol.querySelector('b').textContent = range.value + '%'; this.setVolume(id, range.value / 100, this.volOf(id).m); };
        vol.querySelector('[data-a="mute"]').onclick = () => { const cur = this.volOf(id); this.setVolume(id, cur.v, !cur.m); this.renderPeople(); };
        li.append(vol);
      }
      ul.append(li);
    }
  }
  syncPersonVol(id) {
    const li = $(`#peopleList li[data-uid="${CSS.escape(id)}"]`);
    if (!li) return;
    const v = this.volOf(id);
    const r = li.querySelector('.vol input');
    if (r) { r.value = Math.round(v.v * 100); paintRange(r); li.querySelector('.vol b').textContent = r.value + '%'; }
  }

  markSpeaking(id, sp, mic) {
    if ($('#peoplePop').hidden) return; // 열 때 renderPeople 이 새로 그려요
    const li = $(`#peopleList li[data-uid="${CSS.escape(id)}"]`);
    if (!li) return;
    li.classList.toggle('speaking', !!sp);
    const st = li.querySelector('.st');
    const cam = id === this.uid ? this.videoOn : this.avatars.get(id)?.cam;
    if (st) { st.classList.toggle('on', !!mic); st.innerHTML = icon(mic ? 'mic' : 'mic-off', 'sm') + (cam ? icon('video', 'sm') : ''); }
  }

  renderSettings() {
    if (!this.meta) return;
    const m = this.meta;
    const badge = $('#roleBadge');
    badge.className = 'role-badge ' + (this.isHost ? 'host' : this.isMod ? 'mod' : '');
    badge.innerHTML = this.isHost ? `${icon('crown', 'sm crown')}${tr('방장')}` : this.isMod ? `${icon('crown', 'sm crown mod')}${tr('모더레이터')}` : '';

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
    $('#sShareLock').checked = !!m.shareLocked;
    $('#sMax').value = m.maxUsers;
    paintRange($('#sMax'));
    $('#sMaxLabel').textContent = m.maxUsers;
    setThemeGridValue($('#sThemeChips'), normalizeTheme(m.theme));

    this.renderManageList();

    const ul = $('#banList');
    const entries = Object.entries(this.bans);
    ul.innerHTML = entries.length ? '' : `<li class="muted empty-li">${tr('차단한 사람이 없어요')}</li>`;
    for (const [id, b] of entries) {
      const li = document.createElement('li');
      li.innerHTML = `<span>${icon('ban', 'sm')} ${esc(b.name || id.slice(0, 6))} <span class="muted tiny">${fmtTime(b.ts)}</span></span>`;
      const btn = document.createElement('button');
      btn.className = 'btn small';
      btn.textContent = tr('해제');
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
      li.innerHTML = `${photoChip(id, m.name, m.color)}<span class="nm">${this.roleIcon(id)}${esc(m.name)}${id === this.uid ? ` <small class="muted">${tr('(나)')}</small>` : ''}</span>`;
      if (id !== this.uid) {
        const acts = document.createElement('span');
        acts.className = 'acts';
        let h = '';
        if (this.isHost) h += `<button data-a="m" class="blue">${this.mods[id] ? tr('모더레이터 해제') : tr('모더레이터 임명')}</button><button data-a="d">${tr('방장 위임')}</button>`;
        if (this.canKickTarget(id)) h += `<button data-a="k" class="red">${tr('강퇴')}</button><button data-a="b" class="red">${tr('차단')}</button>`;
        if (!h && role) h = `<span class="muted tiny">${role === 'host' ? tr('방장') : tr('모더레이터')}</span>`;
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
    const patch = {
      name: p.nickname, color: p.color, ears: p.ears, acc: p.acc, model: p.model || 'mini', pv: p.photo ? (p.pv || 1) : null,
      mf: isSharedId(p.model) && (p.mf === 'glb' || p.mf === 'vrm') ? p.mf : null,
    };
    update(this.r(`members/${this.code}/${this.uid}`), patch).catch(() => {});
    if (this.isHost) update(this.r(`rooms/${this.code}`), { hostName: p.nickname }).catch(() => {});
  }

  // ---------------------------------------------------------------- 루프
  loop(now) {
    if (this.destroyed) return;
    this.perfTick(now - this.last);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.frame++;
    this.updateMe(dt);
    this.updateOthers(dt);
    this.voiceTick();
    this.audioTick();
    this.fx.update(dt);
    this.world.update(dt);
    this.screen.tick(this.world.camera.position);
    this.world.renderer.render(this.world.scene, this.world.camera);
    this.updateLabels();
    this.updateSitHint();
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }

  // 유리 효과: 그래픽 설정에서 이펙트를 껐거나 기기가 버거워하면 가벼운 모양으로
  refreshGlass(lite = this.perf.lite) { this.perf.lite = lite; setGlassLite(lite || !this.gfx.effects); }

  // 가만히 있어도 계속 느린 기기는 유리 효과를 가볍게 해요.
  // 카메라 · 트래킹을 켠 뒤로 화면이 느려졌으면 유리 효과를 먼저 줄이고, 그래도 느리면 해상도를 한 단계씩 낮추고, 둘 다 끄면 되돌려요.
  // 켜기 전 속도와 비교하므로 절전 모드처럼 원래 30fps 인 기기에서는 괜히 낮추지 않아요
  perfTick(ms) {
    const p = this.perf;
    if (ms > 250) return; // 탭을 떠났다 온 시간은 빼요
    const heavy = this.videoOn || this.trackingOn;
    if (heavy !== p.heavy) {
      p.heavy = heavy; p.ms = 0; p.n = 0; p.slow = 0;
      if (heavy) p.liteBefore = p.lite; else if (p.lite && p.liteBefore === false) this.refreshGlass(false);
      if (!heavy && p.scale !== 1) { p.scale = 1; this.world.setPerfScale(1); }
    }
    p.ms += ms; p.n++;
    if (p.ms < 1500) return;
    const avg = p.ms / p.n;
    p.ms = 0; p.n = 0;
    if (!heavy) {
      p.base = avg;
      p.slow = avg > 24 ? p.slow + 1 : 0;
      if (p.slow >= 3 && !p.lite) this.refreshGlass(true);
      return;
    }
    if (avg <= Math.max(21, p.base * 1.25)) return;
    if (!p.lite && this.gfx.effects) this.refreshGlass(true);
    else if (p.scale > 0.6) { p.scale = Math.max(0.6, p.scale - 0.15); this.world.setPerfScale(p.scale); }
  }

  updateMe(dt) {
    const k = this.keys;
    let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let speed = SPEED;
    if (!f && !r && (this.stick.x || this.stick.y)) { // 조이스틱은 민 만큼 빨라져요
      f = this.stick.y; r = this.stick.x;
      speed = SPEED * (0.25 + 0.75 * Math.min(1, Math.hypot(f, r)));
    }
    const me = this.me;
    let dir = null, follow = false;
    if (f || r) {
      const { forward, right } = this.cam.basis();
      dir = forward.multiplyScalar(f).add(right.multiplyScalar(r)).normalize();
      follow = f > 0 && Math.abs(r) < f * 0.35; // 거의 앞으로 갈 때만 카메라가 뒤를 따라 돌아요
      this.world.marker.visible = false;
    } else if (this.clickTarget) {
      const dx = this.clickTarget.x - me.x, dz = this.clickTarget.z - me.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.12) { this.clickTarget = null; this.world.marker.visible = false; }
      else { dir = new THREE.Vector3(dx / dist, 0, dz / dist); follow = true; }
    }
    // 움직이면 앉기 · 계속되는 이모트(춤 등)가 풀려요
    if (dir && (me.seat || (me.e && emoteById(me.e)?.dur === 0))) this.standUp();

    let moved = 0;
    if (dir && !me.seat) {
      const ox = me.x, oz = me.z;
      let step = speed * dt;
      if (this.clickTarget) step = Math.min(step, Math.hypot(this.clickTarget.x - me.x, this.clickTarget.z - me.z));
      this.world.moveWithCollision(me, dir.x * step, dir.z * step, R, me.y);
      moved = Math.hypot(me.x - ox, me.z - oz);
      if (!this.fp) {
        const want = Math.atan2(dir.x, dir.z);
        me.ry = angleDiff(me.ry + angleDiff(want, me.ry) * Math.min(1, dt * 12), 0);
      }
      if (this.clickTarget && moved < step * 0.2) {
        this.clickTarget.stuck += dt;
        // 클릭 이동 중 낮은 턱(블록 1칸)에 막히면 한 번 자동으로 점프해요
        if (!this.clickTarget.hopped && this.clickTarget.stuck > 0.12 && me.onGround) { this.clickTarget.hopped = true; this.jump(); }
        if (this.clickTarget && this.clickTarget.stuck > 0.9) { this.clickTarget = null; this.world.marker.visible = false; }
      } else if (this.clickTarget && moved >= step * 0.2 && me.onGround) this.clickTarget.stuck = 0;
    }
    // 1인칭: 몸이 항상 바라보는 방향을 향해요 (다른 사람 화면에서도 같은 쪽을 봐요)
    if (this.fp && !me.seat) {
      const { forward } = this.cam.basis();
      const face = Math.atan2(forward.x, forward.z);
      const dd = angleDiff(face, me.ry);
      if (Math.abs(dd) > 0.01) { me.ry = angleDiff(me.ry + dd * Math.min(1, dt * 14), 0); this.posDirty = true; }
    }

    this.stepVertical(dt);

    const moving = moved > 0.0005;
    if (moving !== me.moving) { me.moving = moving; this.posDirty = true; }
    if (moving) this.posDirty = true;

    // 시간이 정해진 이모트가 끝나면 상태를 비워요
    const a = this.avatars.get(this.uid);
    if (me.e && a && !a.av.emoteId) { me.e = 0; this.posDirty = true; this.renderEmoteBar(); }

    if (a) {
      this.placeAvatar(a, me.x, me.y, me.z, me.ry, me.seat?.mode || null);
      a.av.group.visible = !this.fp;
      a.av.update(dt, moving);
      const eye = me.seat ? Math.max(0.6, a.av.eyeHeight - (me.seat.mode === 'lie' ? 0.9 : a.av.sitDrop)) : a.av.eyeHeight;
      this.cam.update(dt, (this.camTarget || (this.camTarget = new THREE.Vector3())).set(me.x, me.y, me.z), me.ry, follow && moving, eye);
    }
    if (this.world.marker.visible) this.world.marker.rotation.y += dt * 2;

    const t = performance.now();
    if (this.posDirty && t - (this.lastPosAt || 0) > POS_INTERVAL) { this.lastPosAt = t; this.writePos(); }
  }

  // 중력 · 점프 · 착지 · 천장 · 받침이 사라지면 떨어지기
  stepVertical(dt) {
    const me = this.me, w = this.world;
    if (me.seat) return;
    // 블록이 내 자리에 생기는 등 몸이 고체 안에 끼었으면 빠져나와요
    if (w.blocked(me.x, me.z, R, me.y)) this.unstick();
    const ground = w.getGroundY(me.x, me.z, R, me.y);
    if (me.onGround) {
      if (ground < me.y - 0.001) me.onGround = false; // 받침이 없어졌거나 가장자리에서 내려감
      else if (ground > me.y) { me.y = ground; this.posDirty = true; } // 낮은 턱은 그냥 올라가요
    }
    if (me.onGround) { me.vy = 0; return; }
    me.vy = Math.max(-TERMINAL_V, me.vy - GRAVITY * dt);
    let ny = me.y + me.vy * dt;
    // 위로 올라가다 머리가 블록에 닿으면 멈춰요
    if (me.vy > 0 && w.blocked(me.x, me.z, R * 0.9, ny)) { ny = me.y; me.vy = 0; }
    if (me.vy <= 0 && ny <= ground) {
      const impact = Math.min(1.4, -me.vy / JUMP_V);
      ny = ground;
      me.onGround = true;
      me.vy = 0;
      if (impact > 0.25) this.avatars.get(this.uid)?.av.land(impact);
    }
    me.y = Math.max(0, Math.min(MAX_Y, ny));
    this.posDirty = true;
  }

  writePos(force) {
    this.posDirty = false;
    const me = this.me;
    const p = {
      x: Math.round(me.x * 100) / 100, z: Math.round(me.z * 100) / 100, r: Math.round(me.ry * 100) / 100,
      m: me.moving ? 1 : 0, j: me.jumps, mic: !!this.voice?.micOn, sp: !!this.voice?.speaking,
      y: Math.round(Math.max(0, Math.min(MAX_Y, me.y)) * 100) / 100,
    };
    if (this.videoOn) p.cam = true;
    if (me.e) p.e = me.e;
    if (me.eq) p.eq = me.eq;
    if (me.seat) p.s = me.seat.mode === 'lie' ? 2 : 1;
    if (me.rq) { p.rx = me.rx; p.rq = me.rq; }
    return set(this.r(`pos/${this.code}/${this.uid}`), p).catch((e) => { if (force) throw e; });
  }

  updateOthers(dt) {
    const kk = Math.min(1, dt * 10);
    for (const [id, a] of this.avatars) {
      if (id === this.uid || !a.target) continue;
      // 표시 위치(dispX/Z/Y)는 받은 위치를 부드럽게 따라가요
      if (a.dispX === undefined) { a.dispX = a.target.x; a.dispZ = a.target.z; a.dispY = a.target.y; }
      const dx = a.target.x - a.dispX, dz = a.target.z - a.dispZ;
      const dist = Math.hypot(dx, dz);
      if (dist > 6 || Math.abs(a.target.y - a.dispY) > 4) { a.dispX = a.target.x; a.dispZ = a.target.z; a.dispY = a.target.y; } else {
        a.dispX += dx * kk; a.dispZ += dz * kk;
        a.dispY += (a.target.y - a.dispY) * Math.min(1, dt * 14);
      }
      a.dispRy += angleDiff(a.ry, a.dispRy) * kk;
      this.placeAvatar(a, a.dispX, a.dispY, a.dispZ, a.dispRy, a.seat);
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

  // 공간 오디오 위치 갱신 (3프레임마다) + 적응형 영상 화질 (2초마다)
  audioTick() {
    if (this.frame % 3 === 0 && this.mixer?.ctx && this.av.spatial) {
      const me = this.me;
      const { forward } = this.cam.basis();
      this.mixer.setListener(me.x, me.y + EAR_Y, me.z, forward.x, forward.z);
      for (const [id, a] of this.avatars) {
        if (id === this.uid || a.dispX === undefined) continue;
        this.mixer.setSourcePos(id, a.dispX, a.dispY + EAR_Y, a.dispZ);
      }
    }
    if (this.frame % 120 === 0 && this.videoOn && this.voice) {
      const n = Math.max(1, Object.keys(this.members).length - 1);
      const base = n <= 3 ? 500_000 : n <= 6 ? 300_000 : 160_000;
      const fps = n <= 4 ? 20 : 15;
      for (const id of this.voice.peers.keys()) {
        const a = this.avatars.get(id);
        const d = a?.dispX === undefined ? 0 : Math.hypot(a.dispX - this.me.x, a.dispZ - this.me.z);
        // 멀리 있는 사람에게는 작고 가볍게, 아주 멀면 잠시 멈춰요 (상대 화면에서 얼굴이 아주 작게 보여요)
        const far = d > 28, mid = d > 12;
        this.voice.tune(id, 'cam', { maxBitrate: mid ? Math.round(base * 0.35) : base, maxFramerate: mid ? 12 : fps, scale: mid ? 2 : 1, active: !far });
      }
    }
  }

  updateLabels() {
    const cam = this.world.camera;
    const w = this.world.canvas.clientWidth, h = this.world.canvas.clientHeight;
    const v = this.labelV || (this.labelV = new THREE.Vector3());
    const camPos = cam.position;
    for (const [id, a] of this.avatars) {
      const g = a.av.group;
      const head = a.seat === 'lie' ? 0.75 : a.av.headHeight + a.av.jumpY;
      v.set(g.position.x, g.position.y + head, g.position.z);
      const dist = v.distanceTo(camPos);
      v.project(cam);
      const hideSelf = this.fp && id === this.uid;
      const onScreen = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.3;
      // 얼굴 화면: 화면 밖이면 갱신 안 함, 가까울수록 자주 (이펙트를 끄면 절반)
      if (a.av.hasFace) {
        let every = !onScreen || hideSelf ? 0 : dist < 6 ? 1 : dist < 14 ? 2 : 4;
        if (every && !this.gfx.effects) every *= 2;
        a.av.tickFace(this.frame, every);
      }
      const visible = !hideSelf && onScreen;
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
    const sharing = this.screen?.sharing;
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.bansUnsub?.();
    this.bansUnsub = null;
    try {
      const u = this.goneUpdate();
      if (sharing) u[`screen/${code}`] = null;
      if (unloading) { await update(this.r(''), u); return; } // 방은 남겨 둬요: 새로고침이면 곧 돌아와요
      if (wasMod) u[`mods/${code}/${uid}`] = null;
      let done = false;
      if (!others.length) {
        // 마지막 사람: 방과 남은 데이터를 한 번에 지워요
        done = await update(this.r(''), { ...emptyRoomPaths(code), [`members/${code}/${uid}`]: null }).then(() => true, () => false);
      } else if (wasHost) {
        const nextMod = forceClose ? null : others.find(([id]) => this.mods[id]);
        if (nextMod) { // 모더레이터가 있으면 방은 계속돼요: 가장 먼저 들어온 모더레이터가 방장
          u[`rooms/${code}/hostUid`] = nextMod[0];
          u[`rooms/${code}/hostName`] = nextMod[1].name;
          u[`mods/${code}/${nextMod[0]}`] = null;
        } else u[`rooms/${code}`] = null; // 모더레이터가 없으면 방 폐쇄
      }
      if (!done) await update(this.r(''), u);
      this.disarmDisconnect();
    } catch (e) { console.warn('leave', e.message); if (!unloading) await this.selfCleanup(false); }
    if (unloading) return;
    this.destroy();
    this.onExit?.(reason);
  }

  // 강퇴·방 폐쇄 등으로 밖에서 쫓겨난 경우. cleanup=true 이면 내 흔적과 남은 방 데이터를 정리해요.
  exit(reason, cleanup = false) {
    if (this.leaving) return;
    this.leaving = true;
    this.destroy();
    this.selfCleanup(cleanup);
    this.onExit?.(reason, !!this.kicked);
  }
  async selfCleanup(purge = true) {
    const { code, uid, db, seat } = this;
    this.disarmDisconnect();
    const paths = [`members/${code}/${uid}`, `pos/${code}/${uid}`, `mods/${code}/${uid}`];
    await update(ref(db), Object.fromEntries(paths.map((p) => [p, null]))).catch(() => {});
    if (seat != null) await remove(ref(db, `seats/${code}/${seat}`)).catch(() => {});
    if (purge) await purgeRoomData(db, code); // 마지막으로 나가는 사람의 정리만 규칙을 통과해요
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.relistenT);
    this.unsubs.forEach((u) => u());
    this.bansUnsub?.();
    this.bansUnsub = null;
    this.ac.abort();
    clearTimeout(this.volSaveT);
    saveVolumes(this.vols);
    this.prefs?.dispose();
    this.tracker?.stop();
    this.tracker = null;
    this.screen?.dispose();
    this.voice?.stop();
    this.camera.onChange = null;
    this.camera.releaseAll();
    this.mixer?.close();
    this.cam?.dispose();
    setGlassLite(false);
    clearTimeout(this.mapLoadT); clearTimeout(this.hintT); clearTimeout(this.hostGoneT);
    $('#mapLoading').hidden = true;
    $('#roomScreen').classList.remove('first-person');
    $('#chatInput').disabled = false;
    for (const a of this.avatars.values()) { a.av.dispose?.(); a.label.remove(); clearTimeout(a.bubbleT1); clearTimeout(a.bubbleT2); }
    this.avatars.clear();
    this.remoteCams.clear();
    $('#labels').innerHTML = '';
    this.fx?.dispose();
    this.chat?.dispose();
    this.world?.dispose();
    $('#scene').innerHTML = '';
    $('#mediaSink').innerHTML = '';
    for (const id of ['settingsModal', 'prefsModal', 'blockModal', 'reportModal']) showModal(id, false);
    $('#peoplePop').hidden = true;
    $('#emoteBar').hidden = true;
    $('#sitHint').hidden = true;
    $('#shareChip').hidden = true;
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
  // 색이 비치는 유리 위에서도 읽히게 밝기를 낮춰요 (THREE.Color 는 선형 값이라 곱하면 밝기가 그대로 비례해요)
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (lum > 0.11) c.multiplyScalar(0.11 / lum);
  return '#' + c.getHexString();
}
