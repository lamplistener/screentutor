// arrow renderer: a gently bowed roughjs curve from the source anchor's edge
// to the target anchor's edge, with a hand-drawn two-stroke head.
import { edgePointToward, type Rect } from '../../layout';
import { fadeGroup, oneRect, renderSettings, svgEl, strokeGroup, type RenderCtx } from './common';

export function drawArrow(
  ctx: RenderCtx,
  fromRects: Rect[] | null,
  toRects: Rect[] | null,
  flip = false
): SVGGElement | null {
  const from = oneRect(fromRects);
  const to = oneRect(toRects);
  if (!from || !to) return null;
  const start = edgePointToward(from, to);
  const endRaw = edgePointToward(to, from);
  const dx = endRaw.x - start.x;
  const dy = endRaw.y - start.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 12) return null;
  // stop the head a little before the target edge
  const end = { x: endRaw.x - (dx / dist) * 6, y: endRaw.y - (dy / dist) * 6 };
  // perpendicular bow (~12% of the distance), sign alternates for variety
  const sign = flip ? -1 : 1;
  const bow = Math.min(40, Math.max(6, dist * 0.12)) * sign;
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const nx = -dy / dist;
  const ny = dx / dist;
  const ctrl = { x: mid.x + nx * bow, y: mid.y + ny * bow };
  const body = strokeGroup(ctx, (rc, g) => {
    g.appendChild(rc.curve([[start.x, start.y], [ctrl.x, ctrl.y], [end.x, end.y]], {
      stroke: renderSettings.ink,
      strokeWidth: 3,
      roughness: 1.4
    }));
  }, { duration: 480 });
  // head: two short strokes at the end tangent, faded in after the body lands
  const headAngle = Math.atan2(end.y - ctrl.y, end.x - ctrl.x);
  const headLen = 13;
  const spread = Math.PI / 7;
  const head = fadeGroup(ctx, (g) => {
    for (const off of [spread, -spread]) {
      const a = headAngle + Math.PI + off;
      g.appendChild(svgEl('path', {
        d: `M ${end.x} ${end.y} L ${end.x + Math.cos(a) * headLen} ${end.y + Math.sin(a) * headLen}`,
        stroke: renderSettings.ink,
        strokeWidth: 3,
        fill: 'none',
        strokeLinecap: 'round'
      }));
    }
  }, 200);
  head.style.transitionDelay = '380ms';
  const wrap = svgEl('g');
  wrap.append(body, head);
  return wrap;
}
