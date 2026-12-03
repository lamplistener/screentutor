// Player: the lesson state machine (section 11) —
//   idle -> preparing -> playing -> done | interrupted
// Per step: resolve anchors -> glide the orb -> narrate (Phase 4 voice; a
// timed fake caption until then) -> draw actions staggered across the first
// ~60% of the narration -> wait -> fade previous annotations to 35%.
//
// Safety (section 8.8): steps validate with zod here too; renderers never
// throw (every draw is guarded); unresolvable anchors drop silently and the
// narration always plays.
import { Step, type Action, type Step as StepType } from '../../shared/schema';
import { resolveAnchor, type AnchorContext } from '../anchor';
import type { Rect } from '../layout';
import { rectCenter } from '../layout';
import { drawArrow } from '../overlay/renderers/arrow';
import { drawBadge } from '../overlay/renderers/badge';
import { drawCircle } from '../overlay/renderers/circle';
import { drawDiagram } from '../overlay/renderers/diagram';
import { drawHighlight } from '../overlay/renderers/highlight';
import { drawLabel } from '../overlay/renderers/label';
import { drawPath } from '../overlay/renderers/path';
import { devLog, ensureHaloFilter, type RenderCtx } from '../overlay/renderers/common';

export type PlayerState = 'idle' | 'preparing' | 'playing' | 'done' | 'interrupted';

export interface PlayerDeps {
  svgLayer: SVGSVGElement;
  uiLayer: HTMLElement;
  orb: {
    glideTo(x: number, y: number): void;
    setState(s: 'idle' | 'thinking' | 'speaking'): void;
  };
  caption: { show(w: string): void; hide(): void };
}

interface StepGroup {
  nodes: Element[];
}

const FADE_OLD = '0.35';
const ACTION_DRAW_MS = 0.6; // actions land across the first 60% of narration

export class Player {
  private queue: StepType[] = [];
  private idx = 0;
  private running = false;
  private stateValue: PlayerState = 'idle';
  private groups: StepGroup[] = []; // one per played step, in order
  private timers: number[] = [];
  private sleepResolves: Array<() => void> = [];
  private anchorCtx: AnchorContext;

  constructor(private deps: PlayerDeps) {
    this.anchorCtx = { viewport: { w: window.innerWidth, h: window.innerHeight } };
    ensureHaloFilter(deps.svgLayer);
  }

  get state(): PlayerState {
    return this.stateValue;
  }

  private setState(s: PlayerState): void {
    this.stateValue = s;
  }

  /** Validate + enqueue one streamed step. Invalid steps drop silently. */
  enqueue(step: unknown): void {
    const parsed = Step.safeParse(step);
    if (!parsed.success) {
      devLog('step failed schema, dropped:', parsed.error.issues[0]?.message);
      return;
    }
    this.enqueueValid(parsed.data);
  }

  /** Enqueue several pre-validated steps (fixture / batch path). */
  enqueueValid(...steps: StepType[]): void {
    this.queue.push(...steps);
    if (this.stateValue === 'interrupted' || this.stateValue === 'done' || this.stateValue === 'idle') {
      this.startRun();
    }
  }

  private startRun(): void {
    this.running = true;
    this.idx = 0;
    this.groups = [];
    this.setState('preparing');
    this.deps.orb.setState('thinking');
    void this.run();
  }

  private async run(): Promise<void> {
    while (this.idx < this.queue.length) {
      const step = this.queue[this.idx];
      this.setState('playing');
      await this.playStep(step);
      if (this.stateValue === 'interrupted') return;
      this.idx++;
      if (this.idx >= this.queue.length) {
        // stream may add more — wait in `thinking` until done/error arrives
        this.setState('playing');
        this.deps.orb.setState('thinking');
        return;
      }
    }
  }

  private async playStep(step: StepType): Promise<void> {
    const viewport = { w: window.innerWidth, h: window.innerHeight };
    this.anchorCtx.viewport = viewport;
    // a FRESH group per step — the end-of-step fade loop fades
    // groups[0..n-2] to 35%; reusing one group broke it forever
    // (@breaker's HIGH finding, verified with an opacity timeline)
    this.groups.push({ nodes: [] });
    const words = step.narration.split(/\s+/).filter(Boolean);
    const duration = Math.max(2400, words.length * 260);

    // resolve every action's anchor UP FRONT; unresolvable ones drop silently
    // but the narration still plays (section 8.8)
    interface Prepared {
      action: Action;
      rects: Rect[] | null;
    }
    const prepared: Prepared[] = [];
    for (const action of step.actions) {
      try {
        prepared.push({ action, rects: this.resolveAction(action) });
      } catch (e) {
        devLog('anchor resolution failed, action dropped:', e);
      }
    }

    // orb glides to the step's target: orbTarget if it resolves, else the
    // first resolvable action's center
    const orbRects = (step.orbTarget ? this.safeResolve(step.orbTarget) : null) ||
      prepared.find((p) => p.rects && p.rects.length)?.rects || null;
    if (orbRects && orbRects.length) {
      const biggest = orbRects.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
      const c = rectCenter(biggest);
      this.deps.orb.glideTo(c.x, c.y);
    }

    // narrate: timed caption word-reveal (Phase 4 swaps in real TTS boundaries)
    this.deps.orb.setState('speaking');
    this.deps.caption.show('');
    this.revealWords(words, duration);

    // draw actions staggered across the first ~60% of the narration
    const drawable = prepared.filter(
      (p) => p.rects || p.action.type === 'clear' || p.action.type === 'diagram'
    );
    drawable.forEach((p, i) => {
      const at = (duration * ACTION_DRAW_MS * i) / Math.max(1, drawable.length);
      this.timers.push(window.setTimeout(() => this.draw(p.action, p.rects, prepared), at));
    });

    await this.sleep(duration);
    if (this.stateValue === 'interrupted') return;
    this.deps.caption.hide();
    this.deps.orb.setState('thinking');

    // previous steps' annotations fade to 35%; this step stays full
    for (let i = 0; i < this.groups.length - 1; i++) {
      for (const node of this.groups[i].nodes) {
        (node as SVGElement | HTMLElement).style.opacity = FADE_OLD;
      }
    }
  }

