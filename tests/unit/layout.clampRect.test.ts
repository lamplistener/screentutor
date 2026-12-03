// clampRect — section 8.6 of the brief: "never go off-screen". Every overlay
// element (orb, caption pill, labels, diagram card) passes through this.
//
// CONTRACT under test (implemented by @chalk in extension/src/content/layout.ts):
//   clampRect(rect: {x,y,w,h}, viewport: {w,h}, margin = 8) -> {x,y,w,h}
//   - a rect fully inside (with the margin) is returned UNCHANGED
//   - overhangs are SHIFTED back inside (size preserved): x >= margin,
//     y >= margin, x+w <= vw-margin, y+h <= vh-margin
//   - a rect LARGER than the usable viewport is clamped to vw-2*margin /
//     vh-2*margin and anchored at (margin, margin)
//   - input is never mutated (pure function, section 16.3)
//
// The module does not exist yet (@chalk, Phase 2) — the whole suite is skipped
// with the contract documented here; it auto-activates when the file lands.
import { describe, it, expect } from 'vitest';

let layout: typeof import('../../extension/src/content/layout') | null = null;
try {
  layout = await import('../../extension/src/content/layout');
} catch {
  // layout.ts not implemented yet — expected during Phase 1.
}

const suite = layout ? describe : describe.skip;
const VP = { w: 1280, h: 800 };

suite('clampRect (section 8.6, margin = 8)', () => {
  it('returns an inside rect unchanged', () => {
    const r = { x: 100, y: 100, w: 200, h: 80 };
    expect(layout!.clampRect(r, VP)).toEqual(r);
  });
  it('tolerates rects touching the margin boundary', () => {
    const r = { x: 8, y: 8, w: 100, h: 50 };
    expect(layout!.clampRect(r, VP)).toEqual(r);
    const r2 = { x: VP.w - 8 - 100, y: VP.h - 8 - 50, w: 100, h: 50 };
    expect(layout!.clampRect(r2, VP)).toEqual(r2);
  });
  it('shifts a rect that overhangs the right edge back inside', () => {
    const r = { x: VP.w - 50, y: 100, w: 200, h: 80 }; // 150px overhang
    const out = layout!.clampRect(r, VP);
    expect(out.w).toBe(200);
    expect(out.x).toBe(VP.w - 8 - 200);
    expect(out.x + out.w).toBeLessThanOrEqual(VP.w - 8);
  });
  it('shifts a rect that overhangs the bottom edge back inside', () => {
    const r = { x: 100, y: VP.h - 30, w: 120, h: 200 };
    const out = layout!.clampRect(r, VP);
    expect(out.h).toBe(200);
    expect(out.y).toBe(VP.h - 8 - 200);
  });
  it('pulls a rect with negative coordinates up to the margin', () => {
    const out = layout!.clampRect({ x: -40, y: -10, w: 120, h: 60 }, VP);
    expect(out.x).toBe(8);
    expect(out.y).toBe(8);
    expect(out.w).toBe(120);
    expect(out.h).toBe(60);
  });
  it('clamps a rect far outside the viewport back to the margin corner', () => {
    const out = layout!.clampRect({ x: 5000, y: -3000, w: 150, h: 90 }, VP);
    expect(out.x).toBe(VP.w - 8 - 150);
    expect(out.y).toBe(8);
  });
  it('shrinks a rect larger than the usable viewport and anchors it at the margin', () => {
    const out = layout!.clampRect({ x: -50, y: -50, w: VP.w, h: VP.h }, VP);
    expect(out.w).toBe(VP.w - 16);
    expect(out.h).toBe(VP.h - 16);
    expect(out.x).toBe(8);
    expect(out.y).toBe(8);
  });
  it('honors a custom margin (0 = flush to the edge is allowed)', () => {
    const r = { x: -10, y: -10, w: 100, h: 50 };
    const out = layout!.clampRect(r, VP, 0);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
  });
  it('does not mutate its input (pure function)', () => {
    const r = { x: VP.w - 10, y: 100, w: 200, h: 80 };
    const snapshot = { ...r };
    layout!.clampRect(r, VP);
    expect(r).toEqual(snapshot);
  });
  it('handles tiny viewports without producing negative sizes', () => {
    const out = layout!.clampRect({ x: -100, y: -100, w: 500, h: 500 }, { w: 100, h: 80 }, 8);
    expect(out.w).toBeGreaterThanOrEqual(0);
    expect(out.h).toBeGreaterThanOrEqual(0);
    expect(out.x).toBeGreaterThanOrEqual(0);
    expect(out.y).toBeGreaterThanOrEqual(0);
  });
});
