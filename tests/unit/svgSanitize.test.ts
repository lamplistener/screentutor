// SVG sanitizer — section 9 (diagram safety): the diagram card renders
// model-produced SVG inside the Shadow DOM. The sanitizer runs BEFORE
// insertion and allows ONLY:
//   svg, g, path, circle, ellipse, rect, line, polyline, polygon,
//   text, tspan, defs, linearGradient, stop
// and strips: <script>, <foreignObject>, event-handler attributes
// (on*), href / xlink:href, and style attributes containing url().
// Never innerHTML with unsanitized strings (section 14).
//
// CONTRACT under test (pure string -> string, DOM-free so it runs in Node):
//   sanitizeSvg(svg: string): string
// Implementation path assumption: extension/src/shared/sanitize.ts (next to
// schema.ts — both are shared, spec'd pure functions). If @chalk lands it
// elsewhere, the tech lead adjusts the import line here.
import { describe, it, expect } from 'vitest';

let sanitize: typeof import('../../extension/src/shared/sanitize') | null = null;
try {
  sanitize = await import('../../extension/src/shared/sanitize');
} catch {
  // sanitize.ts not implemented yet — expected with the Phase-5 diagram card.
}

const suite = sanitize ? describe : describe.skip;
const clean = (svg: string) => sanitize!.sanitizeSvg(svg);

suite('sanitizeSvg (section 9 — diagram SVG allow-list)', () => {
  it('keeps a clean diagram untouched', () => {
    const svg = '<svg viewBox="0 0 320 220"><rect x="10" y="10" width="60" height="30" fill="#5b3fd1"/><circle cx="150" cy="50" r="12"/></svg>';
    expect(clean(svg)).toBe(svg);
  });
  it('strips <script> elements and their content', () => {
    const out = clean('<svg><script>alert(1)</script><circle r="5"/></svg>');
    expect(out).not.toMatch(/script/i);
    expect(out).not.toMatch(/alert/);
    expect(out).toMatch(/<circle/);
  });
  it('strips <foreignObject> (HTML smuggling into SVG)', () => {
    const out = clean('<svg><foreignObject><body><p>pwn</p></body></foreignObject><rect/></svg>');
    expect(out).not.toMatch(/foreignObject/i);
    expect(out).not.toMatch(/pwn/);
    expect(out).toMatch(/<rect/);
  });
  it('strips event-handler attributes from any element, any case', () => {
    const out = clean('<svg><rect onclick="alert(1)" OnError="x" onmouseover="y" fill="#fff"/></svg>');
    expect(out).not.toMatch(/onclick/i);
    expect(out).not.toMatch(/onerror/i);
    expect(out).not.toMatch(/onmouseover/i);
    expect(out).toMatch(/<rect/);
  });
  it('strips href and xlink:href (link + use-based exfiltration)', () => {
    const out = clean('<svg><a href="https://evil.example"><text>hi</text></a><use xlink:href="#x"/><image href="https://evil/x.png"/></svg>');
    expect(out).not.toMatch(/href/i);
    expect(out).toMatch(/<text/);
  });
  it('strips style attributes containing url() but keeps plain paint styles', () => {
    const evil = clean('<svg><rect style="fill:url(https://evil/track.svg)" width="4" height="4"/></svg>');
    expect(evil).not.toMatch(/url\s*\(/i);
    const ok = clean('<svg><rect style="fill:red;stroke:#5b3fd1" width="4" height="4"/></svg>');
    expect(ok).toMatch(/fill:\s*red/);
  });
  it('strips script content even when nested inside allowed elements', () => {
    const out = clean('<svg><defs><g><script>fetch("//evil")</script><path d="M0 0"/></g></defs></svg>');
    expect(out).not.toMatch(/script/i);
    expect(out).not.toMatch(/fetch/);
    expect(out).toMatch(/<path/);
  });
  it('preserves all allow-listed tags and their paint attributes', () => {
    const svg = [
      '<svg viewBox="0 0 320 220">',
      '<defs><linearGradient id="g"><stop offset="0" stop-color="#5b3fd1"/></linearGradient></defs>',
      '<g><path d="M10 10 L90 90" fill="none" stroke="#5b3fd1"/>',
      '<ellipse cx="50" cy="50" rx="20" ry="10"/>',
      '<rect width="10" height="10"/><line x1="0" y1="0" x2="1" y2="1"/>',
      '<polyline points="0,0 1,1"/><polygon points="0,0 2,2 0,2"/>',
      '<text><tspan>hi</tspan></text></g></svg>'
    ].join('');
    const out = clean(svg);
    for (const tag of ['svg', 'defs', 'linearGradient', 'stop', 'g', 'path', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'text', 'tspan']) {
      expect(out).toMatch(new RegExp('<' + tag));
    }
    expect(out).toMatch(/viewBox="0 0 320 220"/);
    expect(out).toMatch(/stop-color/);
  });
  it('neutralizes mixed-case / malformed attempts (<SCRipt>, </script >)', () => {
    const out = clean('<svg><SCRipt>x</SCRipt><circle r="3"/></svg>');
    expect(out).not.toMatch(/script/i);
  });
  it('returns a string (never throws) for garbage input', () => {
    expect(typeof clean('not svg at all <<<>>>')).toBe('string');
    expect(typeof clean('')).toBe('string');
  });
});
