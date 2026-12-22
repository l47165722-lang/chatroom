// 신고하기: reports/{id} 에 '쓰기만' 가능 (읽기는 Firebase 콘솔의 관리자만). 30초에 1번으로 제한 (보안 규칙)
import { ref, push, update, serverTimestamp } from './firebase.js';
import { $, $$, toast, showModal } from './ui.js';
import { tr } from './i18n.js';

const REASONS = ['spam', 'abuse', 'sexual', 'other'];
let bound = false, ctx = null;

function bind() {
  if (bound) return;
  bound = true;
  $$('#reportModal [data-close]').forEach((b) => { b.onclick = () => showModal('reportModal', false); });
  $('#reportModal').addEventListener('pointerdown', (e) => { if (e.target.id === 'reportModal') showModal('reportModal', false); });
  $('#reportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!ctx) return;
    const { db, code, uid, target, name, onHide } = ctx;
    const reason = $('#reportForm').querySelector('input[name="reason"]:checked')?.value;
    if (!REASONS.includes(reason)) return;
    const text = $('#reportText').value.replace(/\s+/g, ' ').trim().slice(0, 200);
    const err = $('#reportError');
    err.hidden = true;
    const key = push(ref(db, 'reports')).key;
    const rec = { by: uid, target, name: name.slice(0, 12), room: code, reason, ts: serverTimestamp() };
    if (text) rec.text = text;
    try {
      await update(ref(db), { [`reports/${key}`]: rec, [`reportRate/${uid}`]: serverTimestamp() });
    } catch (ex) {
      err.textContent = /permission/i.test(ex?.message || '') ? tr('잠시 뒤에 다시 신고해 주세요 (30초에 한 번)') : tr('신고하지 못했어요: ') + (ex?.message || ex);
      err.hidden = false;
      return;
    }
    if ($('#reportHide').checked) onHide?.(target);
    showModal('reportModal', false);
    toast(tr('신고가 접수되었어요. 알려 주셔서 고마워요'));
    ctx = null;
  });
}

/** target: 신고할 사람 uid, name: 표시 이름 */
export function openReport(c) {
  bind();
  ctx = c;
  $('#reportWho').textContent = tr`'${c.name}' 님을 신고해요. 운영자가 확인 후 조치해요.`;
  $('#reportText').value = '';
  $('#reportHide').checked = true;
  $('#reportError').hidden = true;
  const first = $('#reportForm input[name="reason"]');
  if (first) first.checked = true;
  showModal('reportModal');
}
