// Region mapping — section 8.2/8.3: a `region` anchor expresses a box as
// FRACTIONS (0..1) of a PageMap element's own bounding box, for charts and
// images that have no DOM text inside. Never pixel coordinates.
//
// CONTRACT under test (@chalk, extension/src/content/anchor.ts):
//   regionToPx(box: [x, y, w, h], elementRect: {x, y, w, h}) -> {x, y, w, h}
//   - x = el.x + box[0] * el.w
//   - y = el.y + box[1] * el.h
//   - w = box[2] * el.w
//   - h = box[3] * el.h
//   (fraction inputs are already validated 0..1 by the zod schema)
import { describe, it, expect } from 'vitest';

let anchor: typeof import('../../extension/src/content/anchor') | null = null;
try {
  anchor = await import('../../extension/src/content/anchor');
} catch {
  // anchor.ts not implemented yet — expected during Phase 1.
}

const suite = anchor ? describe : describe.skip;
const EL = { x: 100, y: 200, w: 400, h: 300 };

suite('regionToPx (section 8.2/8.3 — fractions of an element box)', () => {
  it('maps [0,0,1,1] to the whole element rect', () => {
    expect(anchor!.regionToPx([0, 0, 1, 1], EL)).toEqual(EL);
  });
  it('maps a mid-quarter region correctly', () => {
    // [0.1, 0.2, 0.5, 0.4] of a 400x300 box at (100,200)
    expect(anchor!.regionToPx([0.1, 0.2, 0.5, 0.4], EL)).toEqual({
      x: 100 + 0.1 * 400, // 140
      y: 200 + 0.2 * 300, // 260
      w: 0.5 * 400,       // 200
      h: 0.4 * 300        // 120
    });
  });
  it('maps the bottom-right quadrant', () => {
    expect(anchor!.regionToPx([0.5, 0.5, 0.5, 0.5], EL)).toEqual({
      x: 300, y: 350, w: 200, h: 150
    });
  });
  it('maps a single-point region (zero width/height) to a position', () => {
    const r = anchor!.regionToPx([0.25, 0.75, 0, 0], EL);
    expect(r.x).toBe(100 + 0.25 * 400);
    expect(r.y).toBe(200 + 0.75 * 300);
    expect(r.w).toBe(0);
    expect(r.h).toBe(0);
  });
  it('works for element rects at the viewport origin and with fractional px', () => {
    expect(anchor!.regionToPx([0.5, 0.5, 0.25, 0.25], { x: 0, y: 0, w: 333.6, h: 200.4 })).toEqual({
      x: 166.8, y: 100.2, w: 83.4, h: 50.1
    });
  });
  it('stays inside the element rect for in-range fractions (property spot-check)', () => {
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const r = anchor!.regionToPx([f, f, 1 - f, 1 - f], EL);
      expect(r.x).toBeGreaterThanOrEqual(EL.x - 1e-9);
      expect(r.y).toBeGreaterThanOrEqual(EL.y - 1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(EL.x + EL.w + 1e-9);
      expect(r.y + r.h).toBeLessThanOrEqual(EL.y + EL.h + 1e-9);
    }
  });
});
