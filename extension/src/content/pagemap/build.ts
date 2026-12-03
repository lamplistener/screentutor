// PageMap builder (section 8.1): a list of visible, meaningful elements with
// stable per-lesson ids, plus a WeakRef lookup so anchors re-resolve live.
// - pierces OPEN shadow roots
// - merges inline text into the nearest block-level ancestor
// - img/canvas/svg/video (above a size floor) become image/chart items
// - capped at 150 items, prioritizing larger and more central elements
// - password/credential fields are NEVER included; their rects come back
//   separately for screenshot redaction (section 14)
import type { Rect } from '../layout';

export interface PageMapItem {
  id: string;
  tag: string;
  text?: string;
  rect: [number, number, number, number];
  kind: 'text' | 'image' | 'chart' | 'control';
}

export interface PageMap {
  items: PageMapItem[];
  /** Live element for an id, or null when disconnected/gone. */
  lookup(id: string): Element | null;
  /** The text this id was built from (the "remembered text" for
   * re-resolve-after-replacement, section 8.5). */
  textOf(id: string): string | null;
  /** A LIVE item id whose text equals `text` (normalized), excluding
   * `excludeId` — used to re-anchor when an element gets replaced. */
  findByText(text: string, excludeId?: string): string | null;
}

const MAX_ITEMS = 150;
const VISIT_CAP = 6000; // sanity cap for pathological pages
const AREA_FLOOR = 120; // px^2 — skip tiny fragments
const MEDIA_AREA_FLOOR = 4800; // ~69x69 px — svg/canvas must be substantial
const MAX_TEXT = 200;

const KIND_TAGS = new Set(['IMG', 'CANVAS', 'SVG', 'VIDEO']);
const CONTROL_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL']);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'HEAD']);

function isCredentialField(el: Element): boolean {
  const input = el as HTMLInputElement;
  if (el.tagName !== 'INPUT') return false;
  const type = (input.type || '').toLowerCase();
  const ac = (input.getAttribute('autocomplete') || '').toLowerCase();
  return (
    type === 'password' ||
    ac.includes('password') ||
    ac.includes('cc-') ||
    ac.includes('card') ||
    ac.includes('cvc')
  );
}

function intersectsViewport(r: DOMRect, vw: number, vh: number): boolean {
  return r.left < vw && r.right > 0 && r.top < vh && r.bottom > 0;
}

/** Walk the element tree, piercing open shadow roots. */
function forEachElement(root: ParentNode, visit: (el: Element) => void, state: { visited: number }): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  let el = walker.nextNode() as Element | null;
  while (el) {
    if (state.visited++ > VISIT_CAP) return;
    if (el.id === 'screentutor-root') continue; // never our own overlay
    visit(el);
    const shadow = (el as HTMLElement).shadowRoot; // open roots only
    if (shadow) forEachElement(shadow, visit, state);
    el = walker.nextNode() as Element | null;
  }
}

function isBlockish(el: Element): boolean {
  try {
    const d = getComputedStyle(el).display;
    return d !== 'inline' && d !== 'contents';
  } catch {
    return true;
  }
}

function centrality(r: Rect, vw: number, vh: number): number {
  // 1.0 at the viewport center, falling to ~0.6 at the edges — a soft prior,
  // not a hard filter
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = Math.abs(cx - vw / 2) / (vw / 2);
  const dy = Math.abs(cy - vh / 2) / (vh / 2);
  return 1 - (dx + dy) / 4;
}

/** Build the PageMap for the CURRENT viewport. Ids are stable for this lesson
 * only; call once per question (fresh ids, fresh WeakRef map). */
