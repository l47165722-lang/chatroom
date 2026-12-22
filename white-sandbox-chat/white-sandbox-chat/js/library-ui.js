// '내 3D 파일' 모달: .glb · .vrm 업로드 · 이름 수정 · 적용 · 삭제
import { $, $$, esc, toast, icon, showModal } from './ui.js';
import { listFiles, addFile, renameFile, removeFile, bus, getActiveMap, setActiveMap, fmtSize } from './library.js';
import { sharedFor, sharingAvailable } from './storage.js';
import { tr } from './i18n.js';

let kind = 'avatar';
let hooks = { getAvatarId: () => 'mini', applyAvatar: () => {}, shareAvatar: async () => false, onRemove: async () => {} };
let seq = 0;

const HINT = {
  avatar: tr('올린 아바타는 이 브라우저에 저장돼요. \'모두에게 공유\'를 누르면 공유 저장소에 올라가 다른 사람 화면에도 보여요(최대 30MB). 공유하지 않으면 다른 사람에게는 미니미로 보여요. .vrm 은 머리카락·옷 흔들림과 눈 깜빡임도 적용돼요.'),
  map: tr('올린 맵은 이 브라우저에 저장되고 나에게만 보여요. 적용하면 방의 기본 맵 대신 이 파일이 표시돼요.'),
};
const isOpen = () => !$('#libModal').hidden;

export function initLibraryUI(h) {
  hooks = { ...hooks, ...h };
  $$('#libTabs button').forEach((b) => { b.onclick = () => { kind = b.dataset.kind; render(); }; });
  $$('#libModal [data-close]').forEach((b) => { b.onclick = () => showModal('libModal', false); });
  $('#libModal').addEventListener('pointerdown', (e) => { if (e.target.id === 'libModal') showModal('libModal', false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) showModal('libModal', false); });

  const input = $('#libFile'), drop = $('#libDrop');
  input.onchange = () => { upload([...input.files]); input.value = ''; };
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); });
  drop.addEventListener('drop', (e) => upload([...(e.dataTransfer?.files || [])]));

  bus.addEventListener('change', () => { if (isOpen()) render(); });
  bus.addEventListener('map', () => { if (isOpen()) render(); });
}

export function openLibrary(k) {
  if (k) kind = k;
  showModal('libModal');
  render();
}
export const refreshLibrary = () => { if (isOpen()) render(); };

async function upload(files) {
  if (!files.length) return;
  let ok = 0;
  for (const f of files) {
    try { await addFile(kind, f); ok++; } catch (e) { toast(`${f.name}: ${e.message}`, 'err'); }
  }
  if (ok) toast(tr`${ok}개를 저장했어요 · '적용'을 눌러 사용하세요`);
}

async function render() {
  const my = ++seq;
  $$('#libTabs button').forEach((b) => b.classList.toggle('on', b.dataset.kind === kind));
  $('#libHint').textContent = HINT[kind] + (kind === 'avatar' && !sharingAvailable() ? tr(' (지금은 공유 저장소가 설정되지 않아 이 기기에서만 보여요)') : '');
  const dt = $('#libDropText');
  if (dt) dt.innerHTML = kind === 'avatar' ? tr('<b>.glb · .vrm 파일</b>을 끌어다 놓거나 눌러서 선택') : tr('<b>.glb 파일</b>을 끌어다 놓거나 눌러서 선택');
  $('#libFile').accept = kind === 'avatar' ? '.glb,.vrm,model/gltf-binary' : '.glb,model/gltf-binary';
  const ul = $('#libList');
  let items = [];
  try { items = await listFiles(kind); } catch (e) {
    ul.innerHTML = `<li class="lib-empty">${tr`이 브라우저에서는 파일을 저장할 수 없어요 (${esc(e?.message || tr('저장소 사용 불가'))})`}<br>${tr('시크릿 모드라면 일반 창에서 열어 주세요.')}</li>`;
    return;
  }
  if (my !== seq) return;
  const activeId = kind === 'avatar' ? hooks.getAvatarId() : getActiveMap();

  ul.innerHTML = '';
  // 맨 위: 기본값으로 되돌리기
  ul.append(row({
    id: null, name: kind === 'avatar' ? tr('기본 미니미') : tr('방 기본 맵'), meta: kind === 'avatar' ? tr('내장 캐릭터 · 색·귀·장식 설정 사용') : tr('방장이 정한 테마 맵'),
    active: kind === 'avatar' ? (!activeId || activeId === 'mini') : !activeId,
    fixed: true,
  }));
  for (const it of items) {
    ul.append(row({ id: it.id, name: it.name, meta: `${(it.fmt || 'glb').toUpperCase()} · ${fmtSize(it.size)} · ${new Date(it.createdAt).toLocaleDateString('ko-KR')}`, active: it.id === activeId }));
  }
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'lib-empty';
    li.textContent = kind === 'avatar' ? tr('아직 올린 아바타가 없어요') : tr('아직 올린 맵이 없어요');
    ul.append(li);
  }
}

