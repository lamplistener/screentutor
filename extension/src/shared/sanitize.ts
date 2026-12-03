// SVG sanitizer (section 9, diagram safety): PURE string -> string, DOM-free
// so it runs in Node (tests/unit/svgSanitize.test.ts) and in the content
// script. Allows ONLY the drawing primitives; strips <script>,
// <foreignObject>, event-handler attributes (on*, any case), href /
// xlink:href, and style attributes containing url(). Never throws; garbage
// input comes back as a string. The diagram renderer additionally enforces the
// allow-list at insertion time (belt and suspenders).

const ALLOWED_TAGS = new Set([
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline',
  'polygon', 'text', 'tspan', 'defs', 'lineargradient', 'radialgradient', 'stop'
]);

function stripDangerousBlocks(svg: string): string {
  let out = svg;
  // <script>/<foreignObject> blocks with their content, any case, tolerant of
  // whitespace in the closing tag (</script >) and repeated applications
  for (let i = 0; i < 3; i++) {
    const next = out
      .replace(/<script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
      .replace(/<script\b[^>]*\/?>/gi, '')
      .replace(/<foreignobject\b[^>]*>[\s\S]*?<\s*\/\s*foreignobject\s*>/gi, '')
      .replace(/<foreignobject\b[^>]*\/?>/gi, '');
    if (next === out) break;
    out = next;
  }
  return out;
}

function stripDangerousAttrs(svg: string): string {
  return svg
    // event handlers: onclick, OnError, onmouseover, ... (any case)
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // link + use-based exfiltration
    .replace(/\s(xlink:href|href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // style attributes carrying url() — plain paint styles are kept
    .replace(/\sstyle\s*=\s*(?:"[^"]*url\s*\([^"]*"[^>]*|'[^']*url\s*\([^']*'[^>]*|(?:"[^"]*"|'[^']*'|[^\s>]+))/gi, (match) => {
      return /url\s*\(/i.test(match) ? '' : match;
    });
}

/** Remove OPEN/CLOSE/SELF-CLOSING tags of anything not on the allow-list,
 * keeping their inner content (unwrapping — e.g. <a> around <text>). */
function unwrapUnknownTags(svg: string): string {
  const names = new Set<string>();
  for (const m of svg.matchAll(/<\/?\s*([a-zA-Z][a-zA-Z0-9_-]*)/g)) {
    const name = m[1].toLowerCase();
    if (!ALLOWED_TAGS.has(name)) names.add(m[1]);
  }
  let out = svg;
  for (const name of names) {
    const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`<\\/?\\s*${safe}(\\s[^>]*)?\\s*\\/??>`, 'gi'), '');
  }
  return out;
}

/** Sanitize a model-produced diagram SVG string. Never throws. */
export function sanitizeSvg(svg: string): string {
  if (typeof svg !== 'string') return '';
  try {
    if (svg.length > 6000) svg = svg.slice(0, 6000);
    let out = stripDangerousBlocks(svg);
    out = stripDangerousAttrs(out);
    out = unwrapUnknownTags(out);
    // a <script> fragment could have lost its closing tag and leaked content;
    // final sweep so no 'script' token survives as a tag
    out = out.replace(/<\s*\/?\s*script[^>]*>/gi, '');
    return out;
  } catch {
    return '';
  }
}
