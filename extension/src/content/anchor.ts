// Anchor resolution (section 8.3): turns a schema Target into live viewport
// rects. Anchors store REFERENCES (element / range / region spec) and are
// recomputed on every call — pixels are never cached. Also hosts the pure
// region/grid mappings (tests/unit/anchor.region.test.ts / anchor.grid.test.ts).
//
// Text matching runs over a CACHED text index (built once, invalidated by the
// player's MutationObserver) so the re-render loop can re-resolve every frame
// cheaply. Normalized offsets map back to RAW node offsets per node —
// whitespace collapsing would otherwise drift annotations off-target
// (@breaker's MEDIUM finding, fixed by walking collapsed runs).
import type { Target } from '../shared/schema';
import type { Rect } from './layout';
import { unionRects } from './layout';
import { findText, normalizeText } from './pagemap/textsearch';

export interface AnchorContext {
  /** PageMap id -> live element (built per question by pagemap/build.ts). */
  getElementById?: (id: string) => Element | null;
  /** Viewport size at render time (grid fallback span). */
  viewport: { w: number; h: number };
}

/** What the player needs beyond rects: an element reference for
 * ResizeObserver/scrollIntoView, and the Range for text anchors. */
export interface TargetResolution {
  rects: Rect[];
  element: Element | null;
  range: Range | null;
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

/* ---------- cached text index ---------- */

/** One text node with its normalized text and a normalized->raw offset map. */
interface NodeNorm {
  node: Text;
  norm: string;
  /** normToRaw[k] = raw index of the source char for normalized char k.
   * Whitespace runs collapse to ONE space mapped to the run's FIRST char. */
  normToRaw: number[];
  /** Raw index one past the last character. */
  rawEnd: number;
}

interface TextIndex {
  nodes: NodeNorm[];
  /** All node texts joined with single spaces (one separator per node). */
  joined: string;
  /** joined-string start offset of each node's slice. */
  starts: number[];
}

function buildNodeNorm(node: Text): NodeNorm {
  const raw = node.nodeValue || '';
  const normChars: string[] = [];
  const normToRaw: number[] = [];
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (/\s/.test(ch)) {
      normChars.push(' ');
      normToRaw.push(i);
      while (i < raw.length && /\s/.test(raw[i])) i++;
    } else {
      const lower = ch.toLowerCase();
      for (const c of lower) {
        normChars.push(c);
        normToRaw.push(i);
      }
      i++;
    }
  }
  return { node, norm: normChars.join(''), normToRaw, rawEnd: raw.length };
}

function collectTextNodes(): NodeNorm[] {
  const out: NodeNorm[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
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
      out.push(buildNodeNorm(node));
    }
    node = walker.nextNode() as Text | null;
  }
  return out;
}

let cachedIndex: TextIndex | null = null;
let indexDirty = true;

/** Invalidate the cached text index — called by the player's MutationObserver
 * (debounced ~100ms) so dynamic pages re-index. */
export function invalidateAnchorIndex(): void {
  indexDirty = true;
}

