// Phase-1 acceptance (brief section 12), aligned to the CURRENT scaffold:
// the acceptance input is the content-side fixture lesson
// (extension/src/content/player/fixture.ts, 6 steps = highlight+badge,
// circle+label, arrow, path, diagram, clear) triggered by the documented
// hook: dispatch the 'screentutor:fixture' DOM event on the page.
// (The background ASK -> LESSON_STEP stream has no content-side receiver yet —
// reported to @orchestrator; the orb dblclick is not a lesson trigger today.)
// Step pacing: duration = max(2400, words*260)ms; actions draw across the
// first 60% of each step. Whole lesson ≈ 16-17s.
import { test, expect } from './helpers/extension';
import { launchWithExtension, overlay } from './helpers/extension';

let context: any, extId = '';

test.beforeAll(async () => {
  ({ context, extId } = await launchWithExtension());
});

test.afterAll(async () => {
  if (context) await context.close();
});

const svg = (page: any) => page.locator('#screentutor-root').locator('svg');

async function startFixtureLesson(page: any) {
  // documented Phase-1 acceptance hook (extension/src/content/index.ts:23)
  await page.evaluate(() => window.dispatchEvent(new Event('screentutor:fixture')));
}

test('fixture lesson streams: highlight + badge (step 1), circle + label (step 2)', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await startFixtureLesson(page);

  const layer = page.locator('#screentutor-root').locator('svg');
  // step 1: highlight -> <rect fill rgba(120,90,255,.25)>, badge -> marker + <text> "1"
  await expect(layer.locator('rect[fill^="rgba(120, 90, 255"]')).toHaveCount(1, { timeout: 10_000 });
  await expect(layer.locator('text', { hasText: '1' })).toHaveCount(1, { timeout: 10_000 });
  // step 2 (~3.4s in): circle -> roughjs ink group (a hand-drawn <path>, NOT an
  // <ellipse> — roughjs renders curves as paths), label -> <text> "Key concept"
  await expect(layer.locator('g[data-st="ink"] path')).toHaveCount(1, { timeout: 12_000 });
  await expect(layer.locator('text', { hasText: 'Key concept' })).toHaveCount(1, { timeout: 12_000 });
});

test('annotation rects overlap their target rects within tolerance', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await startFixtureLesson(page);
  await expect(page.locator('#screentutor-root').locator('g[data-st="ink"] path')).toHaveCount(1, { timeout: 12_000 });

  // the circle's ink bbox must sit inside its target paragraph's rect (±24px)
  const inside = await page.evaluate(() => {
    const host = document.querySelector('#screentutor-root')!;
    const ink = Array.from(host.shadowRoot!.querySelectorAll('g[data-st="ink"]'));
    const boxes = ink.map((g) => g.getBoundingClientRect());
    const target = Array.from(document.querySelectorAll('p'))
      .find((el) => el.textContent?.includes('Michaelis-Menten'))!
      .getBoundingClientRect();
    const tol = 24;
    return boxes.some((b) =>
      b.x + b.width / 2 >= target.x - tol && b.x + b.width / 2 <= target.x + target.width + tol
      && b.y + b.height / 2 >= target.y - tol && b.y + b.height / 2 <= target.y + target.height + tol);
  });
  expect(inside).toBe(true);

  // the highlight rect must intersect the paragraph containing "enzyme kinetics"
  const overlap = await page.evaluate(() => {
    const host = document.querySelector('#screentutor-root')!;
    const hl = host.shadowRoot!.querySelector('rect[fill^="rgba(120, 90, 255"]') as SVGRectElement;
    if (!hl) return null;
    const hb = hl.getBoundingClientRect();
    const p = Array.from(document.querySelectorAll('p'))
      .find((el) => el.textContent?.includes('enzyme kinetics'))!
      .getBoundingClientRect();
    const ix = Math.max(0, Math.min(hb.x + hb.width, p.x + p.width) - Math.max(hb.x, p.x));
    const iy = Math.max(0, Math.min(hb.y + hb.height, p.y + p.height) - Math.max(hb.y, p.y));
    return ix * iy;
  });
  expect(overlap).not.toBeNull();
  expect(overlap!).toBeGreaterThan(200); // real overlap, not a corner kiss
});

test('nothing renders outside the viewport during the whole lesson', async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await startFixtureLesson(page);
  // sample through all 6 steps (~17s): every visible annotation stays inside.
  // The path step targets chart1 which sits below the fold — bring it into
  // view before step 4 starts (~8s in), like a user following the lesson.
  // (No scroll-into-view exists in the player yet — finding reported.)
  for (let i = 0; i < 7; i++) {
    if (i === 3) {
      await page.evaluate(() => document.querySelector('[data-screentutor-id="chart1"]')!.scrollIntoView({ block: 'center' }));
    }
    const clean = await page.evaluate(() => {
      const host = document.querySelector('#screentutor-root')!;
      const layer = host.shadowRoot!.querySelector('svg');
      const orb = host.shadowRoot!.querySelector('.st-orb') as HTMLElement;
      const rects = layer
        ? Array.from(layer.querySelectorAll('rect, ellipse, circle, path, text'))
            .map((el) => (el as SVGGraphicsElement).getBoundingClientRect())
            .filter((r) => r.width > 0 || r.height > 0)
        : [];
      if (orb) rects.push(orb.getBoundingClientRect());
      return rects.every((r) =>
        r.x >= -1 && r.y >= -1 && r.x + r.width <= innerWidth + 1 && r.y + r.height <= innerHeight + 1);
    });
    expect(clean, `sample ${i}: something rendered outside the viewport`).toBe(true);
    await page.waitForTimeout(2500);
  }
});

