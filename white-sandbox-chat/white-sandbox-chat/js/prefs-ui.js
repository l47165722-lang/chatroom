// 설정 창 (오디오 · 비디오 / 모션 트래킹 / 그래픽 / 프리셋) — 값은 localStorage 에 저장되고 바로 적용돼요
import { $, $$, esc, toast, showModal, icon, paintRange } from './ui.js';
import { listDevices, MicPipeline, micErrorText } from './media.js';
import { saveAV, saveTracking, saveGfx, GFX_PRESETS } from './settings.js';
import { listPresets, savePreset, removePreset, MAX_PRESETS } from './presets.js';
import { tr, LOCALE } from './i18n.js';

export function initPrefs(room, signal) {
  const sig = { signal };
  let testMic = null, testT = null, meterRaf = 0, previewOn = false;

  const close = () => showModal('prefsModal', false);
  $$('#prefsModal [data-close]').forEach((b) => b.addEventListener('click', close, sig));
  $('#prefsModal').addEventListener('pointerdown', (e) => { if (e.target.id === 'prefsModal') close(); }, sig);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#prefsModal').hidden) close(); }, sig);

  const panes = $$('#prefsModal .pane');
  const showPane = (name) => {
    $$('#prefTabs button').forEach((x) => x.classList.toggle('on', x.dataset.pane === name));
    panes.forEach((p) => { p.hidden = p.dataset.pane !== name; });
  };
  $$('#prefTabs button').forEach((b) => b.addEventListener('click', () => showPane(b.dataset.pane), sig));

  // ---------------------------------------------------------------- 오디오 · 비디오
  const fillSelect = (sel, list, cur, fallback, noun) => {
    sel.innerHTML = `<option value="">${fallback}</option>` + list.map((d, i) => `<option value="${esc(d.id)}">${esc(d.label || `${noun} ${i + 1}`)}</option>`).join('');
    sel.value = list.some((d) => d.id === cur) ? cur : '';
  };
  async function renderDevices() {
    const d = await listDevices();
    const av = room.av;
    fillSelect($('#pMic'), d.mics.filter((x) => x.id !== 'default' && x.id !== 'communications'), av.micId, tr('기본 마이크'), tr('마이크'));
    fillSelect($('#pCam'), d.cams, av.camId, tr('기본 카메라 (전면)'), tr('카메라'));
    const canSpk = room.mixer.canPickSpeaker && d.spks.length > 0;
    $('#pSpkField').hidden = !canSpk;
    if (canSpk) fillSelect($('#pSpk'), d.spks.filter((x) => x.id !== 'default' && x.id !== 'communications'), av.spkId, tr('기본 스피커'), tr('스피커'));
  }
  const gateLabel = () => {
    const av = room.av;
    $('#pGate').value = av.gate;
    paintRange($('#pGate'));
    $('#pGateVal').textContent = av.gateOn ? `${Math.round(av.gate * 1000)}` : tr('끔');
    $('#pGateMark').style.left = `${Math.min(100, (av.gate / 0.15) * 100)}%`;
  };
  function renderAV() {
    const av = room.av;
    gateLabel();
    $('#pGateOn').checked = av.gateOn;
    $('#pSpatial').checked = av.spatial;
    $('#pMirror').checked = av.mirror;
    $('#pFaces').checked = av.showFaces;
    $('#pRelay').checked = av.relayOnly;
    $('#pRelay').disabled = !room.turnAvailable;
    $('#pMicTest').textContent = testMic ? tr('테스트 중지') : tr('마이크 테스트');
    $('#pCamTest').textContent = previewOn ? tr('미리보기 끄기') : tr('카메라 미리보기');
  }
  const setAV = (patch) => { room.applyAV(patch); saveAV(room.av); renderAV(); };

  $('#pMic').addEventListener('change', (e) => setAV({ micId: e.target.value }), sig);
  $('#pCam').addEventListener('change', (e) => setAV({ camId: e.target.value }), sig);
  $('#pSpk').addEventListener('change', (e) => setAV({ spkId: e.target.value }), sig);
  $('#pGate').addEventListener('input', (e) => { room.av.gate = Number(e.target.value); gateLabel(); testMic?.setGate(room.av.gate, room.av.gateOn); }, sig);
  $('#pGate').addEventListener('change', (e) => setAV({ gate: Number(e.target.value) }), sig);
  $('#pGateOn').addEventListener('change', (e) => setAV({ gateOn: e.target.checked }), sig);
  $('#pSpatial').addEventListener('change', (e) => setAV({ spatial: e.target.checked }), sig);
  $('#pMirror').addEventListener('change', (e) => setAV({ mirror: e.target.checked }), sig);
  $('#pFaces').addEventListener('change', (e) => setAV({ showFaces: e.target.checked }), sig);
  $('#pRelay').addEventListener('change', (e) => { setAV({ relayOnly: e.target.checked }); toast(tr('다음 입장부터 적용돼요')); }, sig);

  // 입력 레벨 미터 (마이크가 켜져 있으면 그 값, 아니면 테스트 마이크)
  const meter = () => {
    const lv = testMic ? testMic.level : room.voice?.level || 0;
    $('#pMeter').style.width = `${Math.min(100, (lv / 0.15) * 100)}%`;
    $('#pMeter').classList.toggle('loud', lv > room.av.gate);
    meterRaf = requestAnimationFrame(meter);
  };
  const stopTest = () => { clearTimeout(testT); testMic?.stop(); testMic = null; renderAV(); };
  $('#pMicTest').addEventListener('click', async () => {
    if (testMic) { stopTest(); return; }
    if (room.voice?.micOn) { toast(tr('마이크가 켜져 있어요 · 말하면 막대가 움직여요')); return; }
    const m = new MicPipeline({ deviceId: room.av.micId, gate: room.av.gate, gateOn: room.av.gateOn });
    try {
      await m.start();
      if ($('#prefsModal').hidden || testMic) { m.stop(); return; } // 권한을 묻는 동안 창을 닫았으면 바로 꺼요
      testMic = m;
      testT = setTimeout(stopTest, 15000);
      renderAV();
      renderDevices(); // 권한을 받은 뒤에는 장치 이름이 보여요
    } catch (e) { m.stop(); toast(tr('마이크 테스트 실패: ') + micErrorText(e), 'err'); }
  }, sig);

  const stopPreview = () => {
    if (!previewOn) return;
    previewOn = false;
    $('#pCamPreview').srcObject = null;
    $('#pCamPreview').classList.remove('on');
    room.camera.release('preview');
    $('#pCamState').hidden = false;
    $('#pCamState').textContent = tr('미리보기 꺼짐');
    renderAV();
  };
  $('#pCamTest').addEventListener('click', async () => {
    if (previewOn) { stopPreview(); return; }
    $('#pCamState').textContent = tr('카메라 켜는 중…');
    try {
      const s = await room.camera.acquire('preview', room.av.camId);
      // 권한을 묻는 동안 창을 닫았으면 카메라를 켜 두지 않아요
      if (!s || $('#prefsModal').hidden || room.destroyed) { room.camera.release('preview'); $('#pCamState').textContent = tr('미리보기 꺼짐'); return; }
      previewOn = true;
      const v = $('#pCamPreview');
      v.srcObject = s;
      v.classList.add('on');
      v.classList.toggle('mirror', room.av.mirror);
      v.play().catch(() => {});
      $('#pCamState').hidden = true;
      renderAV();
      renderDevices();
    } catch (e) { $('#pCamState').textContent = tr('카메라를 켤 수 없어요: ') + micErrorText(e); }
  }, sig);

  // ---------------------------------------------------------------- 모션 트래킹
  function renderTrack() {
    const t = room.trackOpts;
    $('#tOn').checked = room.trackingOn;
    $('#tFace').checked = t.face;
    $('#tBody').checked = t.body;
    $('#tHands').checked = t.hands;
    $$('#tFps button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === t.fps));
  }
  const setTrack = (patch) => { room.applyTrackOpts(patch); saveTracking(room.trackOpts); renderTrack(); };
  $('#tOn').addEventListener('change', (e) => room.setTracking(e.target.checked).finally(renderTrack), sig);
  $('#tFace').addEventListener('change', (e) => setTrack({ face: e.target.checked }), sig);
  $('#tBody').addEventListener('change', (e) => setTrack({ body: e.target.checked }), sig);
  $('#tHands').addEventListener('change', (e) => setTrack({ hands: e.target.checked }), sig);
  $$('#tFps button').forEach((b) => b.addEventListener('click', () => setTrack({ fps: Number(b.dataset.v) }), sig));

  // ---------------------------------------------------------------- 그래픽
  function renderGfx() {
    const g = room.gfx;
    $$('#gPreset button').forEach((b) => b.classList.toggle('on', b.dataset.v === g.preset));
    $('#gShadows').checked = g.shadows;
    $$('#gDpr button').forEach((b) => b.classList.toggle('on', b.dataset.v === g.dpr));
    $('#gAA').checked = g.aa;
    $('#gFx').checked = g.effects;
  }
  const setGfx = (patch, custom = true) => {
    const g = { ...room.gfx, ...patch };
    if (custom) g.preset = 'custom';
    room.applyGfx(g);
    saveGfx(room.gfx);
    renderGfx();
  };
  $$('#gPreset button').forEach((b) => b.addEventListener('click', () => setGfx({ preset: b.dataset.v, ...GFX_PRESETS[b.dataset.v] }, false), sig));
  $('#gShadows').addEventListener('change', (e) => setGfx({ shadows: e.target.checked }), sig);
  $$('#gDpr button').forEach((b) => b.addEventListener('click', () => setGfx({ dpr: b.dataset.v }), sig));
  $('#gAA').addEventListener('change', (e) => { setGfx({ aa: e.target.checked }); toast(tr('안티앨리어싱은 다음 입장부터 적용돼요')); }, sig);
  $('#gFx').addEventListener('change', (e) => setGfx({ effects: e.target.checked }), sig);

  // ---------------------------------------------------------------- 프리셋
  function renderPresets() {
    const ul = $('#presetList');
    const list = listPresets();
    ul.innerHTML = list.length ? '' : `<li class="muted empty-li">${tr`저장한 프리셋이 없어요 (최대 ${MAX_PRESETS}개)`}</li>`;
    for (const p of list) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="nm">${esc(p.name)} <span class="muted tiny">${new Date(p.at).toLocaleDateString(LOCALE)}</span></span>
        <span class="acts"><button type="button" class="btn small primary" data-a="apply">${tr('적용')}</button><button type="button" class="ibtn flat" data-a="del" title="${tr('삭제')}">${icon('trash', 'sm')}</button></span>`;
      li.querySelector('.acts').addEventListener('click', async (e) => {
        const a = e.target.closest('button')?.dataset.a;
        if (a === 'apply') { await room.applyPreset(p); renderAll(); toast(tr`프리셋 '${p.name}' 적용`); }
        if (a === 'del' && confirm(tr`프리셋 '${p.name}' 을(를) 지울까요?`)) { removePreset(p.name); renderPresets(); }
      });
      ul.append(li);
    }
  }
  $('#presetForm').addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      const p = savePreset({ name: $('#presetName').value, ...room.presetSnapshot() });
      $('#presetName').value = '';
      toast(tr`프리셋 '${p.name}' 저장`);
      renderPresets();
    } catch (err) { toast(err.message, 'err'); }
  }, sig);

  function renderAll() { renderAV(); renderTrack(); renderGfx(); renderPresets(); }

  return {
    open(pane = 'av') {
      showPane(pane);
      renderAll();
      renderDevices();
      showModal('prefsModal');
      cancelAnimationFrame(meterRaf);
      meterRaf = requestAnimationFrame(meter);
      const stopOnClose = new MutationObserver(() => {
        if (!$('#prefsModal').hidden) return;
        stopOnClose.disconnect();
        cancelAnimationFrame(meterRaf);
        stopTest();
        stopPreview();
      });
      stopOnClose.observe($('#prefsModal'), { attributes: true, attributeFilter: ['hidden'] });
    },
    renderTrack,
    dispose() { cancelAnimationFrame(meterRaf); stopTest(); stopPreview(); close(); },
  };
}
