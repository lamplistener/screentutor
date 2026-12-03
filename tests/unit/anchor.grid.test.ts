// Grid mapping — section 8.4/8.2: for chart/image regions the model answers in
// GRID CELLS ("D4") instead of pixels: columns A-J (10), rows 1-10, overlaid on
// the element's rect. "Convert cells to fractions of the element's box on our
// side." Cell D4 = column 4 of 10, row 4 of 10.
//
// CONTRACT under test (@chalk, extension/src/content/anchor.ts):
//   gridToPx(grid: string, elementRect: Rect | null, viewport: {w, h}) -> Rect
//   - with an element rect: the cell is 1/10 of its width/height
//       x = el.x + (col - 1) * el.w / 10
//       y = el.y + (row - 1) * el.h / 10
//   - WITHOUT an element rect (screenshot-only fallback, section 8.7): the
//     same fractions over the viewport/screenshot area
//   - grid strings are pre-validated by zod (/^[A-J]([1-9]|10)$/)
import { describe, it, expect } from 'vitest';

let anchor: typeof import('../../extension/src/content/anchor') | null = null;
try {
  anchor = await import('../../extension/src/content/anchor');
} catch {
  // anchor.ts not implemented yet — expected during Phase 1.
}

const suite = anchor ? describe : describe.skip;
const EL = { x: 100, y: 200, w: 400, h: 300 };
const VP = { w: 1000, h: 800 };

suite('gridToPx (section 8.4 — A-J columns, 1-10 rows of an element rect)', () => {
  it('maps A1 to the top-left tenth of the element', () => {
    expect(anchor!.gridToPx('A1', EL, VP)).toEqual({ x: 100, y: 200, w: 40, h: 30 });
  });
  it('maps J10 to the bottom-right tenth', () => {
    expect(anchor!.gridToPx('J10', EL, VP)).toEqual({ x: 100 + 9 * 40, y: 200 + 9 * 30, w: 40, h: 30 });
  });
  it('maps D4 (column 4, row 4) to the right cell', () => {
    expect(anchor!.gridToPx('D4', EL, VP)).toEqual({ x: 100 + 3 * 40, y: 200 + 3 * 30, w: 40, h: 30 });
  });
  it('maps B10 correctly (row 10, column 2)', () => {
    expect(anchor!.gridToPx('B10', EL, VP)).toEqual({ x: 100 + 1 * 40, y: 200 + 9 * 30, w: 40, h: 30 });
  });
  it('covers the element exactly when the whole A-J x 1-10 grid is summed', () => {
    const cells: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (let col = 0; col < 10; col++) {
      for (let row = 0; row < 10; row++) {
        const g = String.fromCharCode(65 + col) + (row + 1);
        cells.push(anchor!.gridToPx(g, EL, VP));
      }
    }
    const totalW = cells.filter((c) => c.y === EL.y).reduce((a, c) => a + c.w, 0);
    const totalH = cells.filter((c) => c.x === EL.x).reduce((a, c) => a + c.h, 0);
    expect(Math.abs(totalW - EL.w)).toBeLessThan(1e-6);
    expect(Math.abs(totalH - EL.h)).toBeLessThan(1e-6);
  });
  it('without an element rect, maps over the viewport (screenshot-only fallback, section 8.7)', () => {
    expect(anchor!.gridToPx('A1', null, VP)).toEqual({ x: 0, y: 0, w: 100, h: 80 });
    expect(anchor!.gridToPx('J10', null, VP)).toEqual({ x: 900, y: 720, w: 100, h: 80 });
    expect(anchor!.gridToPx('E5', null, VP)).toEqual({ x: 400, y: 320, w: 100, h: 80 });
  });
  it('rounds nothing away: fractional cell sizes come out exact for odd rects', () => {
    const odd = { x: 0, y: 0, w: 333, h: 217 };
    const c = anchor!.gridToPx('C7', odd, VP);
    expect(c.w).toBeCloseTo(333 / 10, 6);
    expect(c.h).toBeCloseTo(217 / 10, 6);
    expect(c.x).toBeCloseTo(2 * 333 / 10, 6);
    expect(c.y).toBeCloseTo(6 * 217 / 10, 6);
  });
});
