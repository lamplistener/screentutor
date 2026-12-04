// Region snip (ChalkOverlay-style drag-to-scope): a full-screen crosshair
// overlay; the user drags a box; mouseup fires the region-scoped ask. Esc or
// a click without a drag cancels. The rect goes to the SW as focusRect —
// the capture crops to it and the PageMap remaps inside.
import { devLog } from './devlog';

export interface SnipResult {
  rect: [number, number, number, number]; // viewport CSS px
}

export function startSnip(
  uiRoot: HTMLElement,
  onDone: (result: SnipResult | null) => void
): void {
  devLog('snip mode: drag a box around what to ask about (Esc cancels)');
  const veil = document.createElement('div');
  veil.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:2147483646',
    'background:rgba(5,8,20,0.35)', 'cursor:crosshair',
    // the overlay UI layer is pointer-events:none (page stays clickable) —
    // the veil MUST re-enable events or drags never reach it
    'pointer-events:auto'
  ].join(';');
  const hint = document.createElement('div');
  hint.textContent = 'Drag a box around what you want to ask about — Esc cancels';
  hint.style.cssText = [
    'position:fixed', 'top:14px', 'left:50%', 'transform:translateX(-50%)',
    'z-index:2147483647', 'padding:8px 14px', 'border-radius:10px',
    'background:rgba(13,18,38,0.94)', 'color:#e8ecff',
    'font:600 13px/1.3 -apple-system, Segoe UI, Roboto, sans-serif',
    'box-shadow:0 2px 10px rgba(0,0,0,0.4)', 'pointer-events:none'
  ].join(';');
  const box = document.createElement('div');
  box.style.cssText = [
    'position:fixed', 'display:none', 'z-index:2147483647',
    'border:2px solid #7c8cff', 'background:rgba(124,140,255,0.12)',
    'border-radius:4px', 'pointer-events:none'
  ].join(';');
  veil.appendChild(box);
  uiRoot.appendChild(veil);
  uiRoot.appendChild(hint);

  let start: { x: number; y: number } | null = null;
  let done = false;

  const finish = (result: SnipResult | null) => {
    if (done) return;
    done = true;
    document.removeEventListener('keydown', onKey, true);
    veil.remove();
    hint.remove();
    devLog('snip: ' + (result ? result.rect.join(',') : 'cancelled'));
    onDone(result);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(null);
    }
  };
  document.addEventListener('keydown', onKey, true);

  veil.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    start = { x: e.clientX, y: e.clientY };
    box.style.left = start.x + 'px';
    box.style.top = start.y + 'px';
    box.style.width = '0px';
    box.style.height = '0px';
    box.style.display = 'block';
  });
  veil.addEventListener('pointermove', (e) => {
    if (!start) return;
    const x = Math.min(start.x, e.clientX);
    const y = Math.min(start.y, e.clientY);
    const w = Math.abs(e.clientX - start.x);
    const h = Math.abs(e.clientY - start.y);
    box.style.left = x + 'px';
    box.style.top = y + 'px';
    box.style.width = w + 'px';
    box.style.height = h + 'px';
  });
  veil.addEventListener('pointerup', (e) => {
    if (!start) return;
    const x = Math.min(start.x, e.clientX);
    const y = Math.min(start.y, e.clientY);
    const w = Math.abs(e.clientX - start.x);
    const h = Math.abs(e.clientY - start.y);
    start = null;
    // too small = a stray click, not a selection: cancel
    if (w < 40 || h < 40) { finish(null); return; }
    finish({ rect: [Math.round(x), Math.round(y), Math.round(w), Math.round(h)] as [number, number, number, number] });
  });
}
