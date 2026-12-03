// label renderer: handwritten Caveat text with a white halo, placed by
// layout.placeLabel (collision-aware) and connected to its anchor with a short
// curved ink stroke (section 8.6).
import { clampRect, placeLabel, rectCenter, type Rect, type Viewport } from '../../layout';
import { fadeGroup, oneRect, renderSettings, svgEl, type RenderCtx } from './common';

export function measureLabel(text: string, fontSize = 20): { w: number; h: number } {
  // Caveat is compact; ~0.52em average glyph width for latin text
  return { w: Math.ceil(text.length * fontSize * 0.52) + 12, h: fontSize + 10 };
}

export function drawLabel(
  ctx: RenderCtx,
  rects: Rect[] | null,
  text: string,
  occupied: Rect[] = []
): SVGGElement | null {
  const anchor = oneRect(rects);
  if (!anchor || !text) return null;
  const fontSize = 20;
  const size = measureLabel(text, fontSize);
  // collision-aware placement (section 8.6); when NOTHING fits, fall back to a
  // clamped position right above the anchor rather than dropping the label
  const placed = placeLabel(anchor, size, ctx.viewport, occupied);
  const pos = placed ? placed.rect : clampRect({ x: anchor.x, y: anchor.y - size.h, w: size.w, h: size.h }, ctx.viewport, 6);
  const group = fadeGroup(ctx, (g) => {
    const t = svgEl('text', {
      x: pos.x + 4,
      y: pos.y + fontSize + 2,
      'font-family': 'Caveat, "Comic Sans MS", cursive',
      'font-size': fontSize,
      fill: renderSettings.ink,
      stroke: '#ffffff',
      'stroke-width': 3,
      'paint-order': 'stroke',
      'stroke-linejoin': 'round'
    });
    t.textContent = text.slice(0, 40);
    g.appendChild(t);
  }, 260);
  // short curved connector from the label to the anchor center
  const c = rectCenter(anchor);
  const from = { x: pos.x + size.w / 2, y: pos.y + size.h };
  const to = { x: c.x, y: Math.max(pos.y + size.h + 6, c.y) };
  if (Math.hypot(to.x - from.x, to.y - from.y) > 14) {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + (to.y > from.y ? 8 : -8) };
    const conn = svgEl('path', {
      d: `M ${from.x} ${from.y} Q ${mid.x} ${mid.y} ${to.x} ${to.y}`,
      stroke: renderSettings.ink,
      strokeWidth: 2,
      fill: 'none',
      'stroke-dasharray': 'none',
      opacity: '0.8'
    });
    conn.style.transitionDelay = '200ms';
    conn.style.opacity = '0';
    group.appendChild(conn);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        conn.style.opacity = '0.8';
      });
    });
  }
  return group;
}
