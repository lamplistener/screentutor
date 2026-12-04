// Flow renderer: a glowing yellow dot that TRAVELS from cell A to cell B,
// looping until the node is removed — the "current flows" made literal.
// The dot is the visualization the user asked for: when the voice says the
// current flows to the junction, the dot flows to the junction.
import { rectCenter, type Rect } from '../../layout';
import { oneRect, svgEl, strokeGroup, type RenderCtx } from './common';

const PERIOD_MS = 1400; // one traversal
const DOT_R = 7;
const GLOW_R = 13;

export function drawFlow(
  ctx: RenderCtx,
  fromRects: Rect[] | null,
  toRects: Rect[] | null
): SVGGElement | null {
  const from = oneRect(fromRects);
  const to = oneRect(toRects);
  if (!from || !to || from.w < 4 || to.w < 4) return null;
  const a = rectCenter(from);
  const b = rectCenter(to);
  const g = strokeGroup(ctx, (_rc, group) => {
    // the travel guide (faint dashed line so the path is readable)
    const guide = svgEl('line');
    guide.setAttribute('x1', String(a.x));
    guide.setAttribute('y1', String(a.y));
    guide.setAttribute('x2', String(b.x));
    guide.setAttribute('y2', String(b.y));
    guide.setAttribute('stroke', '#ffd54a');
    guide.setAttribute('stroke-width', '2');
    guide.setAttribute('stroke-dasharray', '6 7');
    guide.setAttribute('opacity', '0.55');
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
    // the travel loop: the dot shuttles a -> b while the group is attached
    const start = performance.now();
    const tick = (now: number) => {
      if (!group.isConnected) return; // cleanup removed it: stop
      const t = ((now - start) % PERIOD_MS) / PERIOD_MS;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      dot.setAttribute('cx', String(x));
      dot.setAttribute('cy', String(y));
      glow.setAttribute('cx', String(x));
      glow.setAttribute('cy', String(y));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return g;
}
