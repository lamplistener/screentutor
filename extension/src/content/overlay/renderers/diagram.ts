// diagram renderer: a sanitized LLM-supplied SVG in a semi-transparent card
// (section 9 safety + section 8.6 placement). Sanitization goes through
// shared/sanitize.ts (pure, tested); the DOM allow-list below is the second
// gate at insertion time. The card is a DOM node in the UI layer, tracked by
// the player like any annotation.
import { placeDiagramCard, type Rect } from '../../layout';
import { sanitizeSvg } from '../../../shared/sanitize';
import { REDUCED_MOTION, type RenderCtx } from './common';

// section 9 allow-list: only drawing primitives survive at insertion
const ALLOWED_TAGS = new Set([
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline',
  'polygon', 'text', 'tspan', 'defs', 'linearGradient', 'radialGradient', 'stop'
]);
const ALLOWED_ATTRS = new Set([
  'viewBox', 'xmlns', 'x', 'y', 'width', 'height', 'd', 'cx', 'cy', 'r', 'rx', 'ry',
  'x1', 'x2', 'y1', 'y2', 'points', 'transform', 'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-opacity', 'stroke-linecap',
  'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight',
  'text-anchor', 'gradientUnits', 'gradientTransform', 'offset', 'stop-color',
  'stop-opacity', 'preserveAspectRatio', 'version'
]);

/** Second gate at insertion time: build the DOM tree from the sanitized
 * string, dropping anything the string-level pass could not normalize. */
function buildCleanSvg(svgString: string): SVGSVGElement | null {
  const sanitized = sanitizeSvg(svgString);
  if (!sanitized.trim()) return null;
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(sanitized, 'image/svg+xml');
  } catch {
    return null;
  }
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg' || root.querySelector('parsererror')) return null;
  const clean = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  copyAttrs(root, clean, true);
  if (!clean.getAttribute('viewBox')) clean.setAttribute('viewBox', '0 0 320 220');
  sanitizeInto(root, clean);
  return clean;
}

function copyAttrs(from: Element, to: Element, isRoot: boolean): void {
  for (const attr of Array.from(from.attributes)) {
    const name = attr.name.toLowerCase();
    const value = attr.value;
    if (name.startsWith('on')) continue; // event handlers: gone
    if (name === 'href' || name === 'xlink:href') continue; // references: gone
    if (name === 'style' && /url\s*\(/i.test(value)) continue; // css url(): gone
    if (isRoot && name === 'id') continue;
    if (!ALLOWED_ATTRS.has(name) && !name.startsWith('data-')) continue;
    to.setAttribute(attr.name, value);
  }
}

function sanitizeInto(source: Element, target: Element): void {
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (child.nodeValue && child.nodeValue.trim()) {
        target.appendChild(document.createTextNode(child.nodeValue));
      }
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName;
    if (!ALLOWED_TAGS.has(tag)) continue; // unknown/script/foreignObject: dropped
    const clean = document.createElementNS('http://www.w3.org/2000/svg', tag);
    copyAttrs(el, clean, false);
    sanitizeInto(el, clean);
    target.appendChild(clean);
  }
}

export interface DiagramResult {
  card: HTMLDivElement;
  rect: Rect;
}

export function drawDiagram(
  ctx: RenderCtx,
  svgString: string,
  caption: string | undefined,
  avoid: Rect | null
): DiagramResult | null {
  const svg = buildCleanSvg(svgString);
  if (!svg) return null;
  const CARD_W = Math.min(320, ctx.viewport.w - 40);
  const CARD_H = Math.min(250, ctx.viewport.h - 40);
  const rect = placeDiagramCard({ w: CARD_W, h: CARD_H }, ctx.viewport, avoid);
  const card = document.createElement('div');
  card.className = 'st-diagram-card';
  card.style.cssText = [
    'position:fixed', `left:${Math.round(rect.x)}px`, `top:${Math.round(rect.y)}px`,
    `width:${rect.w}px`, 'padding:10px 12px', 'border-radius:14px',
    'background:rgba(16,20,40,0.82)', 'border:1px solid rgba(120,90,255,0.35)',
    'box-shadow:0 8px 28px rgba(0,0,0,0.45)', 'pointer-events:none',
    'display:flex', 'flex-direction:column', 'gap:6px', 'align-items:center'
  ].join(';');
  svg.style.cssText = 'width:100%;height:auto;max-height:' + (CARD_H - (caption ? 34 : 20)) + 'px;';
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  card.appendChild(svg);
  if (caption) {
    const cap = document.createElement('div');
    cap.style.cssText =
      "font:600 12px/1.3 'Segoe UI', Roboto, sans-serif;color:#cdd6ff;text-align:center;";
    cap.textContent = caption.slice(0, 80);
    card.appendChild(cap);
  }
  card.style.opacity = REDUCED_MOTION ? '1' : '0';
  card.style.transition = REDUCED_MOTION ? 'none' : 'opacity 320ms ease';
  ctx.ui.appendChild(card);
  if (!REDUCED_MOTION) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        card.style.opacity = '1';
      });
    });
  }
  return { card, rect };
}
