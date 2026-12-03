import { launchWithExtension } from './e2e/helpers/extension.ts';
import { readFileSync, writeFileSync } from 'node:fs';
const out = [];
const log = (s) => { out.push(s); writeFileSync('C:/Users/HP/AppData/Local/hermes/profiles/orchestrator/cache/scratch/ls_spec_probe.log', out.join('\n')); };
const { context } = await launchWithExtension();
const page = await context.newPage();
page.on('console', (m) => log('console: ' + m.text().slice(0, 150)));
page.on('pageerror', (e) => log('PAGEERROR: ' + String(e).slice(0, 200)));
await page.goto('http://127.0.0.1:8899/layout-shift.html');
await page.waitForSelector('#screentutor-root', { state: 'attached', timeout: 10_000 });
log('overlay mounted');
await page.evaluate(() => window.dispatchEvent(new Event('screentutor:fixture')));
log('fixture dispatched');
for (let i = 0; i < 12; i++) {
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => {
    const host = document.getElementById('screentutor-root');
    const svg = host.shadowRoot.querySelector('svg');
    const kids = svg ? [...svg.children].map(c => c.tagName) : [];
    const target = document.getElementById('target')?.getBoundingClientRect();
    return { strokes: svg ? svg.childElementCount : 0, kids: [...new Set(kids)], target: target ? [Math.round(target.x), Math.round(target.y), Math.round(target.width), Math.round(target.height)] : null, cap: host.shadowRoot.querySelector('.st-caption')?.textContent?.slice(0, 40) || null };
  });
  log('t+' + ((i + 1) * 2.5) + 's: ' + JSON.stringify(st));
}
console.log(out.join('\n'));
await context.close();
process.exit(0);
