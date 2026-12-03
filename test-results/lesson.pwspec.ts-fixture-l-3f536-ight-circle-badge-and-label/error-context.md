# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: lesson.pwspec.ts >> fixture lesson streams and draws highlight, circle, badge and label
- Location: tests\e2e\lesson.pwspec.ts:21:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  locator('#screentutor-root').locator('svg').locator('ellipse')
Expected: 1
Received: 0
Timeout:  20000ms

Call log:
  - Expect "toHaveCount" locator('#screentutor-root').locator('svg').locator('ellipse') with timeout 20000ms
  - waiting for locator('#screentutor-root').locator('svg').locator('ellipse')
    42 × locator resolved to 0 elements
       - unexpected value "0"

```

# Test source

```ts
  1   | // Phase-1 acceptance (brief section 12): a lesson plays on a fixture page,
  2   | // annotations land on their targets, nothing leaves the viewport, Esc cleans
  3   | // everything. Driven through the REAL pipe: orb double-click -> ASK ->
  4   | // background fixture stream -> LESSON_STEP broadcasts -> player draws.
  5   | // The background's Phase-0 fixture uses circle/highlight/badge/label via
  6   | // textMatch — those assertions are LIVE. arrow/path/diagram renderers are
  7   | // Phase 5 and stay test.fixme until @chalk lands them.
  8   | import { test, expect } from './helpers/extension';
  9   | import { launchWithExtension, overlay } from './helpers/extension';
  10  | 
  11  | let context: any, extId = '';
  12  | 
  13  | test.beforeAll(async () => {
  14  |   ({ context, extId } = await launchWithExtension());
  15  | });
  16  | 
  17  | test.afterAll(async () => {
  18  |   if (context) await context.close();
  19  | });
  20  | 
  21  | test('fixture lesson streams and draws highlight, circle, badge and label', async () => {
  22  |   const page = await context.newPage();
  23  |   await page.goto('/article.html');
  24  |   await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  25  |   const orb = page.locator('.st-orb');
  26  |   await expect(orb).toBeVisible();
  27  |   await orb.dblclick(); // ASK -> background fixture lesson
  28  | 
  29  |   const svg = page.locator('#screentutor-root').locator('svg');
  30  |   // circle -> <ellipse>, highlight -> <rect fill=rgba(...)>, badge/label -> <text>
> 31  |   await expect(svg.locator('ellipse')).toHaveCount(1, { timeout: 20_000 });
      |                                        ^ Error: expect(locator).toHaveCount(expected) failed
  32  |   await expect(svg.locator('rect[fill^="rgba(120, 90, 255"]')).toHaveCount(1);
  33  |   await expect(svg.locator('text')).toHaveCount(2); // badge "1" + label "key idea"
  34  |   await expect(svg.locator('text', { hasText: '1' })).toHaveCount(1);
  35  |   await expect(svg.locator('text', { hasText: 'key idea' })).toHaveCount(1);
  36  | });
  37  | 
  38  | test('annotation rects overlap their target rects within tolerance', async () => {
  39  |   const page = await context.newPage();
  40  |   await page.goto('/article.html');
  41  |   await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  42  |   await page.locator('.st-orb').dblclick();
  43  |   await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });
  44  | 
  45  |   // the circle's center must sit inside its target heading's rect (±24px tol)
  46  |   const inside = await page.evaluate(() => {
  47  |     const host = document.querySelector('#screentutor-root')!;
  48  |     const ellipse = host.shadowRoot!.querySelector('ellipse') as SVGGElement;
  49  |     const eb = ellipse.getBoundingClientRect();
  50  |     const target = Array.from(document.querySelectorAll('h1, p'))
  51  |       .find((el) => el.textContent?.toLowerCase().includes('halogenation'))!
  52  |       .getBoundingClientRect();
  53  |     const cx = eb.x + eb.width / 2, cy = eb.y + eb.height / 2;
  54  |     const tol = 24;
  55  |     return cx >= target.x - tol && cx <= target.x + target.width + tol
  56  |         && cy >= target.y - tol && cy <= target.y + target.height + tol;
  57  |   });
  58  |   expect(inside).toBe(true);
  59  | 
  60  |   // the highlight rect must intersect the paragraph containing "enzyme"
  61  |   const overlap = await page.evaluate(() => {
  62  |     const host = document.querySelector('#screentutor-root')!;
  63  |     const hl = host.shadowRoot!.querySelector('rect[fill^="rgba(120, 90, 255"]') as SVGRectElement;
  64  |     if (!hl) return null;
  65  |     const hb = hl.getBoundingClientRect();
  66  |     const p = Array.from(document.querySelectorAll('p'))
  67  |       .find((el) => el.textContent?.toLowerCase().includes('enzyme'))!
  68  |       .getBoundingClientRect();
  69  |     const ix = Math.max(0, Math.min(hb.x + hb.width, p.x + p.width) - Math.max(hb.x, p.x));
  70  |     const iy = Math.max(0, Math.min(hb.y + hb.height, p.y + p.height) - Math.max(hb.y, p.y));
  71  |     return ix * iy;
  72  |   });
  73  |   expect(overlap).not.toBeNull();
  74  |   expect(overlap!).toBeGreaterThan(200); // real overlap, not a corner kiss
  75  | });
  76  | 
  77  | test('nothing renders outside the viewport during the lesson', async () => {
  78  |   const page = await context.newPage();
  79  |   await page.setViewportSize({ width: 1000, height: 640 });
  80  |   await page.goto('/article.html');
  81  |   await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  82  |   await page.locator('.st-orb').dblclick();
  83  |   await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });
  84  |   // poll through the whole lesson: every annotation rect stays inside
  85  |   const clean = await page.waitForFunction(() => {
  86  |     const host = document.querySelector('#screentutor-root')!;
  87  |     const svg = host.shadowRoot!.querySelector('svg');
  88  |     const orb = host.shadowRoot!.querySelector('.st-orb') as HTMLElement;
  89  |     const rects = Array.from(svg!.children).map((el) => (el as SVGGraphicsElement).getBoundingClientRect());
  90  |     if (orb) rects.push(orb.getBoundingClientRect());
  91  |     return rects.every((r) => r.x >= -1 && r.y >= -1 && r.x + r.width <= innerWidth + 1 && r.y + r.height <= innerHeight + 1);
  92  |   }, undefined, { timeout: 12_000 });
  93  |   expect(clean).toBeTruthy();
  94  | });
  95  | 
  96  | test('previous steps fade to reduced opacity, current step stays vivid', async () => {
  97  |   const page = await context.newPage();
  98  |   await page.goto('/article.html');
  99  |   await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  100 |   await page.locator('.st-orb').dblclick();
  101 |   // wait until at least 2 steps have played (first drawing fades to 0.35)
  102 |   await page.waitForFunction(() => {
  103 |     const svg = document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('svg');
  104 |     return svg && svg.children.length >= 2;
  105 |   }, undefined, { timeout: 20_000 });
  106 |   await page.waitForTimeout(420); // fade transition is 420ms
  107 |   const opacities = await page.evaluate(() => {
  108 |     const svg = document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('svg')!;
  109 |     return Array.from(svg.children).map((el) => Number((el as SVGElement).style.opacity || '1'));
  110 |   });
  111 |   const faded = opacities.filter((o: number) => o <= 0.4);
  112 |   expect(faded.length).toBeGreaterThan(0);
  113 | });
  114 | 
  115 | test('Esc interrupts: drawings removed, caption hidden, orb idle', async () => {
  116 |   const page = await context.newPage();
  117 |   await page.goto('/article.html');
  118 |   await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  119 |   await page.locator('.st-orb').dblclick();
  120 |   await expect(page.locator('#screentutor-root').locator('svg ellipse')).toHaveCount(1, { timeout: 20_000 });
  121 |   await page.keyboard.press('Escape');
  122 |   // interrupt() clears drawings immediately
  123 |   await expect(page.locator('#screentutor-root').locator('svg').locator('svg > *')).toHaveCount(0, { timeout: 3000 });
  124 |   const state = await page.evaluate(() => {
  125 |     const host = document.querySelector('#screentutor-root')!;
  126 |     const orb = host.shadowRoot!.querySelector('.st-orb') as HTMLElement;
  127 |     const caption = host.shadowRoot!.querySelector('.st-caption') as HTMLElement;
  128 |     return { orbState: orb.dataset.state, captionText: caption.textContent || '' };
  129 |   });
  130 |   expect(state.orbState).toBe('idle');
  131 |   expect(state.captionText).toBe('');
```