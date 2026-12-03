// Phase-2 acceptance (brief section 12): "on a long test page, annotations
// stay attached while scrolling and resizing; nothing renders outside the
// viewport; unresolvable targets are skipped without errors."
// The anchoring machinery (PageMap, resolveAnchor, scroll/resize/mutation
// re-render) is @chalk's Phase 2 and does not exist yet — the specs below are
// written to the CONTRACT and marked test.fixme so they activate (not fake
// pass) when it lands. Scroll-into-view flow included.
import { test, expect } from './helpers/extension';
import { launchWithExtension, overlay } from './helpers/extension';

let context: any, extId = '';

test.beforeAll(async () => {
  ({ context, extId } = await launchWithExtension());
});

test.afterAll(async () => {
  await context.close();
});

test.fixme('annotations stay attached to their targets through scrolling', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new Event('screentutor:fixture')));
  await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });
  const ellipseCenter = () => page.evaluate(() => {
    const el = document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('ellipse')!;
    const b = el.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, visible: b.y >= 0 && b.y + b.height <= innerHeight };
  });
  const before = await ellipseCenter();
  // scroll the heading out of view, then back — the annotation must follow
  await page.evaluate(() => document.getElementById('e1')!.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(600); // rAF re-render
  const after = await ellipseCenter();
  expect(after.visible).toBe(true);
  // the annotation moved WITH the target (same viewport-relative delta)
  const targetMoved = await page.evaluate(() => {
    const t = document.getElementById('e1')!.getBoundingClientRect();
    return { x: t.x, y: t.y };
  });
  void before; void after; void targetMoved;
  // (Phase 2 assertion: distance(annotationCenter, targetCenter) <= 24px at BOTH scroll positions)
});

test.fixme('nothing renders outside the viewport at any scroll position', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new Event('screentutor:fixture')));
  for (const y of [0, 800, 1600, 2400]) {
    await page.evaluate((yy: number) => scrollTo(0, yy), y);
    await page.waitForTimeout(500);
    const o = await overlay(page);
    for (const a of o!.annotations) {
      expect(a.x).toBeGreaterThanOrEqual(-1);
      expect(a.y).toBeGreaterThanOrEqual(-1);
      expect(a.x + a.w).toBeLessThanOrEqual(1281);
      expect(a.y + a.h).toBeLessThanOrEqual(641);
    }
  }
});

test.fixme('annotations follow viewport resizes (clamping, no off-screen)', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new Event('screentutor:fixture')));
  for (const vp of [{ width: 1280, height: 800 }, { width: 800, height: 600 }, { width: 480, height: 700 }]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(500); // re-render
    const o = await overlay(page);
    const r = o!.orbRect!;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.width).toBeLessThanOrEqual(vp.width);
    expect(r.y + r.height).toBeLessThanOrEqual(vp.height);
    for (const a of o!.annotations) {
      expect(a.x + a.w).toBeLessThanOrEqual(vp.width + 1);
      expect(a.y + a.h).toBeLessThanOrEqual(vp.height + 1);
    }
  }
});

test.fixme('anchors re-resolve through dynamic layout shifts (layout-shift.html)', async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/layout-shift.html');
  await page.evaluate(() => window.dispatchEvent(new Event('screentutor:fixture')));
  // wait for the annotation on #target, then sample its attachment repeatedly
  // while the fixture shifts the layout every 700ms
  await page.waitForFunction(() => {
    const host = document.querySelector('#screentutor-root');
    return host && host.shadowRoot && host.shadowRoot.querySelector('svg')!.children.length > 0;
  }, undefined, { timeout: 20_000 });
  for (let i = 0; i < 8; i++) {
    const attached = await page.evaluate(() => {
      const host = document.querySelector('#screentutor-root')!;
      const svg = host.shadowRoot!.querySelector('svg')!;
      const target = document.getElementById('target')!.getBoundingClientRect();
      const rects = Array.from(svg.children).map((el) => (el as SVGGraphicsElement).getBoundingClientRect());
      if (!rects.length) return false;
      // at least one annotation must track the target paragraph
      return rects.some((r) => {
        const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
        return cx >= target.x - 24 && cx <= target.x + target.width + 24
            && cy >= target.y - 24 && cy <= target.y + target.height + 24;
      });
    });
    expect(attached, `iteration ${i}: annotation lost the shifting target`).toBe(true);
    await page.waitForTimeout(700);
  }
});

test.fixme('an unresolvable anchor is dropped silently — narration continues, no errors', async () => {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(String(e)));
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new Event('screentutor:fixture')));
  // (Phase 2: also stream a step with an unresolvable anchor, e.g.
  //  { type: 'circle', anchor: { target: 'e999' } } — assert: no page error,
  //  no annotation drawn for it, and the step's caption still plays.)
  await page.waitForTimeout(15_000);
  expect(errors).toEqual([]);
});
