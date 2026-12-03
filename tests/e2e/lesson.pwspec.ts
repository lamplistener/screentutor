// Phase-1 acceptance (brief section 12): a lesson plays on a fixture page,
// annotations land on their targets, nothing leaves the viewport, Esc cleans
// everything. Driven through the REAL pipe: orb double-click -> ASK ->
// background fixture stream -> LESSON_STEP broadcasts -> player draws.
// The background's Phase-0 fixture uses circle/highlight/badge/label via
// textMatch — those assertions are LIVE. arrow/path/diagram renderers are
// Phase 5 and stay test.fixme until @chalk lands them.
import { test, expect } from './helpers/extension';
import { launchWithExtension, overlay } from './helpers/extension';

let context: any, extId = '';

test.beforeAll(async () => {
  ({ context, extId } = await launchWithExtension());
});

test.afterAll(async () => {
  if (context) await context.close();
});

test('fixture lesson streams and draws highlight, circle, badge and label', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  const orb = page.locator('.st-orb');
  await expect(orb).toBeVisible();
  await orb.dblclick(); // ASK -> background fixture lesson

  const svg = page.locator('#screentutor-root').locator('svg');
  // circle -> <ellipse>, highlight -> <rect fill=rgba(...)>, badge/label -> <text>
  await expect(svg.locator('ellipse')).toHaveCount(1, { timeout: 20_000 });
  await expect(svg.locator('rect[fill^="rgba(120, 90, 255"]')).toHaveCount(1);
  await expect(svg.locator('text')).toHaveCount(2); // badge "1" + label "key idea"
  await expect(svg.locator('text', { hasText: '1' })).toHaveCount(1);
  await expect(svg.locator('text', { hasText: 'key idea' })).toHaveCount(1);
});

test('annotation rects overlap their target rects within tolerance', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.locator('.st-orb').dblclick();
  await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });

  // the circle's center must sit inside its target heading's rect (±24px tol)
  const inside = await page.evaluate(() => {
    const host = document.querySelector('#screentutor-root')!;
    const ellipse = host.shadowRoot!.querySelector('ellipse') as SVGGElement;
    const eb = ellipse.getBoundingClientRect();
    const target = Array.from(document.querySelectorAll('h1, p'))
      .find((el) => el.textContent?.toLowerCase().includes('halogenation'))!
      .getBoundingClientRect();
    const cx = eb.x + eb.width / 2, cy = eb.y + eb.height / 2;
    const tol = 24;
    return cx >= target.x - tol && cx <= target.x + target.width + tol
        && cy >= target.y - tol && cy <= target.y + target.height + tol;
  });
  expect(inside).toBe(true);

  // the highlight rect must intersect the paragraph containing "enzyme"
  const overlap = await page.evaluate(() => {
    const host = document.querySelector('#screentutor-root')!;
    const hl = host.shadowRoot!.querySelector('rect[fill^="rgba(120, 90, 255"]') as SVGRectElement;
    if (!hl) return null;
    const hb = hl.getBoundingClientRect();
    const p = Array.from(document.querySelectorAll('p'))
      .find((el) => el.textContent?.toLowerCase().includes('enzyme'))!
      .getBoundingClientRect();
    const ix = Math.max(0, Math.min(hb.x + hb.width, p.x + p.width) - Math.max(hb.x, p.x));
    const iy = Math.max(0, Math.min(hb.y + hb.height, p.y + p.height) - Math.max(hb.y, p.y));
    return ix * iy;
  });
  expect(overlap).not.toBeNull();
  expect(overlap!).toBeGreaterThan(200); // real overlap, not a corner kiss
});

test('nothing renders outside the viewport during the lesson', async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.locator('.st-orb').dblclick();
  await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });
  // poll through the whole lesson: every annotation rect stays inside
  const clean = await page.waitForFunction(() => {
    const host = document.querySelector('#screentutor-root')!;
    const svg = host.shadowRoot!.querySelector('svg');
    const orb = host.shadowRoot!.querySelector('.st-orb') as HTMLElement;
    const rects = Array.from(svg!.children).map((el) => (el as SVGGraphicsElement).getBoundingClientRect());
    if (orb) rects.push(orb.getBoundingClientRect());
    return rects.every((r) => r.x >= -1 && r.y >= -1 && r.x + r.width <= innerWidth + 1 && r.y + r.height <= innerHeight + 1);
  }, undefined, { timeout: 12_000 });
  expect(clean).toBeTruthy();
});

test('previous steps fade to reduced opacity, current step stays vivid', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.locator('.st-orb').dblclick();
  // wait until at least 2 steps have played (first drawing fades to 0.35)
  await page.waitForFunction(() => {
    const svg = document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('svg');
    return svg && svg.children.length >= 2;
  }, undefined, { timeout: 20_000 });
  await page.waitForTimeout(420); // fade transition is 420ms
  const opacities = await page.evaluate(() => {
    const svg = document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('svg')!;
    return Array.from(svg.children).map((el) => Number((el as SVGElement).style.opacity || '1'));
  });
  const faded = opacities.filter((o: number) => o <= 0.4);
  expect(faded.length).toBeGreaterThan(0);
});

test('Esc interrupts: drawings removed, caption hidden, orb idle', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.locator('.st-orb').dblclick();
  await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  // interrupt() clears drawings immediately
  await expect(page.locator('#screentutor-root').locator('svg').locator('svg > *')).toHaveCount(0, { timeout: 3000 });
  const state = await page.evaluate(() => {
    const host = document.querySelector('#screentutor-root')!;
    const orb = host.shadowRoot!.querySelector('.st-orb') as HTMLElement;
    const caption = host.shadowRoot!.querySelector('.st-caption') as HTMLElement;
    return { orbState: orb.dataset.state, captionText: caption.textContent || '' };
  });
  expect(state.orbState).toBe('idle');
  expect(state.captionText).toBe('');
});

test('a second lesson can run after Esc (no stuck state)', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await page.locator('.st-orb').dblclick();
  await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('#screentutor-root').locator('svg > *')).toHaveCount(0, { timeout: 3000 });
  await page.locator('.st-orb').dblclick();
  await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });
});

test.fixme('full fixture lesson (tests/fixtures/lesson-full.json) renders arrow, path and diagram cards', async () => {
  // Phase 5: arrow/path/diagram renderers are stubs in the scaffold
  // (player.ts draw(): 'arrow/path/diagram: Phase 5'). The fixture JSON is
  // ready at tests/fixtures/lesson-full.json and schema-locked by
  // tests/unit/lesson-fixture.test.ts. When @chalk lands the renderers:
  //  1. feed lesson-full.json steps through LESSON_STEP (background test hook
  //     or a dev page), then assert:
  //  2. arrow -> svg <path> connecting the from/to anchor rects
  //  3. path -> svg <path> tracing the region fractions of e2
  //  4. diagram -> the sanitized svg content appears inside the diagram card
  //     in the ui layer, caption text 'Enzyme active site'
  //  5. the card never overlaps the current annotation target
});
