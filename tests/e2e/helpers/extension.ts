// Launch helper: Chromium with the BUILT extension (dist/) loaded unpacked.
// Rebuild first: npm run build  (the specs assert against dist/, not src/).
import { chromium, test, expect, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DIST = resolve(HERE, '..', '..', '..', 'dist');

export async function launchWithExtension() {
  const manifest = join(DIST, 'manifest.json');
  if (!existsSync(manifest)) {
    throw new Error(`dist/manifest.json missing at ${manifest} — run \`npm run build\` first (cwd-insensitive: DIST=${DIST})`);
  }
  const context = await chromium.launchPersistentContext('', {
    headless: false, // MV3 service worker + hotkey need a real window (xvfb on CI)
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`
    ]
  });
  // crxjs builds the SW as service-worker-loader.js — the URL does NOT contain
  // 'background', and with --disable-extensions-except ANY service worker in
  // this context is ours.
  let extId = '';
  const sws = context.serviceWorkers();
  if (sws.length) extId = new URL(sws[0].url()).host;
  if (!extId) {
    const sw = await context.waitForEvent('serviceworker', { timeout: 10_000 }).catch(() => null);
    if (sw) extId = new URL(sw.url()).host;
  }
  if (!extId) throw new Error('ScreenTutor service worker never appeared — extension failed to load');
  return { context, extId };
}

// Open the popup page as a BACKGROUND tab and send an ASK through the real
// extension pipe (background fixture stream -> LESSON_STEP broadcasts).
export async function askFromPopup(context: any, extId: string, question: string) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/src/popup/index.html`);
  await popup.fill('#q', question).catch(async () => {
    // fall back to the protocol directly if the popup markup differs
    await popup.evaluate((q: string) => chrome.runtime.sendMessage({ type: 'ASK', question: q }), question);
  });
  await popup.getByRole('button', { name: /ask/i }).click().catch(async () => {
    await popup.evaluate((q: string) => chrome.runtime.sendMessage({ type: 'ASK', question: q }), question);
  });
  return popup;
}

// Mirror chrome.commands 'toggle-orb' (background: postTab(tabId,
// {type:'TOGGLE_ORB'})). CDP-synthesized key events do NOT reach Chrome's
// command system (browser-level shortcuts ignore injected input), so E2E
// dispatches the exact message the command handler posts, from an extension
// page with tabs.sendMessage — the same path the real hotkey takes.
export async function sendToggleOrb(context: any, extId: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extId}/src/popup/index.html`);
  // The manifest deliberately has NO "tabs" permission (install-warning
  // hygiene), so url-filtered tabs.query is unavailable. Identify our own
  // extension-page tab and message every OTHER tab: tabs with the ScreenTutor
  // content script receive TOGGLE_ORB; the rest throw "no receiver" and are
  // skipped. In the E2E profile exactly one fixture tab is open.
  await page.evaluate(async () => {
    const me = await chrome.tabs.getCurrent();
    const tabs = await chrome.tabs.query({});
    const results = await Promise.allSettled(
      tabs.filter((t) => t.id && t.id !== me?.id)
          .map((t) => chrome.tabs.sendMessage(t.id!, { type: 'TOGGLE_ORB' }))
    );
    const delivered = results.filter((r) => r.status === 'fulfilled').length;
    if (delivered === 0) throw new Error('TOGGLE_ORB reached no content script (fixture tab missing?)');
  });
  await page.close();
}

// The overlay lives in an open shadow root under #screentutor-root.
export function overlay(page: Page) {
  return page.evaluate(() => {
    const host = document.querySelector('#screentutor-root') as HTMLElement | null;
    if (!host || !host.shadowRoot) return null;
    const svg = host.shadowRoot.querySelector('svg');
    const orb = host.shadowRoot.querySelector('.st-orb') as HTMLElement | null;
    return {
      hasHost: true,
      orbRect: orb ? orb.getBoundingClientRect().toJSON() : null,
      svgChildren: svg ? svg.children.length : 0,
      annotations: svg ? Array.from(svg.children).map((el) => {
        const r = (el as SVGGraphicsElement).getBoundingClientRect().toJSON();
        return { tag: el.tagName.toLowerCase(), x: r.x, y: r.y, w: r.width, h: r.height };
      }) : []
    };
  });
}

export { expect, test };
