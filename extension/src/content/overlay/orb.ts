// The orb: 48px dark-navy circle with a soft glow, draggable when idle,
// animated states (idle / thinking / speaking). Clamped to the viewport.
export class Orb {
  el: HTMLDivElement;
  onAsk: (q: string, focusRect?: [number, number, number, number]) => void = () => {};
  /** Double-click: enter region-snip mode instead of an instant ask. */
  onSnipRequest: () => void = () => {};
  private ui: HTMLElement;
  static readonly reducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(uiLayer: HTMLElement) {
    this.ui = uiLayer;
    this.el = document.createElement('div');
    this.el.className = 'st-orb';
    this.el.style.cssText = [
      'position:fixed', 'left:32px', 'top:32px', 'width:48px', 'height:48px',
      'border-radius:50%', 'background:radial-gradient(circle at 35% 30%, #2a3560, #10162e 70%)',
      'box-shadow:0 0 18px 4px rgba(90,120,255,0.45), 0 2px 10px rgba(0,0,0,0.4)',
      'display:flex', 'align-items:center', 'justify-content:center',
      'transition:' + (Orb.reducedMotion
        ? 'none'
        : 'left 600ms cubic-bezier(.3,.9,.3,1), top 600ms cubic-bezier(.3,.9,.3,1)')
    ].join(';');
    this.el.innerHTML = `<div class="st-orb-face" style="display:flex;gap:4px">
      <span style="width:5px;height:5px;border-radius:50%;background:#8ea6ff"></span>
      <span style="width:5px;height:5px;border-radius:50%;background:#8ea6ff"></span>
    </div>`;
    uiLayer.appendChild(this.el);
    this.bindDrag();
  }

  private bindDrag() {
    let drag: { dx: number; dy: number } | null = null;
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const r = this.el.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      try { this.el.setPointerCapture(e.pointerId); } catch { /* noop */ }
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const x = Math.max(4, Math.min(window.innerWidth - 52, e.clientX - drag.dx));
      const y = Math.max(4, Math.min(window.innerHeight - 52, e.clientY - drag.dy));
      this.el.style.left = Math.round(x) + 'px';
      this.el.style.top = Math.round(y) + 'px';
    });
    const end = () => { drag = null; };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    // double-click: region-snip mode (drag a box around what to ask about)
    this.el.addEventListener('dblclick', () => this.onSnipRequest());
  }

  glideTo(x: number, y: number) {
    const from = this.el.getBoundingClientRect();
    const cx = Math.max(4, Math.min(window.innerWidth - 52, x - 24));
    const cy = Math.max(4, Math.min(window.innerHeight - 52, y - 24));
    // faint fading trail behind the glide (section 11), skipped for
    // prefers-reduced-motion users (section 13)
    if (!Orb.reducedMotion) this.trail(from.left + 24, from.top + 24, cx + 24, cy + 24);
    this.el.style.left = Math.round(cx) + 'px';
    this.el.style.top = Math.round(cy) + 'px';
  }

  /** The resting corner the orb mounted at — glide back here when the
   * lesson ends (user: it should go home and clear everything). */
  goHome() {
    this.el.style.left = Math.round(Orb.HOME_X) + 'px';
    this.el.style.top = Math.round(Orb.HOME_Y) + 'px';
  }
  static readonly HOME_X = 32;
  static readonly HOME_Y = 32;

  private trail(x1: number, y1: number, x2: number, y2: number): void {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const dots = Math.min(8, Math.max(2, Math.round(dist / 90)));
    for (let i = 1; i <= dots; i++) {
      const t = i / (dots + 1);
      const dot = document.createElement('div');
      dot.style.cssText = [
        'position:fixed', 'width:7px', 'height:7px', 'border-radius:50%',
        `left:${Math.round(x1 + (x2 - x1) * t - 3.5)}px`,
        `top:${Math.round(y1 + (y2 - y1) * t - 3.5)}px`,
        'background:rgba(120,140,255,0.5)', 'pointer-events:none',
        'transition:opacity 700ms ease, transform 700ms ease'
      ].join(';');
      this.ui.appendChild(dot);
      requestAnimationFrame(() => {
        dot.style.opacity = '0';
        dot.style.transform = 'scale(0.4)';
      });
      window.setTimeout(() => dot.remove(), 800);
    }
  }

  setState(state: 'idle' | 'thinking' | 'speaking') {
    this.el.dataset.state = state;
    const dots = this.el.querySelectorAll('.st-orb-face > span');
    dots.forEach((d, i) => {
      (d as HTMLElement).style.animation =
        state === 'speaking' ? `st-bounce 0.6s ${i * 0.12}s ease-in-out infinite alternate`
        : state === 'thinking' ? `st-bounce 1.4s ${i * 0.3}s ease-in-out infinite alternate`
        : 'none';
    });
  }

  destroy() { this.el.remove(); }
}

// keyframes injected once per document
const kf = document.createElement('style');
kf.textContent = '@keyframes st-bounce { from { transform: translateY(0); } to { transform: translateY(-6px); } }';
document.documentElement.appendChild(kf);
