// Layout: pure, DOM-free geometry helpers (section 8.6). Everything here is
// unit-testable (tests/unit/layout.*.test.ts) and never touches the real DOM.
// clampRect + placeLabel implement the tested contract; the rest support the
// renderers.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Viewport {
  w: number;
  h: number;
}

export type Side =
  | 'right' | 'left' | 'above' | 'below'
  | 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export function clampNum(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** Move `rect` fully inside `viewport` with `margin` px of breathing room.
 * Overhangs are SHIFTED back inside (size preserved). A rect larger than the
 * usable viewport is SHRUNK to vw-2*margin x vh-2*margin and anchored at the
 * margin corner. Pure: the input is never mutated. */
export function clampRect(rect: Rect, viewport: Viewport, margin = 8): Rect {
  const usableW = viewport.w - margin * 2;
  const usableH = viewport.h - margin * 2;
  const w = rect.w > usableW ? Math.max(0, usableW) : rect.w;
  const h = rect.h > usableH ? Math.max(0, usableH) : rect.h;
  return {
    x: rect.w > usableW ? margin : clampNum(rect.x, margin, Math.max(margin, viewport.w - margin - rect.w)),
    y: rect.h > usableH ? margin : clampNum(rect.y, margin, Math.max(margin, viewport.h - margin - rect.h)),
    w,
    h
  };
}

/** Bounding box of a list of rects. Empty list -> null. */
export function unionRects(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function padRect(rect: Rect, pad: number): Rect {
  return { x: rect.x - pad, y: rect.y - pad, w: rect.w + pad * 2, h: rect.h + pad * 2 };
}

export function rectCenter(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

/** Touching edges do NOT count as overlapping (placement uses `<=` logic). */
export function rectsIntersect(a: Rect, b: Rect): boolean {
  return !(
    a.x + a.w <= b.x ||
    b.x + b.w <= a.x ||
    a.y + a.h <= b.y ||
    b.y + b.h <= a.y
  );
}

/** The point on `from`'s boundary in the direction of `to`'s center — where an
 * arrow leaving `from` should start so it does not overlap the target. */
export function edgePointToward(from: Rect, to: Rect): { x: number; y: number } {
  const c1 = rectCenter(from);
  const c2 = rectCenter(to);
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  if (dx === 0 && dy === 0) return c1;
  const halfW = from.w / 2;
  const halfH = from.h / 2;
  const tx = dx === 0 ? Infinity : halfW / Math.abs(dx);
  const ty = dy === 0 ? Infinity : halfH / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x: c1.x + dx * t, y: c1.y + dy * t };
}

/** Catmull-Rom smoothing through the given points (endpoints duplicated).
 * Returns a flattened point list suitable for roughjs `curve()`. */
export function catmullRom(points: Array<[number, number]>, segments = 12): Array<[number, number]> {
  if (points.length < 2) return points.slice();
  const pts = points.slice();
  const out: Array<[number, number]> = [];
  const p = (i: number): [number, number] => pts[clampNum(i, 0, pts.length - 1)];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = p(i - 1);
    const p1 = p(i);
    const p2 = p(i + 1);
    const p3 = p(i + 2);
    for (let s = 0; s < segments; s++) {
      const t = s / segments;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** True when two rects are (nearly) equal — the Phase-2 re-render loop uses it
 * to skip unchanged annotations. */
export function rectsEqual(a: Rect, b: Rect, epsilon = 0.5): boolean {
  return (
    Math.abs(a.x - b.x) <= epsilon &&
    Math.abs(a.y - b.y) <= epsilon &&
    Math.abs(a.w - b.w) <= epsilon &&
    Math.abs(a.h - b.h) <= epsilon
  );
}

/** Label placement (section 8.6): candidate positions around the anchor in
 * order right, left, above, below, then the diagonals. The first candidate
 * fully inside the viewport (8px margin) that overlaps NOTHING in `occupied`
 * wins. Touching edges are fine. Returns null when nothing fits. */
export function placeLabel(
  anchor: Rect,
  label: { w: number; h: number },
  viewport: Viewport,
  occupied: Rect[],
  gap = 12
): { rect: Rect; side: Side } | null {
  const a = rectCenter(anchor);
  const margin = 8;
  const candidates: Array<{ side: Side; place: () => Rect }> = [
    { side: 'right', place: () => ({ x: anchor.x + anchor.w + gap, y: a.y - label.h / 2, w: label.w, h: label.h }) },
    { side: 'left', place: () => ({ x: anchor.x - label.w - gap, y: a.y - label.h / 2, w: label.w, h: label.h }) },
    { side: 'above', place: () => ({ x: a.x - label.w / 2, y: anchor.y - label.h - gap, w: label.w, h: label.h }) },
    { side: 'below', place: () => ({ x: a.x - label.w / 2, y: anchor.y + anchor.h + gap, w: label.w, h: label.h }) },
    { side: 'top-right', place: () => ({ x: anchor.x + anchor.w + gap, y: anchor.y - label.h - gap, w: label.w, h: label.h }) },
    { side: 'top-left', place: () => ({ x: anchor.x - label.w - gap, y: anchor.y - label.h - gap, w: label.w, h: label.h }) },
    { side: 'bottom-right', place: () => ({ x: anchor.x + anchor.w + gap, y: anchor.y + anchor.h + gap, w: label.w, h: label.h }) },
    { side: 'bottom-left', place: () => ({ x: anchor.x - label.w - gap, y: anchor.y + anchor.h + gap, w: label.w, h: label.h }) }
  ];
  const fits = (r: Rect) =>
    r.x >= margin && r.y >= margin &&
    r.x + r.w <= viewport.w - margin &&
    r.y + r.h <= viewport.h - margin;
  for (const c of candidates) {
    const r = c.place();
    if (!fits(r)) continue;
    if (occupied.some((o) => rectsIntersect(r, o))) continue;
    return { rect: r, side: c.side };
  }
  return null;
}

/** Intersect each rect with the viewport (0,0,w,h) and drop the ones that are
 * entirely outside — guarantees nothing renders off-screen even for targets
 * that are only PARTIALLY visible (section 8.6 acceptance). Pure. */
export function clipRectsToViewport(rects: Rect[], viewport: Viewport): Rect[] {
  const out: Rect[] = [];
  for (const r of rects) {
    const x1 = Math.max(0, r.x);
    const y1 = Math.max(0, r.y);
    const x2 = Math.min(viewport.w, r.x + r.w);
    const y2 = Math.min(viewport.h, r.y + r.h);
    if (x2 - x1 >= 2 && y2 - y1 >= 2) {
      out.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
    }
  }
  return out;
}

/** Diagram card placement (section 8.6): default bottom-right; try the other
 * corners when it would cover the current annotation target; then clamp. */
export function placeDiagramCard(
  size: { w: number; h: number },
  viewport: Viewport,
  avoid: Rect | null,
  margin = 12
): Rect {
  // the user's preference: CENTER of the viewport, semi-transparent, as long
  // as it does not sit on the text being highlighted — fall back to the
  // corner search only when the center would cover the avoided rect.
  const centered: Rect = {
    x: Math.round((viewport.w - size.w) / 2),
    y: Math.round((viewport.h - size.h) / 2),
    w: size.w,
    h: size.h
  };
  if (!avoid || !rectsIntersect(centered, avoid)) {
    return clampRect(centered, viewport, margin);
  }
  const inX = viewport.w - margin - size.w;
  const inY = viewport.h - margin - size.h;
  const corners: Rect[] = [
    { x: inX, y: inY, w: size.w, h: size.h }, // bottom-right (default)
    { x: margin, y: inY, w: size.w, h: size.h }, // bottom-left
    { x: inX, y: margin, w: size.w, h: size.h }, // top-right
    { x: margin, y: margin, w: size.w, h: size.h } // top-left
  ];
  if (!avoid) return corners[0];
  for (const c of corners) {
    if (!rectsIntersect(c, avoid)) return c;
  }
  return clampRect(corners[0], viewport, margin);
}
