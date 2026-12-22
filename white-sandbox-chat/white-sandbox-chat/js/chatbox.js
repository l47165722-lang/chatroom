// 화면 왼쪽 아래 반투명 채팅 내역 창 + 도배 방지 스로틀
// - 메시지 HTML 은 모두 esc() / photoChip() 을 거쳐요 (XSS 방지는 ui.js 와 같은 규칙)
// - 모바일에서는 버튼으로 접을 수 있고, 접은 동안 온 메시지 수를 버튼에 보여 줘요 (접기 모양은 CSS 가 모바일에서만 적용해요)
// - 위로 올려 보는 중이면 자동 스크롤을 멈추고 '새 메시지' 버튼을 띄워요
import { $, esc, fmtTime, photoChip } from './ui.js';
import { loadChatHidden, saveChatHidden } from './settings.js';
import { tr } from './i18n.js';

const MAX_NODES = 150;

export class ChatBox {
  constructor() {
    this.scroll = $('#chatScroll');
    this.log = $('#chatLog');
    this.newBtn = $('#chatNew');
    this.pending = 0;
    this.onScroll = () => { if (this.atBottom()) this.hideNew(); };
    this.scroll.addEventListener('scroll', this.onScroll, { passive: true });
    this.newBtn.onclick = () => this.toBottom();
    this.box = $('#chatBox');
    this.toggleBtn = $('#chatToggle');
    this.toggleBtn.onclick = () => { this.setCollapsed(!this.collapsed); saveChatHidden(this.collapsed); };
    this.setCollapsed(loadChatHidden());
  }
  setCollapsed(on) {
    this.collapsed = on;
    this.box.classList.toggle('collapsed', on);
    this.toggleBtn.setAttribute('aria-expanded', String(!on));
    $('#chatToggleText').textContent = on ? tr('채팅') : tr('채팅 숨기기');
    this.setUnread(0);
    if (!on) this.toBottom(); // 접혀 있는 동안에는 스크롤 위치를 맞출 수 없어요
  }
  setUnread(n) {
    this.unread = n;
    const el = $('#chatUnread');
    el.hidden = !n;
    el.textContent = n > 99 ? '99+' : n;
  }
  atBottom() { const s = this.scroll; return s.scrollHeight - s.scrollTop - s.clientHeight < 40; }
  toBottom() { this.scroll.scrollTop = this.scroll.scrollHeight; this.hideNew(); }
  hideNew() { this.pending = 0; this.newBtn.hidden = true; }
  push(el, mine = false) {
    const stick = this.atBottom() || mine;
    this.log.append(el);
    while (this.log.children.length > MAX_NODES) this.log.firstChild.remove();
    if (stick) this.toBottom();
    else { this.pending++; this.newBtn.hidden = false; this.newBtn.textContent = tr`새 메시지 ${this.pending > 99 ? '99+' : this.pending}개 ↓`; }
  }
  /** msg: { uid, name, text, ts }, color: 이미 검증된 색, nameColor: 글자용 진한 색 */
  message(msg, { color, nameColor, mine = false, mention = false, fresh = false } = {}) {
    const el = document.createElement('div');
    el.className = 'msg' + (mine ? ' mine' : '') + (mention ? ' mention' : '');
    el.dataset.uid = msg.uid;
    el.innerHTML = `${photoChip(msg.uid, msg.name, color)}<span class="body"><span class="n" style="color:${nameColor}">${esc(msg.name)}</span>${esc(msg.text)}<span class="tm">${fmtTime(msg.ts)}</span></span>`;
    this.push(el, mine);
    if (this.collapsed && fresh && !mine) this.setUnread(this.unread + 1);
    return el;
  }
  // 입장 · 퇴장 · 설정 변경 같은 시스템 안내 (은은한 스타일)
  sys(text, kind = '') {
    const el = document.createElement('div');
    el.className = 'msg sys' + (kind ? ' ' + kind : '');
    el.textContent = text;
    this.push(el);
    return el;
  }
  clear() { this.log.innerHTML = ''; this.hideNew(); }
  dispose() {
    this.scroll.removeEventListener('scroll', this.onScroll);
    this.newBtn.onclick = null;
    this.toggleBtn.onclick = null;
    this.clear();
  }
}

// 도배 방지: 최소 간격 · 짧은 시간 연속 전송 · 같은 말 반복을 막아요. (서버 규칙도 사용자별 전송 간격을 한 번 더 검사해요)
export class ChatThrottle {
  constructor({ minGap = 900, burst = 5, windowMs = 8000, cooldown = 6000, repeat = 3, repeatWindow = 30000 } = {}) {
    Object.assign(this, { minGap, burst, windowMs, cooldown, repeat, repeatWindow });
    this.sent = [];
    this.until = 0;
    this.recent = [];
  }
  /** 보낼 수 있으면 { ok: true }, 아니면 { ok: false, wait(ms), reason } */
  check(text, now = Date.now()) {
    if (now < this.until) return { ok: false, wait: this.until - now, reason: 'cooldown' };
    const last = this.sent[this.sent.length - 1] || 0;
    if (now - last < this.minGap) return { ok: false, wait: this.minGap - (now - last), reason: 'gap' };
    this.sent = this.sent.filter((t) => now - t < this.windowMs);
    if (this.sent.length >= this.burst) {
      this.until = now + this.cooldown;
      return { ok: false, wait: this.cooldown, reason: 'burst' };
    }
    const norm = String(text).replace(/\s+/g, ' ').trim().toLowerCase();
    this.recent = this.recent.filter((r) => now - r.t < this.repeatWindow);
    if (this.recent.filter((r) => r.s === norm).length >= this.repeat - 1) return { ok: false, wait: 0, reason: 'repeat' };
    return { ok: true };
  }
  record(text, now = Date.now()) {
    this.sent.push(now);
    this.recent.push({ s: String(text).replace(/\s+/g, ' ').trim().toLowerCase(), t: now });
  }
}

export function throttleMessage(r) {
  const sec = Math.max(1, Math.ceil(r.wait / 1000));
  if (r.reason === 'repeat') return tr('같은 말을 너무 자주 보내고 있어요');
  if (r.reason === 'burst' || r.reason === 'cooldown') return tr`메시지를 너무 빨리 보내고 있어요 · ${sec}초 뒤에 다시 보내 주세요`;
  return tr('조금 천천히 보내 주세요');
}
