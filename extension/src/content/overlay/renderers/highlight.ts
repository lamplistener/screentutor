// highlight renderer: marker-style translucent filled rects, ONE PER LINE
// (section 8.3 — per-line rects make highlights exact across wraps).
import type { Rect } from '../../layout';
import { fadeGroup, renderSettings, svgEl, type RenderCtx } from './common';

export function drawHighlight(ctx: RenderCtx, rects: Rect[] | null): SVGGElement | null {
  if (!rects || rects.length === 0) return null;
  return fadeGroup(ctx, (g) => {
    rects.forEach((r, i) => {
      const el = svgEl('rect', {
        x: r.x - 2,
        y: r.y - 1,
        width: r.w + 4,
        height: r.h + 2,
        rx: 4,
        fill: renderSettings.highlight,
        stroke: 'none'
      });
      // stagger each line a touch — reads like a marker sweeping down
      el.style.transitionDelay = `${i * 60}ms`;
      g.appendChild(el);
    });
  }, 300);
}