function getTextIndex(): TextIndex {
  if (indexDirty || !cachedIndex) {
    const nodes = collectTextNodes();
    const starts: number[] = [];
    let joined = '';
    for (const n of nodes) {
      starts.push(joined.length);
      joined += n.norm + ' ';
    }
    cachedIndex = { nodes, joined, starts };
    indexDirty = false;
  }
  return cachedIndex;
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

/* ---------- text span mapping (normalized -> raw offsets) ---------- */

interface TextSpan {
  startNode: Text;
  startOffset: number; // RAW node-local offset
  endNode: Text;
  endOffset: number; // RAW node-local offset (exclusive)
  score: number;
}

/** Map a match in the joined normalized string back to RAW node offsets.
 * Per-node normToRaw maps walk collapsed whitespace runs, so the Range lands
 * on the characters the model actually meant (fixes the ~100px drift when
 * pages carry collapsed runs). */
function spanFromMatch(index: TextIndex, start: number, end: number, score: number): TextSpan | null {
  for (let k = 0; k < index.nodes.length; k++) {
    const sliceStart = index.starts[k];
    const len = index.nodes[k].norm.length;
    const sliceEnd = sliceStart + len;
    if (start >= sliceEnd) continue; // match entirely after this node
    if (end <= sliceStart) break; // match entirely before this node
    // first overlapping node carries the start
    const first = index.nodes[k];
    const localStart = Math.max(0, start - sliceStart);
    let startNode: Text = first.node;
    let startOffset: number;
    if (localStart >= len) {
      startOffset = first.rawEnd; // match begins at the separator — node end
    } else {
      startOffset = first.normToRaw[localStart];
    }
    // walk forward for the LAST overlapping node, which carries the end
    let endNode: Text = first.node;
    let endOffset = startOffset;
    for (let j = k; j < index.nodes.length; j++) {
      const s2 = index.starts[j];
      const len2 = index.nodes[j].norm.length;
      const e2 = s2 + len2;
      if (end <= s2) break;
      const nn = index.nodes[j];
      const localEnd = Math.min(end - s2, len2);
      if (localEnd > 0) {
        endNode = nn.node;
        endOffset = nn.normToRaw[localEnd - 1] + 1;
      }
    }
    // clamp into the nodes' real lengths so the Range stays valid
    const clamp = (n: Text, off: number) => Math.max(0, Math.min(off, (n.nodeValue || '').length));
    return {
      startNode,
      startOffset: clamp(startNode, startOffset),
      endNode,
      endOffset: clamp(endNode, endOffset),
      score
    };
  }
  return null;
}

/**
 * Resolve a schema Target to live rects + refs, or null when unresolvable
 * (unresolvable targets are dropped silently by the player — never thrown).
 * Element ids go through the PageMap context when present, else the
 * [data-screentutor-id] bridge used by fixtures.
 */
export function resolveTarget(target: Target, ctx?: AnchorContext): TargetResolution | null {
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

/** Rects-only convenience (kept for callers that need nothing else). */
export function resolveAnchor(target: Target, ctx?: AnchorContext): Rect[] | null {
  const r = resolveTarget(target, ctx);
  return r && r.rects.length ? r.rects : null;
}

function findById(id: string, ctx?: AnchorContext): Element | null {
  return (
    (ctx?.getElementById ? ctx.getElementById(id) : null) ||
    document.querySelector(`[data-screentutor-id="${CSS.escape(id)}"]`)
  );
}

function resolveElementId(id: string, ctx?: AnchorContext): TargetResolution | null {
  const el = findById(id, ctx);
  if (!el) return null;
  const rects = elementRects(el);
  return rects.length ? { rects, element: el, range: null } : null;
}

function resolveTextMatch(needle: string): TargetResolution | null {
  const index = getTextIndex();
  if (index.nodes.length === 0) return null;
  const match = findText(index.joined, normalizeText(needle));
  if (!match) return null;
  const span = spanFromMatch(index, match.start, match.end, match.score);
  if (!span) return null;
  const range = document.createRange();
  range.setStart(span.startNode, span.startOffset);
  range.setEnd(span.endNode, span.endOffset);
  const rects = rangeToRects(range);
  const el = span.startNode.parentElement;
  if (rects.length === 0) {
    const box = range.getBoundingClientRect();
    if (box.width >= 1 && box.height >= 1) {
      return { rects: [{ x: box.left, y: box.top, w: box.width, h: box.height }], element: el, range };
    }
    return null;
  }
  return { rects, element: el, range };
}

function resolveRegion(
  region: { of: string; box: [number, number, number, number] },
  ctx?: AnchorContext
): TargetResolution | null {
  const parent = findById(region.of, ctx);
  if (!parent) return null;
  const box = parent.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return null;
  return {
    rects: [regionToPx(region.box, { x: box.left, y: box.top, w: box.width, h: box.height })],
    element: parent,
    range: null
  };
}

function resolveGrid(
  target: { grid: string; of?: string },
  ctx?: AnchorContext
): TargetResolution | null {
  let span: Rect | null = null;
  let el: Element | null = null;
  if (target.of) {
    el = findById(target.of, ctx);
    if (el) {
      const b = el.getBoundingClientRect();
      if (b.width >= 1 && b.height >= 1) {
        span = { x: b.left, y: b.top, w: b.width, h: b.height };
      }
    }
  }
  const vp = ctx?.viewport || { w: window.innerWidth, h: window.innerHeight };
  return { rects: [gridToPx(target.grid, span, vp)], element: el, range: null };
}

/** Convenience: resolve and immediately collapse to a single union rect. */
export function resolveUnion(target: Target, ctx?: AnchorContext): Rect | null {
  const r = resolveTarget(target, ctx);
  return r ? unionRects(r.rects) : null;
}
