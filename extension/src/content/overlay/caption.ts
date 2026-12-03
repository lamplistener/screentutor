// Caption pill: shows the current few words being spoken, follows the orb,
// flips sides near viewport edges.
export class Caption {
  el: HTMLDivElement;
  constructor(ui: HTMLElement, private orb: { el: HTMLElement }) {
    this.el = document.createElement('div');
    this.el.className = 'st-caption';
    this.el.style.cssText = [
      'position:fixed', 'left:88px', 'top:36px', 'max-width:300px',
      'padding:6px 12px', 'border-radius:10px',
      'background:rgba(13,18,38,0.92)', 'color:#e8ecff',
      'font:600 14px/1.3 -apple-system, Segoe UI, Roboto, sans-serif',
      'box-shadow:0 2px 10px rgba(0,0,0,0.35)', 'display:none'
    ].join(';');
    ui.appendChild(this.el);
  }
  show(words: string) { this.el.textContent = words; this.el.style.display = 'block'; this.place(); }
  hide() { this.el.style.display = 'none'; }
  place() {
    const r = this.orb.el.getBoundingClientRect();
    const cr = this.el.getBoundingClientRect();
    let x = r.right + 12, y = r.top + 4;
    if (x + cr.width > window.innerWidth - 8) x = Math.max(8, r.left - cr.width - 12);
    // vertical flip too (section 8.6): if the pill would leave the viewport,
    // sit it above the orb instead of below
    if (y + cr.height > window.innerHeight - 8) y = Math.max(8, r.top - cr.height - 8);
    this.el.style.left = Math.round(Math.max(8, x)) + 'px';
    this.el.style.top = Math.round(Math.max(8, y)) + 'px';
  }
  destroy() { this.el.remove(); }
}