  private safeResolve(target: unknown): Rect[] | null {
    try {
      return resolveAnchor(target as never, this.anchorCtx);
    } catch {
      return null;
    }
  }

  private resolveAction(action: Action): Rect[] | null {
    switch (action.type) {
      case 'arrow':
        return this.safeResolve(action.from); // `to` resolved at draw time
      case 'path':
        return this.safeResolve({ target: action.of });
      default:
        return 'anchor' in action && action.anchor ? this.safeResolve(action.anchor) : null;
    }
  }

  private revealWords(words: string[], duration: number): void {
    words.forEach((w, i) => {
      const t = window.setTimeout(() => {
        this.deps.caption.show(words.slice(0, i + 1).join(' '));
      }, (duration * 0.75 * i) / Math.max(1, words.length));
      this.timers.push(t);
    });
  }

  /** Draw one action. NEVER throws — failures drop the action silently. */
  private draw(
    action: Action,
    rects: Rect[] | null,
    prepared: Array<{ action: Action; rects: Rect[] | null }>
  ): void {
    const ctx: RenderCtx = {
      svg: this.deps.svgLayer,
      ui: this.deps.uiLayer,
      viewport: { w: window.innerWidth, h: window.innerHeight }
    };
    let node: Element | null = null;
    try {
      switch (action.type) {
        case 'circle':
          node = drawCircle(ctx, rects);
          break;
        case 'highlight':
          node = drawHighlight(ctx, rects);
          break;
        case 'badge':
          node = drawBadge(ctx, rects, action.n);
          break;
        case 'label': {
          // labels avoid overlapping what this step already drew
          const occupied = this.currentStepRects();
          node = drawLabel(ctx, rects, action.text, occupied);
          break;
        }
        case 'arrow': {
          const toRects = this.safeResolve(action.to);
          node = drawArrow(ctx, rects, toRects, this.groups.length % 2 === 1);
          break;
        }
        case 'path':
          node = drawPath(ctx, rects, action.points);
          break;
        case 'diagram': {
          const avoid = this.firstTargetRect(prepared);
          const result = drawDiagram(ctx, action.svg, action.caption, avoid);
          if (result) {
            this.track(result.card);
            return;
          }
          break;
        }
        case 'clear':
          this.clearDrawings();
          return;
        default:
          return; // unknown action types never reach here (zod), but stay safe
      }
    } catch (e) {
      devLog('renderer threw, action dropped:', e);
      node = null;
    }
    if (node) this.track(node);
  }

  private track(node: Element): void {
    let group = this.groups[this.groups.length - 1];
    if (!group) {
      group = { nodes: [] };
      this.groups.push(group);
    }
    group.nodes.push(node);
  }

  private currentStepRects(): Rect[] {
    const group = this.groups[this.groups.length - 1];
    if (!group) return [];
    const out: Rect[] = [];
    for (const node of group.nodes) {
      const box = node.getBoundingClientRect();
      if (box.width >= 1 && box.height >= 1) {
        out.push({ x: box.left, y: box.top, w: box.width, h: box.height });
      }
    }
    return out;
  }

  private firstTargetRect(prepared: Array<{ action: Action; rects: Rect[] | null }>): Rect | null {
    for (const p of prepared) {
      if (p.rects && p.rects.length) {
        return p.rects.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
      }
    }
    return null;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const t = window.setTimeout(() => {
        this.sleepResolves = this.sleepResolves.filter((r) => r !== done);
        resolve();
      }, ms);
      const done = () => {
        clearTimeout(t);
        resolve();
      };
      this.timers.push(t);
      this.sleepResolves.push(done);
    });
  }

  private clearDrawings(): void {
    for (const g of this.groups) {
      for (const node of g.nodes) node.remove();
    }
    this.groups = [];
  }

  /** Stream finished: everything played cleanly. */
  finish(): void {
    this.wakeSleeps();
    this.clearTimers();
    this.setState('done');
    this.deps.caption.hide();
    this.deps.orb.setState('idle');
    this.running = false;
  }

  fail(error: string): void {
    this.wakeSleeps();
    this.clearTimers();
    this.setState('interrupted');
    this.deps.caption.show('Sorry — ' + error.slice(0, 60));
    this.timers.push(window.setTimeout(() => this.deps.caption.hide(), 4000));
    this.deps.orb.setState('idle');
    this.running = false;
  }

  /** User interrupt (Esc / new question): clean cancellation — timers, sleeps,
   * drawings, queue all go (section 7 / 11). */
  interrupt(): void {
    this.wakeSleeps();
    this.clearTimers();
    this.clearDrawings();
    this.queue = [];
    this.idx = 0;
    this.setState('interrupted');
    this.deps.caption.hide();
    this.deps.orb.setState('idle');
    this.running = false;
  }

  private wakeSleeps(): void {
    const resolves = this.sleepResolves.slice();
    this.sleepResolves = [];
    for (const r of resolves) r();
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
