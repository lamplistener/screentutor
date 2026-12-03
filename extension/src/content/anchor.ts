// Anchor resolution (section 8.3): turns a schema Target into live viewport
// rects. Anchors store REFERENCES (element / range / region spec) and are
// recomputed on every call — pixels are never cached. Also hosts the pure
// region/grid mappings (tests/unit/anchor.region.test.ts / anchor.grid.test.ts).
import type { Target } from '../shared/schema';
import type { Rect } from './layout';
import { unionRects } from './layout';
import { normalizeText } from './pagemap/textsearch';

export interface AnchorContext {
  /** PageMap id -> live element (Phase 2). */
  getElementById?: (id: string) => Element | null;
  /** Viewport size at render time (grid fallback span). */
  viewport: { w: number; h: number };
}

/** Region mapping (section 8.2/8.3): fractional box of an element's own
 * bounding box -> viewport px. Pure; fraction inputs are pre-validated 0..1. */
export function regionToPx(
  box: [number, number, number, number],
  elementRect: Rect
): Rect {
  return {
    x: elementRect.x + box[0] * elementRect.w,
    y: elementRect.y + box[1] * elementRect.h,
    w: box[2] * elementRect.w,
    h: box[3] * elementRect.h
  };
}

/** Grid mapping (section 8.4): a screenshot-grid cell ("D4": columns A-J,
 * rows 1-10) over an element's rect -> the cell's FULL tenth as px. Without an
 * element rect (screenshot-only fallback, section 8.7) the grid spans the
 * viewport. Pure; grid strings are pre-validated by zod. */
export function gridToPx(
  grid: string,
  elementRect: Rect | null,
  viewport: { w: number; h: number }
): Rect {
  const m = /^([A-J])(10|[1-9])$/.exec(grid);
  if (!m) return { x: 0, y: 0, w: 0, h: 0 };
  const col = m[1].charCodeAt(0) - 65; // A=0 .. J=9
  const row = parseInt(m[2], 10) - 1; // 1=0 .. 10=9
  const span = elementRect || { x: 0, y: 0, w: viewport.w, h: viewport.h };
  return {
    x: span.x + col * (span.w / 10),
    y: span.y + row * (span.h / 10),
    w: span.w / 10,
    h: span.h / 10
  };
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

function isEditableField(el: Element | null): boolean {
  // never anchor into password/credential fields (section 14)
  if (!el) return false;
  const tag = el.tagName;
  const type = (el as HTMLInputElement).type;
  return tag === 'TEXTAREA' || tag === 'INPUT' || type === 'password';
}

/** Collect visible text nodes outside our overlay, in document order. */
function textNodes(root: ParentNode): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode() as Text | null;
  while (node) {
    const parent = node.parentElement;
    if (
      parent &&
      !SKIP_TAGS.has(parent.tagName) &&
      !parent.closest('#screentutor-root') &&
      !isEditableField(parent) &&
      (node.nodeValue || '').trim().length > 0
    ) {
      out.push(node);
    }
    node = walker.nextNode() as Text | null;
  }
  return out;
}

interface TextOffset {
  startNode: Text;
  startOffset: number;
  endNode: Text;
  endOffset: number;
}

/** Locate `needle` (normalized) across the concatenated normalized text of
 * `nodes`, mapping back to node-local offsets. Handles matches spanning
 * multiple text nodes. */
function locateText(nodes: Text[], needle: string): TextOffset | null {
  if (!needle) return null;
  const norm: string[] = [];
  let joined = '';
  for (const n of nodes) {
    const s = normalizeText(n.nodeValue || '');
    norm.push(s);
    joined += s + ' ';
  }
  const idx = joined.indexOf(needle);
  if (idx < 0) return null;
  const endIdx = idx + needle.length;
  let seen = 0;
  let startNode: Text | null = null;
  let startOffset = 0;
  let endNode: Text | null = null;
  let endOffset = 0;
  for (let i = 0; i < nodes.length; i++) {
    const len = norm[i].length;
    const sliceStart = seen;
    const sliceEnd = seen + len;
    if (!startNode && idx >= sliceStart && idx <= sliceEnd) {
      startNode = nodes[i];
      startOffset = Math.min(idx - sliceStart, len);
    }
    if (endIdx >= sliceStart && endIdx <= sliceEnd) {
      endNode = nodes[i];
      endOffset = Math.min(endIdx - sliceStart, len);
    }
    seen = sliceEnd + 1;
    if (startNode && endNode) break;
  }
  if (!startNode || !endNode) return null;
  // normalized offsets are approximate when nodes carry irregular whitespace;
  // clamp into the node's real length so the Range stays valid
  const clampOff = (n: Text, off: number) => Math.min(off, (n.nodeValue || '').length);
  return {
    startNode,
    startOffset: clampOff(startNode, startOffset),
    endNode,
    endOffset: clampOff(endNode, endOffset)
  };
}

