// Player: the lesson state machine (section 11) —
//   idle -> preparing -> playing -> done | interrupted
// Per step: resolve anchors -> glide the orb -> narrate (Phase 4 voice; a
// timed fake caption until then) -> draw actions staggered across the first
//
// Safety (section 8.8): steps validate with zod here too; renderers never
// throw (every draw is guarded); unresolvable anchors drop silently and the
// narration always plays.
import { Step, PlaneVisual, type Action, type Step as StepType, type Target } from '../../shared/schema';
import { invalidateAnchorIndex, resolveTarget, type AnchorContext, type TargetResolution } from '../anchor';
import type { PageMap } from '../pagemap/build';
import type { Rect } from '../layout';
import { rectCenter, rectsEqual, unionRects, placeDiagramCard, clipRectsToViewport } from '../layout';
import { drawArrow } from '../overlay/renderers/arrow';
import { drawBadge } from '../overlay/renderers/badge';
import { drawCircle } from '../overlay/renderers/circle';
import { drawDiagram } from '../overlay/renderers/diagram';
import { drawFlow } from '../overlay/renderers/flow';
import { drawArrayVisual } from '../overlay/renderers/visual';
import { drawHighlight } from '../overlay/renderers/highlight';
import { drawLabel } from '../overlay/renderers/label';
import { drawPath } from '../overlay/renderers/path';
import { drawPlaneVisual } from '../overlay/renderers/plane';
import { devLog, ensureHaloFilter, renderSettings, oneRect, type RenderCtx } from '../overlay/renderers/common';
import { createTtsProvider, type TtsProvider, type TtsUtterance } from '../voice/tts';
import { speakStep } from '../voice/speakStep';

export type PlayerState = 'idle' | 'preparing' | 'playing' | 'done' | 'interrupted';

export interface PlayerDeps {
  svgLayer: SVGSVGElement;
  uiLayer: HTMLElement;
  orb: {
    glideTo(x: number, y: number): void;
    goHome(): void;
    setState(s: 'idle' | 'thinking' | 'speaking'): void;
  };
  caption: { show(w: string): void; highlight(charIndex: number): void; hide(): void };
  /** Real voice when provided (cloud via the SW, local fallback). Absent ->
   * the timed fake caption runs exactly as before. */
  tts?: TtsProvider;
}

interface StepGroup {
  nodes: Element[];
}

/** One live annotation tracked by the re-render loop (section 8.5). */
interface Registration {
  node: Element;
  action: Action;
  /** The target to re-resolve on every frame (null for diagram cards). */
  target: Target | null;
  /** Secondary target for arrows (resolved at draw time). */
  toTarget: Target | null;
  lastRects: Rect[] | null;
  faded: boolean;
  lastRedrawAt: number;
}

const FADE_OLD = renderSettings.fadeOld; // live via renderSettings at use time
const REDRAW_THROTTLE_MS = 120; // one re-anchor per annotation per ~120ms
const MUTATION_DEBOUNCE_MS = 100;
const SETTLE_STABLE_MS = 100; // scroll position unchanged for this long
const SETTLE_TIMEOUT_MS = 1500;
const LINGER_BEFORE_CLEAR_MS = 10_000;
const INTER_STEP_TIMEOUT_MS = 45_000; // a streamed step must arrive within this, or the lesson ends gracefully // ink lingers after the lesson, then fades + clears

export class Player {
  private queue: StepType[] = [];
  private idx = 0;
  private running = false;
  private stateValue: PlayerState = 'idle';
  private groups: StepGroup[] = []; // one per played step, in order
  private registrations: Registration[] = [];
  private timers: number[] = [];
  private sleepResolves: Array<() => void> = [];
  private anchorCtx: AnchorContext;
  private pageMap: PageMap | null = null;
  private readonly tts: TtsProvider | null;
  private currentUtterance: TtsUtterance | null = null;
  /** ONE run id: every timer callback, speech event and stream dispatch
   * checks it. startRun/interrupt bump it — stale callbacks no-op. */
  private runId = 0;
  /** Pre-synthesized next-step audio (keyed by queue index): step N+1's voice
   * is ready the moment step N ends — no network pause between steps. */
  private prefetches = new Map<number, Promise<TtsUtterance | null>>();
  /** The current teaching card (prompt v2 visuals) — replaced in place. */
  private visualCard: HTMLElement | null = null;
  /** The run loop's wait-for-stream-steps gate: enqueueValid resolves it. */
  private streamWaiter: (() => void) | null = null;
  private streamDone = false;
  private rafId = 0;
  private mutationObserver: MutationObserver | null = null;
  private mutationDebounce = 0;
  private resizeObserver: ResizeObserver | null = null;
  private scrollListener: (() => void) | null = null;

