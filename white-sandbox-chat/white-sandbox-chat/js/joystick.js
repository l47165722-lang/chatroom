// 모바일 이동 조이스틱: x(오른쪽 +) · y(위 +) 를 -1 ~ 1 로 알려 줘요. 살짝 밀면 천천히, 끝까지 밀면 최고 속도예요
const DEAD = 0.16; // 이만큼은 손떨림으로 보고 무시

export class Joystick {
  constructor(root, { signal, onStart } = {}) {
    this.root = root;
    this.knob = root.querySelector('.stick-knob');
    this.x = 0; this.y = 0;
    this.pid = null;
    const sig = { signal };
    root.addEventListener('pointerdown', (e) => {
      if (this.pid !== null) return; // 두 번째 손가락은 무시해요
      e.preventDefault();
      this.pid = e.pointerId;
      root.setPointerCapture?.(e.pointerId); // 원 밖으로 나가도 계속 따라가요
      const r = root.getBoundingClientRect();
      this.cx = r.left + r.width / 2; this.cy = r.top + r.height / 2;
      this.radius = (r.width - this.knob.offsetWidth) / 2;
      root.classList.add('on');
      onStart?.();
      this.move(e);
    }, sig);
    root.addEventListener('pointermove', (e) => { if (e.pointerId === this.pid) this.move(e); }, sig);
    const end = (e) => { if (e.pointerId === this.pid) this.reset(); };
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(n, end, sig);
    root.addEventListener('contextmenu', (e) => e.preventDefault(), sig); // 길게 눌러도 메뉴가 뜨지 않게
    this.reset();
  }

  move(e) {
    const dx = (e.clientX - this.cx) / this.radius, dy = (e.clientY - this.cy) / this.radius;
    const len = Math.hypot(dx, dy);
    const k = len > 1 ? 1 / len : 1;
    this.knob.style.transform = `translate(${(dx * k * this.radius).toFixed(1)}px, ${(dy * k * this.radius).toFixed(1)}px)`;
    const mag = Math.max(0, (Math.min(1, len) - DEAD) / (1 - DEAD));
    this.x = len ? (dx / len) * mag : 0;
    this.y = len ? (-dy / len) * mag : 0;
  }

  reset() {
    this.pid = null;
    this.x = 0; this.y = 0;
    this.knob.style.transform = '';
    this.root.classList.remove('on');
  }
}
