// Renderer shared helpers: roughjs on the SVG layer, draw-on animation via
// stroke-dashoffset (section 11), white halo for legibility (section 13),
// reduced-motion handling. Renderers never throw — the player also guards.
import rough from 'roughjs';
import type { RoughSVG } from 'roughjs/bin/svg';
import type { Rect, Viewport } from '../../layout';

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const BADGE_FILL = '#3a5bf0';
export const BADGE_STROKE = '#2743b8';

/** Options-configurable rendering settings (INTEGRATION.md #3: read
 * inkColor/fadeOpacity from chrome.storage). Ink + highlight default per the
 * brief; the fade floor is the previous-steps opacity (section 11). */
export const renderSettings = {
  ink: '#5b3fd1',
  highlight: 'rgba(120, 90, 255, 0.25)',
  fadeOld: '0.35'
};

export interface RenderSettingsInput {
  inkColor?: string;
  fadeOpacity?: number;
}

export function applyRenderSettings(input: RenderSettingsInput): void {
  try {
    if (typeof input.inkColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(input.inkColor.trim())) {
      renderSettings.ink = input.inkColor.trim();
    }
    if (typeof input.fadeOpacity === 'number' && input.fadeOpacity >= 0 && input.fadeOpacity <= 1) {
      renderSettings.fadeOld = String(input.fadeOpacity);
    }
  } catch {
    /* settings are best-effort */
  }
}

export interface RenderCtx {
  svg: SVGSVGElement;
  ui: HTMLElement;
  viewport: Viewport;
}

export const REDUCED_MOTION =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** One RoughSVG per layer, cached; shapes get deterministic seeds so re-renders
 * (Phase 2 re-render loop) produce the SAME hand-drawn jitter. */
const roughCache = new WeakMap<SVGSVGElement, RoughSVG>();
export function roughFor(layer: SVGSVGElement): RoughSVG {
  let rc = roughCache.get(layer);
  if (!rc) {
    rc = rough.svg(layer, { options: { seed: 7 } });
    roughCache.set(layer, rc);
  }
  return rc;
}

export interface DrawOptions {
  seed?: number;
  strokeWidth?: number;
}

/** Append a roughjs-generated path group and animate stroke draw-on
 * (stroke-dashoffset from full length to 0 over 400-700ms, section 11). */
export function strokeGroup(
  ctx: RenderCtx,
  draw: (rc: RoughSVG, group: SVGGElement) => void,
  opts: { duration?: number; staggerPaths?: boolean } = {}
): SVGGElement {
  const g = svgEl('g', { 'data-st': 'ink' });
  ctx.svg.appendChild(g);
  draw(roughFor(ctx.svg), g);
  const duration = REDUCED_MOTION ? 0 : opts.duration ?? 520;
  const paths = g.querySelectorAll('path');
  let i = 0;
  paths.forEach((p) => {
    const path = p as SVGPathElement;
    let len = 0;
    try {
      len = path.getTotalLength();
    } catch {
      len = 0;
    }
    if (len > 0 && duration > 0) {
      const stagger = opts.staggerPaths ? i * 90 : 0;
      path.style.strokeDasharray = `${len}`;
      path.style.strokeDashoffset = `${len}`;
      path.style.transition = `stroke-dashoffset ${duration}ms ease ${stagger}ms`;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          path.style.strokeDashoffset = '0';
        });
      });
    }
    i++;
  });
  return g;
}

/** Fade-in for fills and text (highlights, badges, labels). */
export function fadeGroup(
  ctx: RenderCtx,
  build: (group: SVGGElement) => void,
  ms = 260
): SVGGElement {
  const g = svgEl('g', { 'data-st': 'ink' });
  ctx.svg.appendChild(g);
  build(g);
  g.style.opacity = REDUCED_MOTION ? '1' : '0';
  if (!REDUCED_MOTION) {
    g.style.transition = `opacity ${ms}ms ease`;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        g.style.opacity = '1';
      });
    });
  }
  return g;
}

/** White halo filter so ink stays legible on dark pages (section 13). */
export function ensureHaloFilter(layer: SVGSVGElement): string {
  const id = 'st-halo';
  if (layer.querySelector(`#${id}`)) return id;
  const defs = svgEl('defs');
  const filter = svgEl('filter', {
    id,
    x: '-20%',
    y: '-20%',
    width: '140%',
    height: '140%'
  });
  filter.innerHTML =
    '<feDropShadow dx="0" dy="0" stdDeviation="1.4" flood-color="#ffffff" flood-opacity="0.85"></feDropShadow>';
  defs.appendChild(filter);
  layer.insertBefore(defs, layer.firstChild);
  return id;
}

export function devLog(...args: unknown[]): void {
  const debug =
    typeof window !== 'undefined' &&
    window.location &&
    window.location.search.includes('screentutor-debug');
  if (debug) console.info('[screentutor]', ...args);
}

/** Union of already-resolved rects, or null when the anchor resolved to
 * nothing (the caller drops the action silently). */
export function oneRect(rects: Rect[] | null): Rect | null {
  if (!rects || rects.length === 0) return null;
  if (rects.length === 1) return rects[0];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