function row({ id, name, meta, active, fixed }) {
  const li = document.createElement('li');
  li.className = 'lib-item' + (active ? ' active' : '');
  li.innerHTML = `<span class="lib-thumb">${icon(kind === 'avatar' ? 'users' : 'cube')}</span>
    <div class="lib-main"><input class="lib-name" maxlength="24" value="${esc(name)}" ${fixed ? 'readonly tabindex="-1"' : `aria-label="${tr('이름 수정')}"`}><div class="lib-meta">${esc(meta)}</div></div>
    <div class="lib-acts"></div>`;
  const acts = $('.lib-acts', li);
  if (active) acts.innerHTML = `<span class="state-tag">${tr('적용 중')}</span>`;
  else {
    const b = document.createElement('button');
    b.className = 'btn primary small';
    b.textContent = tr('적용');
    b.onclick = () => apply(id);
    acts.append(b);
  }
  if (!fixed && kind === 'avatar') {
    if (sharedFor(id)) acts.insertAdjacentHTML('afterbegin', `<span class="state-tag" title="${tr('공유 저장소에 올라가 있어요 · 모두에게 보여요')}">${tr('공유됨')}</span>`);
    else if (sharingAvailable()) {
      const sh = document.createElement('button');
      sh.className = 'btn small';
      sh.textContent = tr('모두에게 공유');
      sh.title = tr('공유 저장소에 올려 다른 사람 화면에도 이 아바타가 보이게 해요');
      sh.onclick = async () => { sh.disabled = true; await hooks.shareAvatar(id); sh.disabled = false; render(); };
      acts.prepend(sh);
    }
  }
  if (!fixed) {
    const d = document.createElement('button');
    d.className = 'ibtn flat';
    d.title = tr('삭제');
    d.innerHTML = icon('trash');
    d.onclick = async () => {
      if (!confirm(tr`'${$('.lib-name', li).value}' 파일을 삭제할까요?`)) return;
      if (kind === 'avatar' && hooks.getAvatarId() === id) await hooks.applyAvatar('mini');
      if (kind === 'avatar') await hooks.onRemove(id).catch(() => {});
      await removeFile(id).catch((e) => toast(e.message, 'err'));
    };
    acts.append(d);

    const inp = $('.lib-name', li);
    let orig = name;
    const commit = async () => {
      const v = inp.value.trim();
      if (v === orig) return;
      try { orig = await renameFile(id, v); inp.value = orig; } catch (e) { toast(e.message, 'err'); inp.value = orig; }
    };
    inp.onchange = commit;
    inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = orig; inp.blur(); } };
  }
  return li;
}

async function apply(id) {
  if (kind === 'avatar') await hooks.applyAvatar(id || 'mini');
  else setActiveMap(id);
  render();
}
