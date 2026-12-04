// Flow renderer: a glowing yellow dot that TRAVELS — either straight from
// cell A to cell B, or ALONG A VECTOR PATH (element-relative points) so it
// FOLLOWS THE ACTUAL SHAPE of the wire/pipe on the diagram. The dot loops
// until the node is removed: the "current flows" made literal.
import { rectCenter, type Rect } from '../../layout';
import { oneRect, svgEl, strokeGroup, type RenderCtx } from './common';

const PERIOD_MS = 2200; // one traversal (a bit slower along shape paths)
const DOT_R = 7;
const GLOW_R = 13;

interface Pt {
  x: number;
  y: number;
}

/** Position along a polyline at fraction t (0..1) — walks the cumulative
 * segment lengths so the dot keeps an even speed through corners. */
function alongPolyline(pts: Pt[], t: number): Pt {
  let total = 0;
  const lens: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    lens.push(l);
    total += l;
  }
  if (total <= 0) return pts[0];
  let dist = t * total;
  for (let i = 0; i < lens.length; i++) {
    if (dist <= lens[i] || i === lens.length - 1) {
      const local = lens[i] > 0 ? Math.min(1, dist / lens[i]) : 1;
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * local,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * local
      };
    }
    dist -= lens[i];
  }
  return pts[pts.length - 1];
}

export function drawFlow(
  ctx: RenderCtx,
  fromRects: Rect[] | null,
  toRects: Rect[] | null,
  /** element-relative polyline (0..1 fractions) — the vector-traced shape */
  points?: Array<[number, number]>,
  /** the host element rect the fractions are relative to */
  hostRect?: Rect | null
): SVGGElement | null {
  let pts: Pt[];
  if (points && points.length >= 2 && hostRect) {
    // VECTOR MODE: the fractions map onto the element rect — the dot follows
    // the actual shape the vision model traced
    pts = points.map(([fx, fy]) => ({ x: hostRect.x + fx * hostRect.w, y: hostRect.y + fy * hostRect.h }));
  } else {
    const from = oneRect(fromRects);
    const to = oneRect(toRects);
    if (!from || !to || from.w < 4 || to.w < 4) return null;
    pts = [rectCenter(from), rectCenter(to)];
  }

  const g = strokeGroup(ctx, (_rc, group) => {
    // the travel guide: the full shape as a faint dashed polyline so the
    // path is readable before/while the dot runs it
    const guide = svgEl('polyline');
    guide.setAttribute('points', pts.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '));
    guide.setAttribute('fill', 'none');
    guide.setAttribute('stroke', '#ffd54a');
    guide.setAttribute('stroke-width', '2');
    guide.setAttribute('stroke-dasharray', '6 7');
    guide.setAttribute('opacity', '0.5');
    group.appendChild(guide);

    const glow = svgEl('circle');
    glow.setAttribute('r', String(GLOW_R));
    glow.setAttribute('fill', 'rgba(255,213,74,0.30)');
    const dot = svgEl('circle');
    dot.setAttribute('r', String(DOT_R));
    dot.setAttribute('fill', '#ffd54a');
    dot.setAttribute('stroke', '#8a6a00');
    dot.setAttribute('stroke-width', '1.5');
    dot.classList.add('st-flow-dot');
    glow.classList.add('st-flow-glow');
    group.appendChild(glow);
    group.appendChild(dot);

    // the travel loop: the dot shuttles along the path while the group is
    // attached (cleanup removes the node -> isConnected false -> stop)
    const start = performance.now();
    const tick = (now: number) => {
      if (!group.isConnected) return;
      const t = ((now - start) % PERIOD_MS) / PERIOD_MS;
      const p = alongPolyline(pts, t);
      dot.setAttribute('cx', String(p.x));
      dot.setAttribute('cy', String(p.y));
      glow.setAttribute('cx', String(p.x));
      glow.setAttribute('cy', String(p.y));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return g;
}
