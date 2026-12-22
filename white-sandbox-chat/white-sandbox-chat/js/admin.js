// 관리자 신고함: Firebase 콘솔에서 admins/{uid} = true 로 지정한 사람에게만 보여요 (보안 규칙이 한 번 더 확인해요)
import { db, ref, get, remove, query, limitToLast } from './firebase.js';
import { $, $$, esc, toast, showModal } from './ui.js';
import { tr, LOCALE } from './i18n.js';

const REASON = { spam: tr('도배 · 스팸'), abuse: tr('욕설 · 괴롭힘'), sexual: tr('음란 · 선정성'), other: tr('기타') };

export async function initAdmin(uid) {
  const btn = $('#adminBtn');
  btn.hidden = true;
  if (!uid) { showModal('adminModal', false); return; }
  const ok = await get(ref(db, `admins/${uid}`)).then((s) => s.val() === true, () => false);
  btn.hidden = !ok;
}

async function render() {
  const ul = $('#adminList');
  ul.innerHTML = `<li class="muted empty-li">${tr('불러오는 중…')}</li>`;
  let list;
  try { list = Object.entries((await get(query(ref(db, 'reports'), limitToLast(100)))).val() || {}).reverse(); } catch (e) {
    ul.innerHTML = `<li class="muted empty-li">${tr`신고를 불러오지 못했어요 (${esc(e.message)})`}</li>`;
    return;
  }
  ul.innerHTML = list.length ? '' : `<li class="muted empty-li">${tr('들어온 신고가 없어요')}</li>`;
  for (const [id, r] of list) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="nm"><b>${esc(r.name)}</b> · ${esc(REASON[r.reason] || r.reason)} <span class="muted tiny">#${esc(r.room)} · ${esc(new Date(r.ts).toLocaleString(LOCALE))}</span>
      ${r.text ? `<br>${esc(r.text)}` : ''}<br><span class="muted tiny">${tr('대상')} ${esc(r.target)}<br>${tr('신고자')} ${esc(r.by)}</span></span>
      <span class="acts"><button type="button" class="btn small">${tr('처리 완료')}</button></span>`;
    li.querySelector('button').onclick = async () => {
      if (!confirm(tr('이 신고를 목록에서 지울까요?'))) return;
      try { await remove(ref(db, `reports/${id}`)); li.remove(); } catch (e) { toast(tr('실패: ') + e.message, 'err'); }
    };
    ul.append(li);
  }
}

$('#adminBtn').onclick = () => { showModal('adminModal'); render(); };
$$('#adminModal [data-close]').forEach((b) => b.addEventListener('click', () => showModal('adminModal', false)));
