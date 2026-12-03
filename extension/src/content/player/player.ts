// Player: runs lesson steps in sequence — resolve anchors, glide the orb,
// speak (Phase 4), draw actions staggered. Streaming-safe: steps enqueue as
// they arrive; the player waits in `thinking` when the next is not there yet.
import type { Step, Action } from '../../shared/schema';

export interface PlayerDeps {
  svgLayer: SVGSVGElement;
  orb: { glideTo(x: number, y: number): void; setState(s: 'idle' | 'thinking' | 'speaking'): void };
  caption: { show(w: string): void; hide(): void };
}

const NS = 'http://www.w3.org/2000/svg';
const INK = '#5b3fd1';
const HL = 'rgba(120, 90, 255, 0.25)';

export class Player {
  private queue: Step[] = [];
  private idx = 0;
  private running = false;
  private interrupted = false;
  private drawn: Element[] = [];
  private timers: number[] = [];

  constructor(private deps: PlayerDeps) {}

  enqueue(step: unknown) {
    // trust but validate lightly here; full zod validation lives at the
    // boundary in the background SW before forwarding
    this.queue.push(step as Step);
    if (!this.running) this.run();
  }

  private async run() {
    this.running = true;
    this.interrupted = false;
    this.deps.orb.setState('thinking');
    while (this.idx < this.queue.length && !this.interrupted) {
      const step = this.queue[this.idx];
      await this.playStep(step);
      this.idx++;
    }
    if (this.interrupted) return;
    if (this.idx >= this.queue.length) {
      // waiting for more steps from the stream, or done
      this.deps.orb.setState('thinking');
    }
  }

  private async playStep(step: Step) {
    const words = step.narration.split(/\s+/);
    // Phase 1: no voice yet — the caption times words across a fake duration
    const duration = Math.max(2400, words.length * 260);
    this.deps.orb.setState('speaking');
    this.deps.caption.show('');
    // caption: reveal words progressively
    words.forEach((w, i) => {
      const t = window.setTimeout(() => {
        this.deps.caption.show(words.slice(0, i + 1).join(' '));
      }, (duration * 0.4 * i) / Math.max(1, words.length));
      this.timers.push(t);
    });
    // draw actions staggered across the first ~60%
    const actions = step.actions || [];
    actions.forEach((a, i) => {
      const t = window.setTimeout(() => this.draw(a), (duration * 0.6 * i) / Math.max(1, actions.length));
      this.timers.push(t);
    });
    await new Promise<void>((resolve) => {
      const t = window.setTimeout(resolve, duration);
      this.timers.push(t);
    });
    this.deps.caption.hide();
    // previous steps' drawings fade
    for (const d of this.drawn) (d as SVGElement).style.opacity = '0.35';
    this.drawn = [];
  }

  private draw(action: Action) {
    const svg = this.deps.svgLayer;
    let el: SVGElement | null = null;
    switch (action.type) {
      case 'circle': {
        el = document.createElementNS(NS, 'ellipse');
        const r = this.rectFor(action.anchor);
        if (!r) return;
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        el.setAttribute('cx', String(cx));
        el.setAttribute('cy', String(cy));
        el.setAttribute('rx', String(r.w / 2 + 10));
        el.setAttribute('ry', String(r.h / 2 + 8));
        el.setAttribute('fill', 'none');
        el.setAttribute('stroke', INK);
        el.setAttribute('stroke-width', '3');
        break;
      }
      case 'highlight': {
        el = document.createElementNS(NS, 'rect');
        const r = this.rectFor(action.anchor);
        if (!r) return;
        el.setAttribute('x', String(r.x)); el.setAttribute('y', String(r.y));
        el.setAttribute('width', String(r.w)); el.setAttribute('height', String(r.h));
        el.setAttribute('fill', HL); el.setAttribute('rx', '4');
        break;
      }
      case 'badge': {
        el = document.createElementNS(NS, 'text');
        const r = this.rectFor(action.anchor);
        if (!r) return;
        el.setAttribute('x', String(Math.max(4, r.x - 16)));
        el.setAttribute('y', String(r.y + 16));
        el.textContent = String(action.n);
        el.setAttribute('fill', '#3a2f9f');
        el.setAttribute('font-weight', '700');
        el.setAttribute('font-size', '16');
        break;
      }
      case 'label': {
        el = document.createElementNS(NS, 'text');
        const r = this.rectFor(action.anchor) || { x: window.innerWidth / 2 - 60, y: 80, w: 120, h: 24 };
        el.setAttribute('x', String(r.x));
        el.setAttribute('y', String(Math.max(24, r.y - 12)));
        el.textContent = action.text;
        el.setAttribute('fill', INK);
        el.setAttribute('font-size', '20');
        el.setAttribute('font-family', 'Caveat, cursive');
        break;
      }
      case 'clear': {
        this.clearDrawings();
        return;
      }
      default:
        return; // arrow/path/diagram: Phase 5
    }
    if (el) {
      // draw-on: fade+scale-in for Phase 1 (dashoffset animation in Phase 2)
      el.style.transition = 'opacity 420ms ease';
      el.style.opacity = '0';
      svg.appendChild(el);
      requestAnimationFrame(() => { el!.style.opacity = '1'; });
      this.drawn.push(el);
    }
  }

  private rectFor(anchor: unknown): { x: number; y: number; w: number; h: number } | null {
    // Phase 2 replaces this with real PageMap/textMatch/region/grid anchors;
    // for now: textMatch -> find the text on the page, else center-fallback.
    const a = anchor as { textMatch?: string } | undefined;
    if (a && typeof a.textMatch === 'string') {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const needle = a.textMatch.toLowerCase().replace(/\s+/g, ' ').trim();
      let node: Node | null;
      const acc: Array<{ node: Node; text: string }> = [];
      while ((node = walker.nextNode())) {
        const p = node.parentElement;
        if (!p || p.closest('#screentutor-root') || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(p.tagName)) continue;
        acc.push({ node, text: (node.nodeValue || '') });
      }
      const full = acc.map(x => x.text).join(' ');
      const idx = full.toLowerCase().replace(/\s+/g, ' ').indexOf(needle);
      if (idx >= 0 && acc.length) {
        // resolve roughly to the node containing the match (Phase 2: Range)
        let seen = 0;
        for (const item of acc) {
          const norm = item.text.toLowerCase().replace(/\s+/g, ' ');
          if (seen + norm.length >= idx && item.node.parentElement) {
            const r = item.node.parentElement.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height };
          }
          seen += norm.length;
        }
      }
      return null;
    }
    // no anchor: skip (never draw on nothing)
    return null;
  }

  private clearDrawings() {
    for (const d of this.drawn) d.remove();
    this.drawn = [];
  }

  finish() {
    this.deps.orb.setState('idle');
    this.deps.caption.hide();
    this.running = false;
  }

  fail(error: string) {
    this.deps.caption.show('Sorry — ' + error.slice(0, 60));
    window.setTimeout(() => this.deps.caption.hide(), 4000);
    this.deps.orb.setState('idle');
    this.running = false;
  }

  interrupt() {
    this.interrupted = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.clearDrawings();
    this.queue = [];
    this.idx = 0;
    this.deps.caption.hide();
    this.deps.orb.setState('idle');
    this.running = false;
  }
}
