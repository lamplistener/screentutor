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
  private current = '';
  show(words: string) { this.current = words; this.el.textContent = words; this.el.style.display = 'block'; this.place(); }
  /** Highlight the word containing charIndex (REAL boundary events only —
   * engines without boundaries never call this, the caption stays plain). */
  highlight(charIndex: number) {
    const text = this.current;
    if (!text) return;
    let s = Math.min(charIndex, text.length - 1);
    let e = s;
    while (s > 0 && !/\s/.test(text[s - 1])) s--;
    while (e < text.length && !/\s/.test(text[e])) e++;
    if (s >= e) return;
    this.el.textContent = '';
    this.el.appendChild(document.createTextNode(text.slice(0, s)));
    const mark = document.createElement('span');
    mark.style.background = 'rgba(96,120,255,0.55)';
    mark.style.borderRadius = '3px';
    mark.textContent = text.slice(s, e);
    this.el.appendChild(mark);
    this.el.appendChild(document.createTextNode(text.slice(e)));
    this.place();
  }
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
