// Label placement — section 8.6: "generate candidate positions (right, left,
// above, below the anchor, then diagonals). Pick the first candidate that is
// fully inside the viewport and does not overlap any PageMap rect marked as
// text or any already placed annotation."
//
// CONTRACT under test (@chalk, extension/src/content/layout.ts):
//   placeLabel(anchor: Rect, label: {w,h}, viewport: {w,h},
//              occupied: Rect[], gap = 12) -> { rect: Rect, side: Side } | null
//   - candidate order: right, left, above, below, then diagonals
//     (top-right, top-left, bottom-right, bottom-left)
//   - a candidate is valid when the label rect is FULLY inside the viewport
//     (margin 8) and does not overlap any occupied rect
//   - null when nothing fits
//   Side is one of 'right'|'left'|'above'|'below'|'top-right'|'top-left'|
//   'bottom-right'|'bottom-left'. (API names are the documented assumption —
//   if @chalk lands different names, the tech lead adjusts the import here.)
import { describe, it, expect } from 'vitest';

let layout: typeof import('../../extension/src/content/layout') | null = null;
try {
  layout = await import('../../extension/src/content/layout');
} catch {
  // layout.ts not implemented yet — expected during Phase 1.
}

const suite = layout ? describe : describe.skip;
const VP = { w: 1280, h: 800 };
const anchor = { x: 500, y: 300, w: 200, h: 40 };
const label = { w: 140, h: 32 };

suite('placeLabel (section 8.6 label placement + collision)', () => {
  it('prefers the right side when there is free space (first candidate)', () => {
    const out = layout!.placeLabel(anchor, label, VP, []);
    expect(out).not.toBeNull();
    expect(out!.side).toBe('right');
    expect(out!.rect.x).toBeGreaterThanOrEqual(anchor.x + anchor.w); // at/after the anchor edge
    expect(out!.rect.x + out!.rect.w).toBeLessThanOrEqual(VP.w - 8);
  });
  it('falls back to left when the right side is occupied', () => {
    const blocker = { x: anchor.x + anchor.w + 4, y: anchor.y - 20, w: 400, h: 100 };
    const out = layout!.placeLabel(anchor, label, VP, [blocker]);
    expect(out!.side).toBe('left');
    expect(out!.rect.x + out!.rect.w).toBeLessThanOrEqual(anchor.x);
  });
  it('falls back to above when right and left are occupied', () => {
    const right = { x: anchor.x + anchor.w + 4, y: anchor.y - 20, w: 300, h: 100 };
    const left = { x: anchor.x - 304, y: anchor.y - 20, w: 300, h: 100 };
    const out = layout!.placeLabel(anchor, label, VP, [right, left]);
    expect(out!.side).toBe('above');
    expect(out!.rect.y + out!.rect.h).toBeLessThanOrEqual(anchor.y);
  });
  it('falls back to below when right, left and above are occupied', () => {
    const right = { x: anchor.x + anchor.w + 4, y: anchor.y - 30, w: 300, h: 110 };
    const left = { x: anchor.x - 304, y: anchor.y - 30, w: 300, h: 110 };
    const above = { x: anchor.x - 40, y: anchor.y - 70, w: 300, h: 60 };
    const out = layout!.placeLabel(anchor, label, VP, [right, left, above]);
    expect(out!.side).toBe('below');
    expect(out!.rect.y).toBeGreaterThanOrEqual(anchor.y + anchor.h);
  });
  it('uses a diagonal when all four straight sides are occupied', () => {
    const block = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
    // Straight-side blockers sized so they cover ONLY their side slot
    // (y 304-336 for right/left; x 530-670 for above/below) — the diagonals
    // (y 256-288 and 352-384 at x 348-488 / 712-852) stay free.
    const occupied = [
      block(anchor.x + anchor.w + 2, anchor.y - 10, 300, 60),   // right
      block(anchor.x - 302, anchor.y - 10, 300, 60),            // left
      block(anchor.x + 40, anchor.y - 72, 120, 60),             // above
      block(anchor.x + 40, anchor.y + anchor.h + 12, 120, 60)   // below
    ];
    const out = layout!.placeLabel(anchor, label, VP, occupied);
    expect(out).not.toBeNull();
    expect(['top-right', 'top-left', 'bottom-right', 'bottom-left']).toContain(out!.side);
    // and it must not overlap the blockers
    const r = out!.rect;
    for (const o of occupied) {
      const overlap = !(r.x + r.w <= o.x || o.x + o.w <= r.x || r.y + r.h <= o.y || o.y + o.h <= r.y);
      expect(overlap, `label overlaps blocker at ${o.x},${o.y} (side ${out!.side})`).toBe(false);
    }
  });
  it('rejects a candidate that would leave the viewport (anchor at the right edge)', () => {
    const nearEdge = { x: VP.w - 160, y: 300, w: 120, h: 40 };
    const out = layout!.placeLabel(nearEdge, label, VP, []);
    expect(out!.side).not.toBe('right');
    expect(out!.rect.x + out!.rect.w).toBeLessThanOrEqual(VP.w - 8);
  });
  it('rejects candidates that would leave the viewport vertically (anchor at the bottom)', () => {
    const atBottom = { x: 500, y: VP.h - 60, w: 200, h: 40 };
    const out = layout!.placeLabel(atBottom, label, VP, []);
    expect(out!.rect.y + out!.rect.h).toBeLessThanOrEqual(VP.h - 8);
  });
  it('returns null when nothing fits (corner-locked anchor, fully blocked)', () => {
    const corner = { x: VP.w - 8 - 30, y: VP.h - 8 - 30, w: 30, h: 30 };
    const big = { x: 0, y: 0, w: VP.w, h: VP.h }; // occupies everything
    expect(layout!.placeLabel(corner, { w: 140, h: 32 }, VP, [big])).toBeNull();
  });
  it('never returns a rect outside the viewport', () => {
    for (const ax of [8, 200, 640, 1000, VP.w - 8 - 120]) {
      for (const ay of [8, 150, 400, 650, VP.h - 8 - 40]) {
        const out = layout!.placeLabel({ x: ax, y: ay, w: 120, h: 40 }, label, VP, []);
        if (out) {
          expect(out.rect.x).toBeGreaterThanOrEqual(8);
          expect(out.rect.y).toBeGreaterThanOrEqual(8);
          expect(out.rect.x + out.rect.w).toBeLessThanOrEqual(VP.w - 8);
          expect(out.rect.y + out.rect.h).toBeLessThanOrEqual(VP.h - 8);
        }
      }
    }
  });
  it('does not overlap OTHER placed annotations (occupied includes prior labels)', () => {
    const first = layout!.placeLabel(anchor, label, VP, [])!;
    const second = layout!.placeLabel({ x: anchor.x, y: anchor.y + 60, w: 200, h: 40 }, label, VP, [first.rect]);
    expect(second).not.toBeNull();
    const a = first.rect, b = second!.rect;
    const overlap = !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
    expect(overlap).toBe(false);
  });
});