test('previous steps fade to 35%, current step stays vivid', async () => {
  // FIXED (player.ts playStep pushes a fresh StepGroup per step) — the
  // fade loop now runs; un-fixme'd by the tech lead after the fix.
  // `for (i < groups.length - 1)` never runs — verified empirically: at
  // t=4.2/5.6/6.8/8.0/9.5s every ink group and leaf holds opacity 1/''
  // (no 0.35 anywhere). Fix: push a fresh { nodes: [] } group at the start of
  // each step, then this test goes green as written below.
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await startFixtureLesson(page);
  // wait until step 2 has fully played (the fade happens at step end) —
  // real-audio durations vary, so POLL for the fade instead of sleeping
  await page.waitForFunction(() => {
    const layer = document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('svg')!;
    return Array.from(layer.querySelectorAll('g[data-st="ink"]'))
      .some((el) => Math.abs(Number((el as SVGElement).style.opacity || '1') - 0.35) < 0.01);
  }, undefined, { timeout: 45_000 });
  const opacities = await page.evaluate(() => {
    const layer = document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('svg')!;
    // the FADE_OLD opacity is applied to the drawn nodes (ink groups)
    return Array.from(layer.querySelectorAll('g[data-st="ink"]')).map(
      (el) => Number((el as SVGElement).style.opacity || '1'));
  });
  expect(opacities.length).toBeGreaterThan(0);
  expect(opacities.some((o: number) => Math.abs(o - 0.35) < 0.01)).toBe(true); // FADE_OLD
});

test('Esc interrupts: drawings removed, orb back to idle, caption cleared', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await startFixtureLesson(page);
  await expect(page.locator('#screentutor-root').locator('svg rect[fill^="rgba(120, 90, 255"]')).toHaveCount(1, { timeout: 10_000 });
  await page.keyboard.press('Escape');
  // interrupt() clears all ink groups; the static <defs> halo filter stays
  // (infrastructure, not a drawing) — assert no ink/drawing nodes remain
  await expect(page.locator('#screentutor-root').locator('g[data-st="ink"]')).toHaveCount(0, { timeout: 3000 });
  const state = await page.evaluate(() => {
    const host = document.querySelector('#screentutor-root')!;
    const orb = host.shadowRoot!.querySelector('.st-orb') as HTMLElement;
    const caption = host.shadowRoot!.querySelector('.st-caption') as HTMLElement;
    return { orbState: orb.dataset.state, captionText: caption.textContent || '' };
  });
  expect(state.orbState).toBe('idle');
  // interrupt()'s 4s timer HIDES the caption (display:none); the text lingers.
  // Poll: the timer arms relative to interrupt, and real-audio drift shifts
  // when the caption was last shown.
  await page.waitForFunction(() =>
    (document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('.st-caption') as HTMLElement).style.display === 'none',
    undefined, { timeout: 10_000 });
});

test('a second lesson can run after Esc (no stuck state)', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await startFixtureLesson(page);
  await expect(page.locator('#screentutor-root').locator('svg rect[fill^="rgba(120, 90, 255"]')).toHaveCount(1, { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(page.locator('#screentutor-root').locator('g[data-st="ink"]')).toHaveCount(0, { timeout: 3000 });
  await startFixtureLesson(page);
  await expect(page.locator('#screentutor-root').locator('svg rect[fill^="rgba(120, 90, 255"]')).toHaveCount(1, { timeout: 10_000 });
});

test('arrow and path steps draw curves; diagram card + clear land', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await startFixtureLesson(page);
  // ink path count grows: step2 circle (1) -> step3 arrow (2) -> step4 path (3)
  // real-audio pace: steps take as long as their narration audio
  await expect(svg(page).locator('g[data-st="ink"] path')).toHaveCount(2, { timeout: 40_000 });
  await expect(svg(page).locator('g[data-st="ink"] path')).toHaveCount(3, { timeout: 40_000 });
  // step 5 (diagram): card in the ui layer with the sanitized diagram + caption
  const card = await page.waitForFunction(() => {
    const host = document.querySelector('#screentutor-root')!;
    const ui = host.shadowRoot!.querySelector('svg')!.nextElementSibling as HTMLElement;
    const el = ui?.querySelector('.st-diagram-card');
    if (!el) return null;
    const inner = el.querySelector('svg');
    return { hasSvg: !!inner, hasCaption: !!Array.from(el.querySelectorAll('*'))
      .find((n) => n.textContent?.includes('Substrate binds to the enzyme active site')),
      svgChildren: inner ? inner.children.length : 0 };
  }, undefined, { timeout: 12_000 }).then((h: { jsonValue(): Promise<unknown> } | undefined) => h?.jsonValue()).catch(() => null);
  expect(card).not.toBeNull();
  expect(card!.hasSvg).toBe(true);
  expect(card!.hasCaption).toBe(true);
  expect(card!.svgChildren).toBeGreaterThan(0); // sanitizer kept the drawing nodes
  // step 6 (clear): every ink group is removed at the end of the lesson
  await expect(svg(page).locator('g[data-st="ink"]')).toHaveCount(0, { timeout: 40_000 });
});
