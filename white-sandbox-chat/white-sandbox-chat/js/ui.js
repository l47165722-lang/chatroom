// 작은 UI 도우미
import { tr, LOCALE } from './i18n.js';
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3200);
}

export function showModal(id, on = true) {
  $('#' + id).hidden = !on;
}

export function loading(on) { $('#loading').hidden = !on; }

export function showScreen(id) {
  for (const s of ['loginScreen', 'lobbyScreen', 'roomScreen']) $('#' + s).hidden = s !== id;
}

export function fmtTime(ts) {
  const d = new Date(ts || Date.now());
  return d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
}

// 칩/색상 선택 그룹 렌더
export function renderChoices(container, items, current, onPick, cls = 'chip') {
  container.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls + (it.id === current ? ' on' : '');
    if (cls === 'sw') { b.style.background = it.id; b.title = it.id; } else b.textContent = it.label;
    b.onclick = () => {
      [...container.children].forEach((c) => c.classList.remove('on'));
      b.classList.add('on');
      onPick(it.id);
    };
    container.append(b);
  }
}

export const isTouch = () => matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- 아이콘 / 슬라이더 / 테마 선택
export const icon = (id, cls = '') => `<svg class="i ${cls}"><use href="#i-${id}"/></svg>`;
export function setIcon(el, id) { el?.querySelector('use')?.setAttribute('href', '#i-' + id); }

// 슬라이더 채움 비율(--p)을 갱신하고, 입력 시 계속 맞춰 줌
export function paintRange(input) {
  input.style.setProperty('--p', ((input.value - input.min) / (input.max - input.min)) * 100 + '%');
}
export function bindRange(input, onInput) {
  input.addEventListener('input', () => { paintRange(input); onInput?.(+input.value); });
  paintRange(input);
}

// 맵 테마 선택 카드 (색 그라데이션 + 이름)
export function renderThemeGrid(container, themes, current, onPick) {
  container.innerHTML = '';
  for (const t of themes) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'theme-card' + (t.id === current ? ' on' : '');
    b.dataset.id = t.id;
    b.innerHTML = `<span class="theme-sw" style="background:linear-gradient(145deg, ${t.colors[0]}, ${t.colors[1]})"></span><span>${esc(t.label)}</span>`;
    b.onclick = () => { setThemeGridValue(container, t.id); onPick(t.id); };
    container.append(b);
  }
}
export function setThemeGridValue(container, id) {
  [...container.children].forEach((c) => c.classList.toggle('on', c.dataset.id === id));
}

// ---------------------------------------------------------------- 프로필 사진 칩
// 사진이 있으면 사진을, 없으면 아바타 컬러 + 이름 첫 글자를 보여줘요. data-uid 로 나중에 사진만 갈아끼울 수 있어요.
const SAFE_PHOTO_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;
const SAFE_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const safePhotoUrl = (url) => (typeof url === 'string' && url.length <= 30000 && SAFE_PHOTO_RE.test(url) ? url : null);
export const safeColor = (c, fallback = '#dddddd') => (typeof c === 'string' && SAFE_COLOR_RE.test(c) ? c : fallback);

const photoStore = new Map(); // uid -> validated dataURL
export function setPhoto(uid, url) {
  const safe = safePhotoUrl(url);
  if (safe) photoStore.set(uid, safe); else photoStore.delete(uid);
  for (const el of $$(`.ph[data-uid="${CSS.escape(uid)}"]`)) paintPhoto(el, uid);
}
export const getPhoto = (uid) => photoStore.get(uid) || null;
function paintPhoto(el, uid) {
  const url = photoStore.get(uid);
  el.style.backgroundImage = url ? `url("${url}")` : '';
  el.classList.toggle('has', !!url);
}
export function photoChip(uid, name, color, size = '') {
  const url = photoStore.get(uid);
  const bg = safeColor(color);
  const style = `background-color:${bg};${url ? `background-image:url(&quot;${url}&quot;)` : ''}`;
  return `<span class="ph ${esc(size)}${url ? ' has' : ''}" data-uid="${esc(uid)}" style="${style}">${esc(String(name || '?').trim().slice(0, 1))}</span>`;
}

// 이미지 파일 → 정사각형 중앙 크롭 → 작은 data URL (DB 에 저장하기 좋은 크기)
export async function imageToAvatarData(file, size = 112) {
  if (!/^image\//.test(file.type)) throw new Error(tr('이미지 파일만 올릴 수 있어요'));
  if (file.size > 12 * 1024 * 1024) throw new Error(tr('이미지가 너무 커요 (최대 12MB)'));
  const bmp = await createImageBitmap(file).catch(() => { throw new Error(tr('이미지를 읽을 수 없어요')); });
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  bmp.close?.();
  for (const q of [0.82, 0.7, 0.55]) {
    const url = c.toDataURL('image/webp', q);
    if (url.startsWith('data:image/webp') && url.length <= 28000) return url;
  }
  const jpg = c.toDataURL('image/jpeg', 0.7);
  if (jpg.length > 28000) throw new Error(tr('이미지를 충분히 줄이지 못했어요. 다른 사진을 골라 주세요'));
  return jpg;
}

// 클립보드 복사 (권한이 없으면 예전 방식으로 한 번 더 시도)
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 아래 폴백 */ }
  const t = document.createElement('textarea');
  t.value = text; t.style.cssText = 'position:fixed;opacity:0';
  document.body.append(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}
