// Plane renderer: a real Cartesian plane as the teaching card — grid, axes,
// labeled vector arrows, shaded polygons (the parallelogram a cross product
// spans), and an animated flowing dot along a world-space path. Re-emitted
// per step: the card replaces in place so the construction PROGRESSES
// visually (draw a; add b; shade the span; flip; trace the perpendicular).
import { placeDiagramCard, type Rect, type Viewport } from '../../layout';
import { renderSettings } from './common';

const COLORS: Record<string, string> = {
  blue: '#5b8cff', red: '#ff6b6b', green: '#4cd97b',
  yellow: '#ffd54a', purple: '#b48cff'
};
const CARD_W = 440;
const CARD_H = 340;

interface Pt {
  x: number;
  y: number;
}

export function drawPlaneVisual(
  ctx: { viewport: Viewport; ui: HTMLElement },
  data: import('../../../shared/schema').PlaneVisual,
  avoid: Rect | null,
  previous?: HTMLElement | null
): { card: HTMLElement; rect: Rect } | null {
  const [xMin, yMin, xMax, yMax] = data.bounds;
  if (!(xMax > xMin) || !(yMax > yMin)) return null;
  const W = CARD_W, H = CARD_H, pad = 34;
  const spanX = xMax - xMin, spanY = yMax - yMin;

  // the 3D projection: the xy plane maps normally; z tilts up-right
  // (an axonometric sketch) so 3D vectors read correctly on a flat card
  const zSkewX = 0.45, zSkewY = 0.5;
  const has3D = data.zAxis === true ||
    JSON.stringify(data).match(/"z":-?\d/); // any element carries a z
  const zMaxAbs = has3D ? 4 : 0; // the z extent used by the skew
  const toPx = (p: { x: number; y: number; z?: number }): Pt => {
    const base = {
      x: pad + ((p.x - xMin) / spanX) * (W - 2 * pad),
      y: H - pad - ((p.y - yMin) / spanY) * (H - 2 * pad)
    };
    const z = p.z ?? 0;
    return {
      x: base.x + z * zSkewX * (W - 2 * pad) / Math.max(8, spanX),
      y: base.y - z * zSkewY * (H - 2 * pad) / Math.max(8, spanY)
    };
  };
  void zMaxAbs;

  const card = document.createElement('div');
  card.className = 'st-visual-card';
  card.style.cssText = [
    'position:fixed', 'width:' + W + 'px',
    'padding:12px', 'border-radius:14px',
    'background:rgba(16,22,46,0.72)', 'color:#e8ecff',
    'backdrop-filter:blur(3px)', '-webkit-backdrop-filter:blur(3px)',
    'font:600 14px/1.4 -apple-system, Segoe UI, Roboto, sans-serif',
    'box-shadow:0 6px 24px rgba(0,0,0,0.45)'
  ].join(';');

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H - 40));
  svg.setAttribute('viewBox', `0 0 ${W} ${H - 40}`);
  const inner = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  svg.appendChild(inner);

  const el = (tag: string, attrs: Record<string, string>): SVGElement => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    inner.appendChild(e);
    return e;
  };

  // the grid: faint lines every unit if the span is small, every 2 if large
  const step = spanX > 16 ? 2 : 1;
  for (let gx = Math.ceil(xMin); gx <= xMax; gx += step) {
    const p = toPx({ x: gx, y: 0 });
    el('line', { x1: String(p.x), y1: String(pad * 0.4), x2: String(p.x), y2: String(H - pad), stroke: '#2a3560', 'stroke-width': '1', opacity: '0.5' });
  }
  for (let gy = Math.ceil(yMin); gy <= yMax; gy += step) {
    const p = toPx({ x: 0, y: gy });
    el('line', { x1: String(pad * 0.4), y1: String(p.y), x2: String(W - pad * 0.4), y2: String(p.y), stroke: '#2a3560', 'stroke-width': '1', opacity: '0.5' });
  }
  // the axes
  const o = toPx({ x: 0, y: 0 });
  el('line', { x1: String(pad * 0.4), y1: String(o.y), x2: String(W - pad * 0.4), y2: String(o.y), stroke: '#8ea6ff', 'stroke-width': '2' });
  el('line', { x1: String(o.x), y1: String(pad * 0.4), x2: String(o.x), y2: String(H - pad), stroke: '#8ea6ff', 'stroke-width': '2' });
  const axisX = el('text', { x: String(W - pad), y: String(o.y - 8), fill: '#8ea6ff', 'font-size': '12' });
  axisX.textContent = 'x';
  const axisY = el('text', { x: String(o.x + 8), y: String(pad * 0.7), fill: '#8ea6ff', 'font-size': '12' });
  axisY.textContent = 'y';
  // the z axis: a skewed line from the origin when anything carries a z
  if (has3D) {
    const zTop = toPx({ x: 0, y: 0, z: 4 });
    el('line', { x1: String(o.x), y1: String(o.y), x2: String(zTop.x), y2: String(zTop.y), stroke: '#8ea6ff', 'stroke-width': '2', 'stroke-dasharray': '4 4', opacity: '0.8' });
    const zLbl = el('text', { x: String(zTop.x + 4), y: String(zTop.y + 4), fill: '#8ea6ff', 'font-size': '12' });
    zLbl.textContent = 'z';
  }

  // the shaded polygon (the spanned area)
  if (data.fill) {
    const pts = data.fill.points.map((q) => toPx({ x: q[0], y: q[1], z: q[2] ?? 0 }));
    el('polygon', {
      points: pts.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '),
      fill: COLORS[data.fill.color] || COLORS.blue,
      opacity: '0.22'
    });
    if (data.fill.label) {
      const mid = pts.reduce((acc, p) => ({ x: acc.x + p.x / pts.length, y: acc.y + p.y / pts.length }), { x: 0, y: 0 });
      const lbl = el('text', { x: String(Math.round(mid.x) - 20), y: String(Math.round(mid.y)), fill: COLORS[data.fill.color] || '#fff', 'font-size': '13', 'font-weight': '700' });
      lbl.textContent = data.fill.label;
    }
  }

  // vectors: arrows with arrowheads + labels
  for (const v of data.vectors || []) {
    const color = COLORS[v.color || 'blue'];
    const from = toPx({ x: v.from?.[0] ?? 0, y: v.from?.[1] ?? 0, z: v.from?.[2] ?? 0 });
    const to = toPx({ x: v.x, y: v.y, z: v.z ?? 0 });
    el('line', {
      x1: String(from.x), y1: String(from.y), x2: String(to.x), y2: String(to.y),
      stroke: color, 'stroke-width': '3.5', 'stroke-linecap': 'round'
    });
    // the arrowhead
    const ang = Math.atan2(to.y - from.y, to.x - from.x);
    const hl = 11;
    const hx = to.x - hl * Math.cos(ang);
    const hy = to.y - hl * Math.sin(ang);
    el('polygon', {
      points: `${to.x},${to.y} ${hx + 5 * Math.sin(ang)},${hy - 5 * Math.cos(ang)} ${hx - 5 * Math.sin(ang)},${hy + 5 * Math.cos(ang)}`,
      fill: color
    });
    const lbl = el('text', {
      x: String(to.x + 8 * Math.sign(Math.cos(ang) || 1)),
      y: String(to.y - 8), fill: color, 'font-size': '14', 'font-weight': '800',
      'font-style': 'italic'
    });
    lbl.textContent = v.name;
  }

  // labeled points
  for (const pt of data.points || []) {
    const p = toPx({ x: pt.x, y: pt.y, z: pt.z });
    const color = COLORS[pt.color || 'red'];
    el('circle', { cx: String(p.x), cy: String(p.y), r: '5', fill: color });
    const lbl = el('text', { x: String(p.x + 9), y: String(p.y - 8), fill: color, 'font-size': '13', 'font-weight': '700' });
    lbl.textContent = pt.name;
  }

  // the angle arc between two named vectors at their shared origin
  if (data.angle) {
    const [na, nb] = data.angle.between;
    const va = (data.vectors || []).find((v) => v.name === na);
    const vb = (data.vectors || []).find((v) => v.name === nb);
    if (va && vb) {
      const color = COLORS[data.angle.color || 'yellow'];
      const shared = { x: va.from?.[0] ?? 0, y: va.from?.[1] ?? 0, z: va.from?.[2] ?? 0 };
      const pa = toPx({ x: va.x, y: va.y, z: va.z });
      const pb = toPx({ x: vb.x, y: vb.y, z: vb.z });
      const po = toPx(shared);
      const r = Math.min(42, Math.hypot(pa.x - po.x, pa.y - po.y) * 0.45);
      const angA = Math.atan2(pa.y - po.y, pa.x - po.x);
      const angB = Math.atan2(pb.y - po.y, pb.x - po.x);
      // the short arc between the two directions
      let d = angB - angA;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const arc = el('path', {
        d: `M ${po.x + r * Math.cos(angA)} ${po.y + r * Math.sin(angA)} ` +
          `A ${r} ${r} 0 ${Math.abs(d) > Math.PI ? 1 : 0} ${d > 0 ? 1 : 0} ` +
          `${po.x + r * Math.cos(angB)} ${po.y + r * Math.sin(angB)}`,
        fill: 'none', stroke: color, 'stroke-width': '3'
      });
      arc.classList.add('st-plane-angle');
      if (data.angle.label) {
        const midA = angA + d / 2;
        const lbl = el('text', {
          x: String(po.x + (r + 16) * Math.cos(midA) - 24),
          y: String(po.y + (r + 16) * Math.sin(midA)),
          fill: color, 'font-size': '13', 'font-weight': '700'
        });
        lbl.textContent = data.angle.label;
      }
    }
  }

  // the flowing dot along a world-space path, looping (cleanup-safe)
  let tracePts: Pt[] | null = null;
  if (data.trace && data.trace.path.length >= 2) {
    tracePts = data.trace.path.map((q) => toPx({ x: q[0], y: q[1], z: q[2] ?? 0 }));
    const guide = el('polyline', {
      points: tracePts.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' '),
      fill: 'none', stroke: COLORS[data.trace.color || 'yellow'], 'stroke-width': '2.5',
      'stroke-dasharray': '5 6', opacity: '0.75'
    });
    guide.classList.add('st-plane-trace');
    const glow = el('circle', { r: '12', fill: 'rgba(255,213,74,0.30)' });
    const dot = el('circle', { r: '6.5', fill: COLORS[data.trace.color || 'yellow'], stroke: '#8a6a00', 'stroke-width': '1.5' });
    dot.classList.add('st-plane-dot');
    const start = performance.now();
    const period = 1800;
    const tick = (now: number) => {
      if (!dot.isConnected) return;
      const t = ((now - start) % period) / period;
      // walk the polyline evenly
      let total = 0;
      const lens: number[] = [];
      for (let i = 1; i < tracePts!.length; i++) {
        const l = Math.hypot(tracePts![i].x - tracePts![i - 1].x, tracePts![i].y - tracePts![i - 1].y);
        lens.push(l); total += l;
      }
      let dist = t * total;
      let px = tracePts![0].x, py = tracePts![0].y;
      for (let i = 0; i < lens.length; i++) {
        if (dist <= lens[i] || i === lens.length - 1) {
          const local = lens[i] > 0 ? Math.min(1, dist / lens[i]) : 1;
          px = tracePts![i].x + (tracePts![i + 1].x - tracePts![i].x) * local;
          py = tracePts![i].y + (tracePts![i + 1].y - tracePts![i].y) * local;
          break;
        }
        dist -= lens[i];
      }
      dot.setAttribute('cx', String(px));
      dot.setAttribute('cy', String(py));
      glow.setAttribute('cx', String(px));
      glow.setAttribute('cy', String(py));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  card.appendChild(svg);
  const note = document.createElement('div');
  note.style.cssText = 'font:600 13px/1.4 -apple-system, Segoe UI, Roboto, sans-serif; color:#b9c4ee; margin-top:6px';
  note.textContent = data.note || '';
  if (data.note) card.appendChild(note);

  const rect = placeDiagramCard({ w: W, h: CARD_H + 30 }, ctx.viewport, avoid);
  card.style.left = Math.round(rect.x) + 'px';
  card.style.top = Math.round(rect.y) + 'px';
  ctx.ui.appendChild(card);
  void previous; // the caller removes the old card after the swap
  return { card, rect };
}
