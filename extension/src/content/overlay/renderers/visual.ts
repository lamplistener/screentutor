// The array teaching card (prompt v2): renders ArrayVisual data — value
// boxes with pointer labels, focus/dim/found states and a note — as a DOM
// card placed like the diagram card (corner placement, avoiding the live
// target). The client animates the DIFF between consecutive visuals by
// re-rendering the card in place; indices are clamped to values.length-1.
import { placeDiagramCard, type Rect } from '../../layout';
import { REDUCED_MOTION, type RenderCtx } from './common';

// note: RenderCtx is {svg, ui, viewport} — the card lands in ctx.ui

export interface VisualResult {
  card: HTMLElement;
  rect: Rect;
}

const clampIdx = (i: number, len: number) => Math.max(0, Math.min(len - 1, i));

export function drawArrayVisual(
  ctx: RenderCtx,
  data: {
    values: Array<number | string>;
    pointers?: Record<string, number>;
    target?: number | string;
    focus?: number[];
    dim?: number[];
    found?: number | null;
    note?: string;
  },
  avoid: Rect | null,
  previous?: HTMLElement | null
): VisualResult | null {
  const values = data.values;
  const n = values.length;
  if (!n) return null;

  const CARD_W = Math.min(360, ctx.viewport.w - 40);
  const CARD_H = 190;
  const rect = placeDiagramCard({ w: CARD_W, h: CARD_H }, ctx.viewport, avoid);

  const card = document.createElement('div');
  card.className = 'st-visual-card';
  card.style.cssText = [
    'position:fixed', 'left:' + Math.round(rect.x) + 'px', 'top:' + Math.round(rect.y) + 'px',
    'width:' + CARD_W + 'px', 'min-height:' + CARD_H + 'px',
    'padding:14px', 'border-radius:14px',
    'background:rgba(16,22,46,0.72)', 'color:#e8ecff',
    'backdrop-filter:blur(3px)', '-webkit-backdrop-filter:blur(3px)',
    'font:600 15px/1.4 -apple-system, Segoe UI, Roboto, sans-serif',
    'box-shadow:0 6px 24px rgba(0,0,0,0.45)', 'backdrop-filter:blur(6px)'
  ].join(';');

  if (data.target !== undefined && data.target !== null) {
    const chip = document.createElement('div');
    chip.textContent = 'target: ' + data.target;
    chip.style.cssText = 'font-size:12px;color:#8ea6ff;margin-bottom:8px;letter-spacing:0.4px;';
    card.appendChild(chip);
  }

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
  const focusSet = new Set((data.focus || []).map((i) => clampIdx(i, n)));
  const dimSet = new Set((data.dim || []).map((i) => clampIdx(i, n)));
  values.forEach((v, i) => {
    const box = document.createElement('div');
    const isFocus = focusSet.has(i);
    const isDim = dimSet.has(i);
    const isFound = data.found !== undefined && data.found !== null && clampIdx(data.found, n) === i;
    box.textContent = String(v);
    const bg = isFound ? 'rgba(60,200,120,0.25)' : isFocus ? 'rgba(120,90,255,0.30)' : isDim ? 'rgba(90,100,130,0.12)' : 'rgba(120,90,255,0.10)';
    const border = isFound ? '#3cc878' : isFocus ? '#8ea6ff' : isDim ? '#4a5578' : '#5b3fd1';
    box.style.cssText = [
      'min-width:34px', 'padding:8px 10px', 'border-radius:8px', 'text-align:center',
      'background:' + bg, 'border:1.5px solid ' + border,
      'color:' + (isDim ? '#6b7aa8' : '#e8ecff'),
      'transition:background 300ms ease, border-color 300ms ease, opacity 300ms ease',
      'opacity:' + (isDim ? '0.55' : '1'),
      'position:relative'
    ].join(';');
    // index label
    const idx = document.createElement('div');
    idx.textContent = String(i);
    idx.style.cssText = 'font-size:9px;color:#6b7aa8;text-align:center;margin-top:3px;';
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
    wrap.appendChild(box);
    // pointer labels under their boxes
    const ptrs = Object.entries(data.pointers || {})
      .filter(([, idx2]) => clampIdx(idx2, n) === i)
      .map(([name]) => name);
    if (ptrs.length) {
      const pl = document.createElement('div');
      pl.textContent = ptrs.join(' · ');
      pl.style.cssText = 'font-size:10px;color:#8ea6ff;margin-top:2px;';
      wrap.appendChild(pl);
    } else {
      const spacer = document.createElement('div');
      spacer.style.height = '14px';
      wrap.appendChild(spacer);
    }
    wrap.appendChild(idx);
    row.appendChild(wrap);
  });
  card.appendChild(row);

  if (data.note) {
    const note = document.createElement('div');
    note.textContent = data.note;
    note.style.cssText = 'font-size:12px;color:#9fb0d8;margin-top:10px;font-weight:500;';
    card.appendChild(note);
  }

  // diff animation: when replacing a previous card, a quick crossfade+shift
  if (previous && !REDUCED_MOTION) {
    card.style.opacity = '0';
    card.style.transform = 'translateY(6px)';
    card.style.transition = 'opacity 260ms ease, transform 260ms ease';
  }

  ctx.ui.appendChild(card);
  if (previous && !REDUCED_MOTION) {
    requestAnimationFrame(() => {
      card.style.opacity = '1';
      card.style.transform = 'translateY(0)';
    });
  }

  return { card, rect };
}