  constructor(private deps: PlayerDeps) {
    this.anchorCtx = { viewport: { w: window.innerWidth, h: window.innerHeight } };
    this.tts = deps.tts ?? null;
    ensureHaloFilter(deps.svgLayer);
    this.installObservers();
  }

  /** The PageMap built for the current question — lesson target ids resolve
   * through its WeakRef map. */
  setPageMap(pm: PageMap | null): void {
    this.pageMap = pm;
    this.anchorCtx.getElementById = pm ? (id) => pm.lookup(id) : undefined;
  }

  /** section 8.5 invalidation plumbing: the MutationObserver re-indexes the
   * text cache (debounced); scroll (capture-phase, catches nested scrollers)
   * and ResizeObserver feed the per-frame re-resolve loop. */
  private installObservers(): void {
    if (typeof MutationObserver !== 'undefined' && !this.mutationObserver) {
      try {
        this.mutationObserver = new MutationObserver(() => {
          clearTimeout(this.mutationDebounce);
          this.mutationDebounce = window.setTimeout(() => invalidateAnchorIndex(), MUTATION_DEBOUNCE_MS);
        });
        this.mutationObserver.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true
        });
      } catch {
        this.mutationObserver = null;
      }
    }
    if (typeof ResizeObserver !== 'undefined' && !this.resizeObserver) {
      try {
        // element resize -> geometry changed -> re-render pass (the loop also
        // catches it via rectsEqual on the next frame; this makes it immediate)
        this.resizeObserver = new ResizeObserver(() => this.renderOnce());
      } catch {
        this.resizeObserver = null;
      }
    }
    if (!this.scrollListener) {
      // capture phase catches nested scrollers too. Text does NOT change on
      // scroll — only geometry — so the cached text index stays valid and
      // this just runs a cheap resolve+compare pass.
      this.scrollListener = () => this.renderOnce();
      window.addEventListener('scroll', this.scrollListener, { capture: true, passive: true });
    }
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
    // the stream already ended (LESSON_DONE ran): late lines from the same
    // run are framing noise (the model emitted done mid-stream and kept
    // talking) — playing them would RESTART the lesson from step 0. A
    // genuinely new run resets streamDone via stopAll() in the runId gate.
    if (this.streamDone) return;
    this.queue.push(...steps);
    // a waiting run loop resumes the moment steps land (no stall)
    const waiter = this.streamWaiter;
    if (waiter) { this.streamWaiter = null; waiter(); return; }
    if (this.stateValue === 'interrupted' || this.stateValue === 'done' || this.stateValue === 'idle') {
      this.startRun();
    }
  }

  private startRun(): void {
    this.running = true;
    this.runId++; // a fresh run invalidates every timer/speech from the last
    this.streamDone = false;
    this.idx = 0;
    this.groups = [];
    this.prefetches.clear(); // stale utterances from a previous lesson never play
    this.setState('preparing');
    this.deps.orb.setState('thinking');
    void this.run();
  }

  /** Run-stamped timer: the callback no-ops once the run id moved. */
  private after(ms: number, fn: () => void): void {
    const rid = this.runId;
    this.timers.push(window.setTimeout(() => {
      if (rid === this.runId) fn();
    }, ms));
  }

  private async run(): Promise<void> {
    while (this.idx < this.queue.length) {
      const step = this.queue[this.idx];
      this.setState('playing');
      await this.playStep(step);
      if (this.stateValue === 'interrupted') return;
      this.idx++;
      if (this.idx >= this.queue.length) {
        // DONE ALREADY ARRIVED while the last step was playing? finish() ran
        // during playback — re-assert it (the step continuation may have set
        // 'thinking' AFTER finish's idle: the user saw the orb stuck in
        // thinking forever). finish() is idempotent here and re-arms the
        // retire timer; then leave — do NOT fall into the wait.
        if (this.streamDone || (this.stateValue as PlayerState) === 'done') {
          this.finish();
          return;
        }
        // the stream may add more — WAIT for it instead of returning. The
        // old return raced the burst delivery: steps enqueued while
        // stateValue was 'playing' never resumed the loop (running stayed
        // true, enqueueValid only startRun()s on idle/done) — the lesson
        // stalled after ~2 steps whenever the whole stream arrived during
        // step 1's playback.
        this.setState('playing');
        this.deps.orb.setState('thinking');
        // visible progress: how many steps played while the next batch
        // generates (the model can take 60-200s — silence reads as dead)
        this.deps.caption.show(`Step ${this.idx} done — thinking about the next part…`);
        // wait for the next streamed step — but NOT forever: the upstream
        // generation can hang (60-200s-class latencies), and a lesson that
        // drew its steps must not freeze the orb in `thinking` for minutes.
        // On timeout, end the lesson gracefully with what played.
        const woke = await Promise.race([
          new Promise<'stream' | 'timeout'>((r) => { this.streamWaiter = () => r('stream'); }),
          new Promise<'stream' | 'timeout'>((r) => setTimeout(() => r('timeout'), INTER_STEP_TIMEOUT_MS))
        ]);
        this.streamWaiter = null;
        if ((this.stateValue as PlayerState) === 'interrupted') return;
        if (woke === 'timeout') {
          this.streamDone = true;
          this.finish(); // end with what played; retireInk runs per the user's cleanup
          return;
        }
        continue;
      }
    }
    // the loop exits with a pending wait resolved by finish(): restore the
    // done state (the wait branch may have set 'playing' before the check)
    if (this.streamDone && (this.stateValue as PlayerState) !== 'interrupted') this.finish();
  }

  private async playStep(step: StepType): Promise<void> {
    const viewport = { w: window.innerWidth, h: window.innerHeight };
    this.anchorCtx.viewport = viewport;
    // a FRESH group per step — the end-of-step fade loop fades
    // groups[0..n-2] to 35%; reusing one group broke it forever
    // (@breaker's HIGH finding, verified with an opacity timeline)
    this.groups.push({ nodes: [] });

    // resolve every action's anchor UP FRONT with live element refs
    // (ResizeObserver + scrollIntoView need them); unresolvable ones drop
    // silently but the narration still plays (section 8.8)
    interface Prepared {
      action: Action;
      resolution: TargetResolution | null;
      rects: Rect[] | null;
    }
    const prepared: Prepared[] = [];
    for (const action of step.actions) {
      try {
        const resolution = this.resolveAction(action);
        prepared.push({
          action,
          resolution,
          rects: resolution && resolution.rects.length ? resolution.rects : null
        });
      } catch (e) {
        devLog('anchor resolution failed, action dropped:', e);
      }
    }

    // OFF-SCREEN HANDLING (section 8.5): if the step's targets sit outside the
    // viewport, scroll them into view and wait for the scroll to settle before
    // drawing anything. If it still cannot be shown, skip the drawing and keep
    // narrating.
    await this.ensureStepVisible(prepared);

    // orb glides to the step's target: orbTarget if it resolves, else the
    // first resolvable action's rect. The orb SITS AT THE TOP-LEFT of the
    // highlighted text (user: it was standing ON the words it was
    // explaining) — offset outward up-left by its radius, clamped so it
    // never leaves the viewport.
    const orbRects = (step.orbTarget ? this.safeResolve(step.orbTarget) : null) ||
      prepared.find((p) => p.rects && p.rects.length)?.rects || null;
    if (orbRects && orbRects.length) {
      const biggest = orbRects.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
      // glideTo takes the CENTER: -28 puts the orb's bottom-right edge just
      // outside the target's top-left corner (24px half-orb + 4px gap)
      this.deps.orb.glideTo(biggest.x - 28, biggest.y - 28);
    }

    // narrate: sentence-by-sentence via speakStep (one string, one clock).
    // The caption IS the spoken text — set in each utterance's onstart.
    // Actions fire on CUES: the speech reaching the cue's char index (with
    // no word events, at the start of the sentence containing the cue).
    this.deps.orb.setState('speaking');
    this.deps.caption.show('');

    // prompt v2/v3: spoken is the ONLY text (caption === speech).
    const spokenText = step.spoken;

    // cue plan: every drawable action mapped to the char index where its cue
    // appears in spoken (uncued = 0 → fires at the first speech progress).
    // visual/clear/diagram have NO page anchor (rects null) but MUST still
    // fire — the filter used to drop the visual card entirely (it never
    // rendered: the array animation was silently skipped every step).
    const cuePlan = prepared
      .filter((p) => p.rects || p.action.type === 'clear' || p.action.type === 'diagram' || p.action.type === 'visual')
      .map((p) => {
        const cue = (p.action as { cue?: string }).cue;
        const at = cue ? spokenText.toLowerCase().indexOf(cue.toLowerCase()) : 0;
        return { p, charIndex: at >= 0 ? at : 0 };
      })
      .sort((a, b) => a.charIndex - b.charIndex);
    let cueCursor = 0;
    const fireCuesUpTo = (charIndex: number) => {
      while (cueCursor < cuePlan.length && cuePlan[cueCursor].charIndex <= charIndex) {
        const e = cuePlan[cueCursor++];
        this.draw(e.p.action, e.p.resolution, e.p.rects, prepared);
        devLog(`run=${this.runId} cue@${e.charIndex}: ${e.p.action.type}`);
      }
    };
    // uncued actions still draw even without any speech progress: arm a
    // first-tick fallback so an onstart-less engine never strands them
    this.after(2500, () => fireCuesUpTo(Number.MAX_SAFE_INTEGER));

    const rid = this.runId;
    const stale = () =>
      rid !== this.runId ||
      (this.stateValue as PlayerState) === 'interrupted' ||
      (this.stateValue as PlayerState) === 'done'; // DONE landed mid-step: bail, the orb stays idle
    await speakStep(
      { getUtterance: (text) => this.getUtterance(text) },
      spokenText,
      rid,
      stale,
      {
        onProgress: (charIndex) => fireCuesUpTo(charIndex),
        onSentence: (span) => this.deps.caption.show(span.text),
        onWord: (charIndex) => this.deps.caption.highlight(charIndex),
        onDone: () => devLog(`run=${rid} step speech done (${spokenText.length} chars)`)
      }
    );
    if (stale()) return;
    fireCuesUpTo(Number.MAX_SAFE_INTEGER); // anything not yet cued lands now
    // KEEP the last sentence visible during the inter-step wait (the model
    // can take 60-200s for the next batch — a blank caption reads as dead);
    // the next sentence replaces it, finish()/interrupt() hide it.
    this.deps.orb.setState('thinking');

    // previous steps' annotations fade to the configured floor; this step
    // stays full (fadeOpacity from the options page, section 11)
    for (let i = 0; i < this.groups.length - 1; i++) {
      for (const node of this.groups[i].nodes) {
        (node as SVGElement | HTMLElement).style.opacity = renderSettings.fadeOld;
        const reg = this.registrations.find((r) => r.node === node);
        if (reg) reg.faded = true;
      }
    }
    this.startLoop();
  }

  /** section 8.5: scroll off-screen targets into view and wait until the
   * position is stable (unchanged ~100ms, 1.5s timeout) before drawing. */
  private async ensureStepVisible(
    prepared: Array<{ action: Action; resolution: TargetResolution | null; rects: Rect[] | null }>
  ): Promise<void> {
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const allRects: Rect[] = [];
    for (const p of prepared) {
      if (p.rects) allRects.push(...p.rects);
    }
    const union = unionRects(allRects);
    if (!union) return;
    const margin = 8;
    const fullyVisible =
      union.x >= 0 && union.y >= 0 &&
      union.x + union.w <= vw && union.y + union.h <= vh;
    if (fullyVisible) return;

    // scroll the FIRST anchor element with a live reference
    const el = prepared.find((p) => p.resolution?.element)?.resolution?.element || null;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    try {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch {
      return;
    }
    const settled = await this.waitForScrollSettle();
    if (this.stateValue === 'interrupted') return;
    if (settled) {
      // re-resolve everything post-scroll — rects moved with the page
      for (const p of prepared) {
        try {
          p.resolution = this.resolveAction(p.action);
          p.rects = p.resolution && p.resolution.rects.length ? p.resolution.rects : null;
        } catch {
          p.rects = null;
        }
      }
    }
    // drop actions whose rects are now still fully off-viewport (unshowable)
    for (const p of prepared) {
      if (!p.rects) continue;
      const u = unionRects(p.rects);
      if (u && (u.y >= vh || u.y + u.h <= 0 || u.x >= vw || u.x + u.w <= 0)) {
        devLog('action still off-viewport after scroll, skipped:', p.action.type);
        p.rects = null;
        p.resolution = null;
      }
    }
  }

  /** Wait until the page stops scrolling: position unchanged for
   * SETTLE_STABLE_MS (grace time so smooth scroll can begin), bounded by
   * SETTLE_TIMEOUT_MS. */
  private waitForScrollSettle(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const t0 = Date.now();
      let lastY = window.scrollY;
      let lastX = window.scrollX;
      let lastChange = Date.now();
      const tick = () => {
        if (this.stateValue === 'interrupted') {
          resolve(false);
          return;
        }
        const now = Date.now();
        if (window.scrollY !== lastY || window.scrollX !== lastX) {
          lastY = window.scrollY;
          lastX = window.scrollX;
          lastChange = now;
        }
        const elapsed = now - t0;
        if ((elapsed > 150 && now - lastChange >= SETTLE_STABLE_MS) || elapsed >= SETTLE_TIMEOUT_MS) {
          resolve(true);
          return;
        }
        const t = window.setTimeout(tick, 50);
        this.timers.push(t);
      };
      tick();
    });
  }

  private safeResolve(target: unknown): Rect[] | null {
    try {
      const r = resolveTarget(target as never, this.anchorCtx);
      return r && r.rects.length ? r.rects : null;
    } catch {
      return null;
    }
  }

  private resolveAction(action: Action): TargetResolution | null {
    switch (action.type) {
      case 'arrow':
        return this.safeTarget(action.from); // `to` resolved at draw time
      case 'flow':
        // straight form resolves `from`; the vector form resolves the host
        return this.safeTarget(action.from ?? { target: action.of ?? '' });
      case 'path':
        return this.safeTarget({ target: action.of });
      default:
        return 'anchor' in action && action.anchor ? this.safeTarget(action.anchor) : null;
    }
  }

  private safeTarget(target: Target): TargetResolution | null {
    try {
      return resolveTarget(target, this.anchorCtx);
    } catch {
      return null;
    }
  }

  /** Pre-synthesis: one step ahead, keyed by queue index. Stale entries
   * (interrupt/new question) are dropped by clearing the map in startRun/
   * interrupt, and a finished prefetch for an old index self-removes. */
  /** The utterance for one SENTENCE (speakStep synthesizes per sentence —
   * per-sentence /tts is ~1s, keeping first-audio latency low). Falls back
   * to null (timed fallback) on any failure. */
  private async getUtterance(text: string): Promise<TtsUtterance | null> {
    if (!this.tts) return null;
    try {
      const utter = await this.tts.synthesize(text, this.idx);
      if (utter) this.currentUtterance = utter; // stopAll can cancel it
      return utter;
    } catch (e) {
      devLog('tts synthesis failed, falling back to timed caption:', e);
      return null;
    }
  }

  /** Draw one action. NEVER throws — failures drop the action silently.
   * Drawn nodes are REGISTERED with their target so the re-render loop can
   * re-anchor them (section 8.5). */
  private draw(
    action: Action,
    resolution: TargetResolution | null,
    rects: Rect[] | null,
    prepared: Array<{ action: Action; resolution: TargetResolution | null; rects: Rect[] | null }>
  ): void {
    const ctx: RenderCtx = {
      svg: this.deps.svgLayer,
      ui: this.deps.uiLayer,
      viewport: { w: window.innerWidth, h: window.innerHeight }
    };
    let node: Element | null = null;
    let target: Target | null = null;
    let toTarget: Target | null = null;
    // NOTHING renders off-screen (section 8.6 acceptance): partially visible
    // targets are clipped to the viewport, fully outside ones drop out
    const drawRects = rects ? clipRectsToViewport(rects, ctx.viewport) : null;
    try {
      switch (action.type) {
        case 'circle':
          target = action.anchor ?? null;
          node = drawCircle(ctx, drawRects);
          break;
        case 'highlight':
          target = action.anchor ?? null;
          node = drawHighlight(ctx, drawRects);
          break;
        case 'badge':
          target = action.anchor ?? null;
          node = drawBadge(ctx, drawRects, action.n);
          break;
        case 'label': {
          target = action.anchor ?? null;
          // labels avoid overlapping what this step already drew
          const occupied = this.currentStepRects();
          node = drawLabel(ctx, drawRects, action.text, occupied);
          break;
        }
        case 'arrow': {
          target = action.from;
          toTarget = action.to;
          const toRects = this.safeTarget(action.to)?.rects || null;
          node = drawArrow(ctx, drawRects, toRects ? clipRectsToViewport(toRects, ctx.viewport) : null, this.groups.length % 2 === 1);
          break;
        }
        case 'flow': {
          // the glowing dot: straight (from->to) or ALONG A VECTOR PATH
          // (of + points — follows the actual wire/pipe shape on the image)
          if (action.of && action.points && action.points.length >= 2) {
            target = { target: action.of };
            const hostRects = this.safeTarget(target)?.rects || null;
            const host = oneRect(clipRectsToViewport(hostRects || [], ctx.viewport));
            node = drawFlow(ctx, null, null, action.points, host);
          } else {
            target = action.from ?? null;
            toTarget = action.to ?? null;
            const toRects = action.to ? this.safeTarget(action.to)?.rects || null : null;
            node = drawFlow(ctx, drawRects, toRects ? clipRectsToViewport(toRects, ctx.viewport) : null);
          }
          break;
        }
        case 'path':
          target = { target: action.of };
          node = drawPath(ctx, drawRects, action.points);
          break;
        case 'diagram': {
          const avoid = this.firstTargetRect(prepared);
          const result = drawDiagram(ctx, action.svg, action.caption, avoid);
          if (result) {
            this.track(result.card);
            this.register(result.card, action, null, null, [result.rect]);
            return;
          }
          break;
        }
        case 'visual': {
          // the teaching card (prompt v2/v3): DOM node, placed center-screen
          // away from the live target; replaces the previous card in place
          const avoid = this.firstTargetRect(prepared);
          let result: { card: HTMLElement; rect: Rect } | null = null;
          if ((action as { kind?: string }).kind === 'plane') {
            result = drawPlaneVisual(ctx, action.data as unknown as PlaneVisual, avoid, this.visualCard);
          } else {
            result = drawArrayVisual(ctx, action.data as never, avoid, this.visualCard);
          }
          if (result) {
            if (this.visualCard && this.visualCard !== result.card) this.visualCard.remove();
            this.visualCard = result.card;
            this.track(result.card);
            // no anchor: the card never re-resolves, it re-clamps (diagram semantics)
            this.register(result.card, action, null, null, [result.rect]);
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
    if (node) {
      this.track(node);
      this.register(node, action, target, toTarget, drawRects);
    }
  }

  private register(
    node: Element,
    action: Action,
    target: Target | null,
    toTarget: Target | null,
    rects: Rect[] | null
  ): void {
    if (!target && action.type !== 'diagram') return;
    this.registrations.push({
      node,
      action,
      target,
      toTarget,
      lastRects: rects,
      faded: false,
      lastRedrawAt: 0
    });
    // anchor elements feed the ResizeObserver
    const el = (target && this.safeTarget(target)?.element) || null;
    if (el && this.resizeObserver) {
      try {
        this.resizeObserver.observe(el);
      } catch {
        /* already observed */
      }
    }
  }

  /** section 8.5 re-render loop: re-resolve every live annotation each frame;
   * redraw only when its resolved rect actually changed (rectsEqual gate +
   * a per-annotation throttle so scrolling does not spam roughjs redraws).
   * Unresolvable anchors fade out gracefully. */
  private startLoop(): void {
    if (this.rafId) return;
    const tick = () => {
      try {
        this.renderOnce();
      } catch (e) {
        devLog('render loop iteration failed:', e);
      }
      if (this.registrations.length === 0) {
        this.rafId = 0;
        return;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private renderOnce(): void {
    const now = Date.now();
    for (let i = this.registrations.length - 1; i >= 0; i--) {
      const reg = this.registrations[i];
      if (!reg.node.isConnected) {
        this.registrations.splice(i, 1);
        continue;
      }
      if (reg.action.type === 'diagram') {
        // the card re-clamps instead of redrawing (pure position update)
        this.reclampCard(reg);
        continue;
      }
      if (!reg.target) continue;
      const rawRects = this.safeTarget(reg.target)?.rects || null;
      if (!rawRects || rawRects.length === 0) {
        // anchor GONE from the DOM — re-resolve by remembered text before
        // giving up (section 8.5 virtualized-lists rule)
        if (this.recoverRegistration(reg)) continue;
        this.fadeOutRegistration(reg);
        this.registrations.splice(i, 1);
        continue;
      }
      // target merely OFF-SCREEN (scrolled away): keep the ink exactly where
      // it is — it re-anchors when the target scrolls back into view. This is
      // NOT a resolve miss; fading here killed long-lived annotations whenever
      // the page scrolled them out mid-lesson (the path-draw E2E flake).
      const clipped = clipRectsToViewport(rawRects, { w: window.innerWidth, h: window.innerHeight });
      if (clipped.length === 0) continue;
      const newUnion = unionRects(clipped);
      const oldUnion = reg.lastRects ? unionRects(reg.lastRects) : null;
      const changed = !newUnion || !oldUnion || !rectsEqual(newUnion, oldUnion);
      if (changed && now - reg.lastRedrawAt >= REDRAW_THROTTLE_MS) {
        reg.lastRedrawAt = now;
        reg.lastRects = clipped;
        this.redraw(reg, clipped);
      }
    }
  }

  /** section 8.5: when an anchor element is REPLACED (virtualized list, react
   * re-render), re-resolve by remembered text before fading out:
   * 1. a live PageMap item with the same text -> rewrite the target to it
   * 2. else a textMatch resolve over the remembered text
   * Returns true when the registration was re-anchored. */
  private recoverRegistration(reg: Registration): boolean {
    if (!this.pageMap || !reg.target || !('target' in reg.target)) return false;
    const remembered = this.pageMap.textOf(reg.target.target);
    if (!remembered) return false;
    // 1. replaced element with identical content: another live item, same text
    const newId = this.pageMap.findByText(remembered, reg.target.target);
    if (newId) {
      reg.target = { target: newId };
      devLog('anchor re-anchored to replacement item', reg.target.target);
      return true;
    }
    // 2. fall back to a textMatch over the remembered text
    const fallback: Target = { textMatch: remembered.slice(0, 160) };
    const r = this.safeTarget(fallback);
    if (r && r.rects.length) {
      reg.target = fallback;
      devLog('anchor re-resolved via remembered text');
      return true;
    }
    return false;
  }

  private redraw(reg: Registration, rects: Rect[]): void {
    const ctx: RenderCtx = {
      svg: this.deps.svgLayer,
      ui: this.deps.uiLayer,
      viewport: { w: window.innerWidth, h: window.innerHeight }
    };
    const drawRects = clipRectsToViewport(rects, ctx.viewport);
    // fully off-screen — keep what's there (no touch)
    if (drawRects.length === 0) return;
    let node: Element | null = null;
    try {
      switch (reg.action.type) {
        case 'circle':
          node = drawCircle(ctx, drawRects);
          break;
        case 'highlight':
          node = drawHighlight(ctx, drawRects);
          break;
        case 'badge':
          node = drawBadge(ctx, drawRects, reg.action.n);
          break;
        case 'label': {
          const occupied = this.currentStepRects().filter((r) => !rects.some((n) => n === r));
          node = drawLabel(ctx, drawRects, reg.action.text, occupied);
          break;
        }
        case 'arrow': {
          const toRects = reg.toTarget ? this.safeTarget(reg.toTarget)?.rects || null : null;
          node = drawArrow(ctx, drawRects, toRects ? clipRectsToViewport(toRects, ctx.viewport) : null, false);
          break;
        }
        case 'path':
          node = drawPath(ctx, drawRects, reg.action.points);
          break;
        default:
          return;
      }
    } catch (e) {
      devLog('re-render draw failed:', e);
      node = null;
    }
    // ATOMIC SWAP — never remove the old node before the new one exists.
    // A null/failed redraw (e.g. the clipped rect shrank below a renderer's
    // minimum) used to leave the annotation REMOVED: the regression where the
    // scroll-attach ellipse vanished. Keeping the old node means the next
    // frame simply re-attempts when the target is drawable again.
    if (!node) return;
    const opacity = (reg.node as SVGElement | HTMLElement).style.opacity;
    const parent = reg.node.parentNode;
    const nextSibling = reg.node.nextSibling; // preserve z-order among annotations
    reg.node.remove();
    if (parent) {
      try {
        parent.insertBefore(node, nextSibling);
      } catch {
        parent.appendChild(node);
      }
    }
    const group = this.groups.find((g) => g.nodes.includes(reg.node));
    if (group) {
      const gi = group.nodes.indexOf(reg.node);
      group.nodes[gi] = node;
    }
    (node as SVGElement | HTMLElement).style.opacity = opacity || '1';
    const ri = this.registrations.indexOf(reg);
    if (ri >= 0) this.registrations[ri] = { ...reg, node, lastRects: rects };
  }

  private reclampCard(reg: Registration): void {
    // diagram card: keep it in a corner that does not cover the live target
    const card = reg.node as HTMLElement;
    if (!card.isConnected) return;
    const w = card.getBoundingClientRect().width || 320;
    const h = card.getBoundingClientRect().height || 250;
    const avoid = reg.lastRects ? unionRects(reg.lastRects) : null;
    const rect = placeDiagramCard({ w, h }, { w: window.innerWidth, h: window.innerHeight }, avoid);
    card.style.left = Math.round(rect.x) + 'px';
    card.style.top = Math.round(rect.y) + 'px';
  }

  private fadeOutRegistration(reg: Registration): void {
    try {
      (reg.node as SVGElement | HTMLElement).style.transition = 'opacity 300ms ease';
      (reg.node as SVGElement | HTMLElement).style.opacity = '0';
      const t = window.setTimeout(() => reg.node.remove(), 320);
      this.timers.push(t);
    } catch {
      try {
        reg.node.remove();
      } catch {
        /* already gone */
      }
    }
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
    this.registrations = [];
    if (this.visualCard) { this.visualCard.remove(); this.visualCard = null; }
    this.stopLoop();
    if (this.resizeObserver) {
      try {
        this.resizeObserver.disconnect();
      } catch {
        /* noop */
      }
    }
  }

  private stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private teardownObservers(): void {
    this.stopLoop();
    if (this.mutationObserver) {
      try {
        this.mutationObserver.disconnect();
      } catch {
        /* noop */
      }
      this.mutationObserver = null;
    }
    if (this.resizeObserver) {
      try {
        this.resizeObserver.disconnect();
      } catch {
        /* noop */
      }
      this.resizeObserver = null;
    }
    if (this.scrollListener) {
      window.removeEventListener('scroll', this.scrollListener, true);
      this.scrollListener = null;
    }
    clearTimeout(this.mutationDebounce);
  }

  /** Stream finished: everything played cleanly. */
  finish(): void {
    this.wakeSleeps();
    this.clearTimers();
    this.streamDone = true;
    const waiter = this.streamWaiter;
    if (waiter) { this.streamWaiter = null; waiter(); }
    this.setState('done');
    this.deps.caption.hide();
    this.deps.orb.setState('idle');
    this.running = false;
    // the session is over: the ink lingers briefly so the user can review
    // the final state, then fades out and clears (user: the highlights and
    // drawings used to stay on the page forever after the lesson)
    this.after(LINGER_BEFORE_CLEAR_MS, () => this.retireInk());
  }

  /** Fade all lesson ink out, then remove it — the post-lesson cleanup. */
  private retireInk(): void {
    const nodes: Element[] = [];
    for (const g of this.groups) for (const node of g.nodes) nodes.push(node);
    for (const reg of this.registrations) if (reg.node && !nodes.includes(reg.node)) nodes.push(reg.node);
    if (this.visualCard) nodes.push(this.visualCard);
    // the orb goes home with the cleanup, ready for the next ask
    this.deps.orb.goHome();
    if (!nodes.length) return;
    for (const node of nodes) {
      (node as SVGElement | HTMLElement).style.transition = 'opacity 900ms ease';
      (node as SVGElement | HTMLElement).style.opacity = '0';
    }
    window.setTimeout(() => this.clearDrawings(), 950);
  }

  /** The ask was sent: visible progress from the very first second (the
   * model's time-to-first-plan can be tens of seconds — silence reads as
   * dead). LESSON_START carries it from the SW for both ask paths. */
  announceWaiting(): void {
    this.deps.caption.show('Thinking about your question…');
    this.deps.orb.setState('thinking');
  }

  /** The teaching-plan line arrived: show what the lesson will cover while
   * the remaining steps generate (visible progress for the 45s window). */
  announcePlan(topic: string): void {
    if (!topic) return;
    this.deps.caption.show('Teaching: ' + topic);
    this.deps.orb.setState('thinking');
  }

  fail(error: string): void {
    this.wakeSleeps();
    this.clearTimers();
    this.streamDone = true;
    const waiter = this.streamWaiter;
    if (waiter) { this.streamWaiter = null; waiter(); }
    this.setState('interrupted');
    this.after(LINGER_BEFORE_CLEAR_MS, () => this.retireInk());
    this.deps.caption.show('Sorry — ' + error.slice(0, 60));
    this.after(4000, () => this.deps.caption.hide());
    this.deps.orb.setState('idle');
    this.running = false;
  }

  /** Stop EVERYTHING for the current run: bump the run id (every stale timer,
   * speech event and stream dispatch no-ops), cancel speech, clear timers and
   * drawings. Canonical cancellation — interrupt() and new-run adoption call
   * this. */
  stopAll(): void {
    this.runId++;
    this.wakeSleeps();
    this.clearTimers();
    this.streamDone = false; // a new run may stream again
    this.streamWaiter = null;
    if (this.currentUtterance) {
      try {
        this.currentUtterance.stop();
      } catch {
        /* noop */
      }
      this.currentUtterance = null;
    }
    this.clearDrawings();
  }

  /** User interrupt (Esc / new question): clean cancellation — timers, sleeps,
   * drawings, queue and ACTIVE AUDIO all go (section 7 / 11). The observers
   * and text index SURVIVE: the next lesson needs them. Full teardown happens
   * in destroy(). */
  interrupt(): void {
    this.stopAll();
    this.prefetches.clear(); // in-flight synthesis results are discarded
    this.queue = [];
    this.idx = 0;
    this.setState('interrupted');
    this.deps.caption.hide();
    this.deps.orb.setState('idle');
    this.running = false;
  }

  /** Overlay unmount: everything stops, observers disconnect. */
  destroy(): void {
    this.interrupt();
    this.teardownObservers();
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