export function buildPageMap(): PageMap {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const elementToText = new Map<Element, string>();
  const media: Array<{ el: Element; kind: 'image' | 'chart' }> = [];
  const controls: Element[] = [];
  const redactRects: Array<[number, number, number, number]> = [];
  const state = { visited: 0 };

  forEachElement(document.body, (el) => {
    if (SKIP_TAGS.has(el.tagName)) return;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || box.width * box.height < AREA_FLOOR) return;
    if (!intersectsViewport(box, vw, vh)) return;
    const cs = (() => {
      try {
        return getComputedStyle(el);
      } catch {
        return null;
      }
    })();
    if (cs) {
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return;
    }

    if (isCredentialField(el)) {
      redactRects.push([Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)]);
      return; // credentials never enter the PageMap (section 14)
    }

    // direct text -> merge into the nearest block ancestor
    const hasDirectText = Array.from(el.childNodes).some(
      (n) => n.nodeType === Node.TEXT_NODE && (n.nodeValue || '').trim().length > 0
    );
    if (hasDirectText) {
      let host: Element | null = el;
      if (!isBlockish(el)) {
        let a = el.parentElement;
        while (a && a !== document.body && !isBlockish(a)) a = a.parentElement;
        host = a && a !== document.body ? a : el;
      }
      if (host && host !== document.body && !SKIP_TAGS.has(host.tagName)) {
        const prev = elementToText.get(host) || '';
        const own = (el.textContent || '').trim();
        // accumulate distinct child text so the merged snippet stays readable
        if (own && !prev.includes(own.slice(0, 60))) {
          elementToText.set(host, (prev ? prev + ' ' : '') + own);
        }
      }
    }

    if (KIND_TAGS.has(el.tagName)) {
      const big = box.width * box.height >= MEDIA_AREA_FLOOR;
      if (big) {
        media.push({ el, kind: el.tagName === 'SVG' || el.tagName === 'CANVAS' ? 'chart' : 'image' });
      }
      return;
    }
    // section 8.1: elements with LARGE background images are chart/image items
    // too (charting libs often paint into a styled div instead of a canvas)
    if (
      cs &&
      cs.backgroundImage &&
      cs.backgroundImage !== 'none' &&
      /url\(/i.test(cs.backgroundImage) &&
      box.width * box.height >= MEDIA_AREA_FLOOR
    ) {
      media.push({ el, kind: 'image' });
      return;
    }
    if (CONTROL_TAGS.has(el.tagName) || el.getAttribute('role') === 'button') {
      controls.push(el);
    }
  }, state);

  // assemble candidates with priority scores (larger + more central first)
  interface Candidate {
    el: Element;
    kind: PageMapItem['kind'];
    text?: string;
    rect: Rect;
    score: number;
  }
  const candidates: Candidate[] = [];
  const push = (el: Element, kind: Candidate['kind'], text: string | undefined) => {
    const box = el.getBoundingClientRect();
    const rect: Rect = { x: box.left, y: box.top, w: box.width, h: box.height };
    candidates.push({
      el,
      kind,
      text: text ? text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : undefined,
      rect,
      score: rect.w * rect.h * centrality(rect, vw, vh)
    });
  };

  for (const [el, text] of elementToText) {
    push(el, 'text', text);
  }
  // section 8.4: the model needs to KNOW grids exist on chart/image items or
  // it never emits region/grid actions (the Phase 3 acceptance gap). The
  // layout is deterministic (A-J x 1-10 inside the item's rect), so the hint
  // travels in the item's text and the SW burns the grid at the same rect.
  const GRID_HINT =
    'chart region on a burned grid: columns A-J left to right, rows 1-10 top to bottom — reference positions as grid cells ("grid":"D4") or region fractions';
  for (const m of media) {
    push(m.el, m.kind, GRID_HINT);
  }
  for (const el of controls) push(el, 'control', undefined);

  candidates.sort((a, b) => b.score - a.score);

  const lookup = new Map<string, WeakRef<Element>>();
  const textById = new Map<string, string>();
  const items: PageMapItem[] = candidates.slice(0, MAX_ITEMS).map((c, i) => {
    const id = 'e' + i;
    try {
      lookup.set(id, new WeakRef(c.el));
    } catch {
      /* environments without WeakRef — ids just won't re-resolve */
    }
    if (c.text) textById.set(id, c.text);
    return {
      id,
      tag: c.el.tagName.toLowerCase(),
      text: c.text,
      rect: [Math.round(c.rect.x), Math.round(c.rect.y), Math.round(c.rect.w), Math.round(c.rect.h)],
      kind: c.kind
    };
  });

  const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const isLive = (id: string): boolean => {
    try {
      const el = lookup.get(id)?.deref() || null;
      return !!el && el.isConnected;
    } catch {
      return false;
    }
  };

  return {
    items,
    lookup(id: string): Element | null {
      try {
        const el = lookup.get(id)?.deref() || null;
        return el && el.isConnected ? el : null;
      } catch {
        return null;
      }
    },
    textOf(id: string): string | null {
      return textById.get(id) || null;
    },
    findByText(text: string, excludeId?: string): string | null {
      const needle = norm(text);
      if (!needle) return null;
      for (const item of items) {
        if (item.id === excludeId) continue;
        if (!item.text || norm(item.text) !== needle) continue;
        if (isLive(item.id)) return item.id;
      }
      return null;
    }
  };
}

/** Credential-field rects for screenshot masking (section 14). Collected
 * alongside the PageMap so the SW can redact before upload. */
export function collectRedactRects(): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  try {
    for (const input of Array.from(document.querySelectorAll('input'))) {
      const type = (input.type || '').toLowerCase();
      const ac = (input.getAttribute('autocomplete') || '').toLowerCase();
      const credential =
        type === 'password' ||
        ac.includes('password') ||
        ac.includes('cc-') ||
        ac.includes('card') ||
        ac.includes('cvc');
      if (!credential) continue;
      const box = input.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      out.push([Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)]);
    }
  } catch {
    /* best effort */
  }
  return out.slice(0, 50);
}
