// circle renderer: a slightly irregular roughjs ellipse padded ~8px around the
// target (section 11).
import { padRect, rectCenter, type Rect } from '../../layout';
import { oneRect, renderSettings, svgEl, strokeGroup, type RenderCtx } from './common';

export function drawCircle(ctx: RenderCtx, rects: Rect[] | null): SVGGElement | null {
  const rect = oneRect(rects);
  if (!rect || rect.w < 4 || rect.h < 4) return null;
  const padded = padRect(rect, 8);
  const c = rectCenter(padded);
  return strokeGroup(ctx, (rc, g) => {
    const node = rc.ellipse(c.x, c.y, Math.max(24, padded.w), Math.max(20, padded.h), {
      stroke: renderSettings.ink,
      strokeWidth: 3,
      roughness: 1.6,
      bowing: 1.2,
      fill: undefined
    });
    g.appendChild(node);
  }, { duration: 560 });
}
