// path renderer: trace a curve over a chart/image — region fractions (0-1 of
// the owner element's box) mapped to px, Catmull-Rom smoothed, roughjs curve,
// drawn on slowly so it reads as tracing (sections 8.4 / 11).
import { catmullRom, type Rect } from '../../layout';
import { oneRect, renderSettings, strokeGroup, type RenderCtx } from './common';

export function drawPath(
  ctx: RenderCtx,
  ownerRects: Rect[] | null,
  points: Array<[number, number]>
): SVGGElement | null {
  const owner = oneRect(ownerRects);
  if (!owner || owner.w < 8 || owner.h < 8 || points.length < 2) return null;
  // region fractions (0-1) of the owner box -> px
  const px: Array<[number, number]> = points.map(
    ([fx, fy]) => [owner.x + fx * owner.w, owner.y + fy * owner.h] as [number, number]
  );
  const smooth = catmullRom(px, 14);
  return strokeGroup(ctx, (rc, g) => {
    g.appendChild(rc.curve(smooth, {
      stroke: renderSettings.ink,
      strokeWidth: 3.5,
      roughness: 1.1,
      bowing: 0.8
    }));
  }, { duration: 700 });
}
