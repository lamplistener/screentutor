import { launchWithExtension } from './e2e/helpers/extension.ts';
import { writeFileSync } from 'node:fs';
const out = [];
const log = (s) => { out.push(s); writeFileSync('C:/Users/HP/AppData/Local/hermes/profiles/orchestrator/cache/scratch/probe_circle.log', out.join('\n')); };
const { context } = await launchWithExtension();
const page = await context.newPage();
page.on('console', (m) => log('console: ' + m.text().slice(0, 150)));
page.on('pageerror', (e) => log('PAGEERROR: ' + String(e).slice(0, 200)));
await page.goto('http://127.0.0.1:8899/article.html');
await page.waitForSelector('#screentutor-root', { state: 'attached', timeout: 10_000 });
log('mounted');
await page.evaluate(() => window.dispatchEvent(new Event('screentutor:fixture')));
log('fixture dispatched');
for (let i = 0; i < 10; i++) {
  await page.waitForTimeout(3000);
  const st = await page.evaluate(() => {
    const host = document.getElementById('screentutor-root');
    const svg = host.shadowRoot.querySelector('svg');
    const kids = [...svg.children].map(c => c.tagName.toLowerCase() + (c.tagName === 'g' ? '[' + [...c.children].map(g => g.tagName.toLowerCase()).join('') + ']' : ''));
    const cap = host.shadowRoot.querySelector('.st-caption');
    return { strokes: svg.childElementCount, kids: kids.slice(0, 8), cap: cap && cap.style.display !== 'none' ? cap.textContent.slice(0, 40) : null, orb: host.shadowRoot.querySelector('.st-orb')?.dataset?.state };
  });
  log('t+' + ((i + 1) * 3) + 's: ' + JSON.stringify(st));
}
console.log(out.join('\n'));
await context.close();
process.exit(0);
