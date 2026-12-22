// 화면 언어: 사용자 지역이 일본이면 일본어, 아니면 한국어
// - 지역은 기기 시간대와 브라우저 언어로 판단해요. (IP 위치 조회 같은 외부 서비스에는 아무것도 보내지 않아요)
// - 주소에 ?lang=ja 또는 ?lang=ko 를 붙이면 직접 고를 수 있고, 이 기기에 기억돼요. ?lang=auto 는 자동으로 되돌려요
// - 한국어 원문이 곧 번역 키예요: tr('저장') · tr`${name} 님이 들어왔어요` → i18n-ja.js 의 '{0} 님이 들어왔어요'
const KEY = 'whiteSandbox.lang.v1';

function detect() {
  let saved = null;
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'ja' || q === 'ko') localStorage.setItem(KEY, q);
    else if (q === 'auto') localStorage.removeItem(KEY);
    if (q === 'ja' || q === 'ko') return q;
    saved = localStorage.getItem(KEY);
  } catch { /* 저장 불가 환경은 자동으로 */ }
  if (saved === 'ja' || saved === 'ko') return saved;
  let zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* noop */ }
  return zone === 'Asia/Tokyo' || zone === 'Japan' || /^ja\b/i.test(navigator.language || '') ? 'ja' : 'ko';
}

export let LANG = detect();
let dict = null;
if (LANG === 'ja') {
  try { dict = (await import('./i18n-ja.js')).default; } catch (e) { console.warn('[i18n]', e); LANG = 'ko'; }
}
export const LOCALE = LANG === 'ja' ? 'ja-JP' : 'ko-KR';

export function tr(s, ...vals) {
  const key = Array.isArray(s) ? s.reduce((a, part, i) => a + `{${i - 1}}` + part) : s;
  let out = key;
  if (dict) {
    if (Object.hasOwn(dict, key)) out = dict[key];
    else console.warn('[i18n] 번역 없음:', key);
  }
  return vals.length ? out.replace(/\{(\d+)\}/g, (_, i) => String(vals[i])) : out;
}

// index.html 에 적힌 글자 · 속성을 한 번에 바꿔요 (사용자가 쓴 글이 화면에 생기기 전에 한 번만)
const HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/;
if (dict) {
  document.documentElement.lang = 'ja';
  document.title = tr(document.title);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const n = walk.currentNode, text = n.data.trim();
    if (HANGUL.test(text) && !n.parentElement.closest('script, style')) n.data = n.data.replace(text, () => tr(text));
  }
  for (const name of ['title', 'placeholder', 'aria-label']) {
    for (const el of document.querySelectorAll(`[${name}]`)) if (HANGUL.test(el.getAttribute(name))) el.setAttribute(name, tr(el.getAttribute(name)));
  }
  for (const a of document.querySelectorAll('a[href="privacy.html"]')) a.href = 'privacy-ja.html';
}
