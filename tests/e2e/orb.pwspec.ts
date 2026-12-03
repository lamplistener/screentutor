// Phase-0 acceptance (brief section 12): "load unpacked, orb appears on any
// normal site, hotkey toggles it, page CSS does not affect it."
// These run GREEN against the current scaffold.
import { test, expect } from './helpers/extension';
import { launchWithExtension, overlay, sendToggleOrb } from './helpers/extension';
let context: any, extId = '';

test.beforeAll(async () => {
  ({ context, extId } = await launchWithExtension());
});

test.afterAll(async () => {
  if (context) await context.close();
});

test('orb auto-mounts on a normal page, inside an isolated shadow root', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  const o = await overlay(page);
  expect(o).not.toBeNull();
  expect(o!.hasHost).toBe(true);
  expect(o!.orbRect).not.toBeNull();
  expect(o!.orbRect!.width).toBe(48);
  expect(o!.orbRect!.height).toBe(48);
});

test('orb is clamped inside the viewport on mount', async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 900, height: 500 });
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  const o = await overlay(page);
  const r = o!.orbRect!;
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.y).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(900);
  expect(r.y + r.height).toBeLessThanOrEqual(500);
});

test('page CSS does not affect the orb (Shadow DOM isolation)', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 }); // article.html carries hostile CSS
  const o = await overlay(page);
  expect(o!.orbRect!.width).toBe(48);
  const bg = await page.evaluate(() => {
    const orb = document.querySelector('#screentutor-root')!.shadowRoot!.querySelector('.st-orb') as HTMLElement;
    const cs = getComputedStyle(orb);
    return { bg: cs.backgroundImage, position: cs.position, border: cs.borderTopWidth };
  });
  expect(bg.bg).toContain('radial-gradient'); // hostile `button`/`div` rules did not repaint it
  expect(bg.position).toBe('fixed');
});

// The Alt+Shift+A hotkey itself is a chrome.commands route: CDP-injected key
// events cannot trigger browser-level commands, so we drive the SAME message
// the command handler posts (TOGGLE_ORB via tabs.sendMessage) and assert the
// content-side toggle behavior end-to-end.
test('TOGGLE_ORB message (hotkey route) toggles the orb off and back on', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await expect(page.locator('#screentutor-root')).toHaveCount(1);
  await sendToggleOrb(context, extId);
  await expect(page.locator('#screentutor-root')).toHaveCount(0, { timeout: 5000 });
  await sendToggleOrb(context, extId);
  await expect(page.locator('#screentutor-root')).toHaveCount(1, { timeout: 5000 });
  const o = await overlay(page);
  expect(o!.hasHost).toBe(true);
});

test('toggle-off cleanup removes the overlay host and its shadow contents', async () => {
  const page = await context.newPage();
  await page.goto('/article.html');
  await page.waitForSelector('#screentutor-root', { timeout: 10_000 });
  await expect(page.locator('#screentutor-root')).toHaveCount(1);
  await sendToggleOrb(context, extId);
  await expect(page.locator('#screentutor-root')).toHaveCount(0);
  const leftover = await page.evaluate(() => ({
    hosts: document.querySelectorAll('#screentutor-root').length,
    keyframes: Array.from(document.querySelectorAll('style')).filter((s) => s.textContent?.includes('st-bounce')).length
  }));
  expect(leftover.hosts).toBe(0);
});
