// badge renderer: a filled rounded blue square with a number, at the left edge
// of the target, clamped inside the viewport (section 11).
import { clampRect, type Rect, type Viewport } from '../../layout';
import { BADGE_FILL, BADGE_STROKE, fadeGroup, oneRect, svgEl, type RenderCtx } from './common';

export function drawBadge(
  ctx: RenderCtx,
  rects: Rect[] | null,
  n: number
): SVGGElement | null {
  const rect = oneRect(rects);
  if (!rect) return null;
  const size = 24;
  const pos = clampRect(
    { x: rect.x - size - 8, y: rect.y - 2, w: size, h: size },
    ctx.viewport,
    6
  );
  const group = fadeGroup(ctx, (g) => {
    const box = svgEl('rect', {
      x: pos.x,
      y: pos.y,
      width: size,
      height: size,
      rx: 6,
      fill: BADGE_FILL,
      stroke: BADGE_STROKE,
      'stroke-width': 1.5
    });
    g.appendChild(box);
    const num = svgEl('text', {
      x: pos.x + size / 2,
      y: pos.y + size / 2 + 5,
      'text-anchor': 'middle',
      'font-family': 'Segoe UI, Roboto, sans-serif',
      'font-size': 14,
      'font-weight': 700,
      fill: '#ffffff'
    });
    num.textContent = String(Math.max(1, Math.min(9, Math.round(n))));
    g.appendChild(num);
  }, 240);
  return group;
}