/** Client rects of a Range, cleaned up: zero-size rects dropped; getClientRects
 * already returns one box per rendered line, so highlights land per-line. */
function rangeToRects(range: Range): Rect[] {
  const rects: Rect[] = [];
  const clientRects = range.getClientRects();
  for (let i = 0; i < clientRects.length; i++) {
    const r = clientRects[i];
    if (r.width < 1 || r.height < 1) continue;
    rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  return rects;
}

/** Element's rects: per-line boxes for inline elements whose text wraps, else
 * the single bounding box. */
export function elementRects(el: Element): Rect[] {
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return [];
  if (style.display.startsWith('inline')) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = rangeToRects(range);
    if (r.length > 0) return r;
  }
  const box = el.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return [];
  return [{ x: box.left, y: box.top, w: box.width, h: box.height }];
}

/**
 * Resolve a schema Target to live rects, or null when unresolvable
 * (unresolvable targets are dropped silently by the player — never thrown).
 * Element ids go through the PageMap context when present, else the
 * [data-screentutor-id] bridge used by fixtures.
 */
export function resolveAnchor(target: Target, ctx?: AnchorContext): Rect[] | null {
  try {
    if ('target' in target) return resolveElementId(target.target, ctx);
    if ('textMatch' in target) return resolveTextMatch(target.textMatch);
    if ('region' in target) return resolveRegion(target.region, ctx);
    if ('grid' in target) return resolveGrid(target, ctx);
    return null;
  } catch {
    return null;
  }
}

function findById(id: string, ctx?: AnchorContext): Element | null {
  return (
    (ctx?.getElementById ? ctx.getElementById(id) : null) ||
    document.querySelector(`[data-screentutor-id="${CSS.escape(id)}"]`)
  );
}

function resolveElementId(id: string, ctx?: AnchorContext): Rect[] | null {
  const el = findById(id, ctx);
  if (!el) return null;
  const rects = elementRects(el);
  return rects.length ? rects : null;
}

function resolveTextMatch(needle: string): Rect[] | null {
  const nodes = textNodes(document.body);
  if (nodes.length === 0) return null;
  const loc = locateText(nodes, normalizeText(needle));
  if (!loc) return null;
  const range = document.createRange();
  range.setStart(loc.startNode, loc.startOffset);
  range.setEnd(loc.endNode, loc.endOffset);
  const rects = rangeToRects(range);
  if (rects.length === 0) {
    const box = range.getBoundingClientRect();
    if (box.width >= 1 && box.height >= 1) {
      return [{ x: box.left, y: box.top, w: box.width, h: box.height }];
    }
    return null;
  }
  return rects;
}

function resolveRegion(
  region: { of: string; box: [number, number, number, number] },
  ctx?: AnchorContext
): Rect[] | null {
  const parent = findById(region.of, ctx);
  if (!parent) return null;
  const box = parent.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return null;
  return [
    regionToPx(region.box, { x: box.left, y: box.top, w: box.width, h: box.height })
  ];
}

function resolveGrid(
  target: { grid: string; of?: string },
  ctx?: AnchorContext
): Rect[] | null {
  let span: Rect | null = null;
  if (target.of) {
    const el = findById(target.of, ctx);
    if (el) {
      const b = el.getBoundingClientRect();
      if (b.width >= 1 && b.height >= 1) {
        span = { x: b.left, y: b.top, w: b.width, h: b.height };
      }
    }
  }
  return [gridToPx(target.grid, span, ctx?.viewport || { w: window.innerWidth, h: window.innerHeight })];
}

/** Convenience: resolve and immediately collapse to a single union rect. */
export function resolveUnion(target: Target, ctx?: AnchorContext): Rect | null {
  return unionRects(resolveAnchor(target, ctx) || []);
}
