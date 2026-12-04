// ScreenTutor — zod schema tests (section 9 of the brief).
// shared/schema.ts is the single source of truth; these tests lock its
// contract: what the LLM may emit, and what MUST be rejected or dropped.
// Per section 8.8: malformed lines are dropped silently — so every "reject"
// assertion here uses safeParse (never parse+throw).
import { describe, it, expect } from 'vitest';
import {
  Target, Action, Step, LessonStreamLine, LessonRequest, Msg
} from '../../extension/src/shared/schema';

describe('Target (section 8.2 — the four anchor forms)', () => {
  it('accepts a PageMap element id', () => {
    expect(Target.safeParse({ target: 'e14' }).success).toBe(true);
  });
  it('rejects an empty element id', () => {
    expect(Target.safeParse({ target: '' }).success).toBe(false);
  });
  it('accepts a textMatch phrase (2..160 chars)', () => {
    expect(Target.safeParse({ textMatch: 'half its maximal rate' }).success).toBe(true);
    const lo = 'a'.repeat(2);
    const hi = 'a'.repeat(160);
    expect(Target.safeParse({ textMatch: lo }).success).toBe(true);
    expect(Target.safeParse({ textMatch: hi }).success).toBe(true);
  });
  it('rejects textMatch below 2 or above 160 chars', () => {
    expect(Target.safeParse({ textMatch: 'a' }).success).toBe(false);
    expect(Target.safeParse({ textMatch: 'a'.repeat(161) }).success).toBe(false);
  });
  it('accepts a region with in-range fractions', () => {
    expect(Target.safeParse({ region: { of: 'e22', box: [0.1, 0.2, 0.5, 0.4] } }).success).toBe(true);
    expect(Target.safeParse({ region: { of: 'e22', box: [0, 0, 1, 1] } }).success).toBe(true);
  });
  it('rejects region fractions outside 0..1 and non-numbers', () => {
    expect(Target.safeParse({ region: { of: 'e22', box: [-0.1, 0.2, 0.5, 0.4] } }).success).toBe(false);
    expect(Target.safeParse({ region: { of: 'e22', box: [0.1, 0.2, 0.5, 1.1] } }).success).toBe(false);
    expect(Target.safeParse({ region: { of: 'e22', box: ['0.1', 0.2, 0.5, 0.4] } }).success).toBe(false);
    expect(Target.safeParse({ region: { of: 'e22', box: [0.1, 0.2, 0.5] } }).success).toBe(false);
  });
  it('accepts grid cells A1..J10, optionally scoped to an element', () => {
    for (const g of ['A1', 'A10', 'J1', 'J10', 'D4', 'E5']) {
      expect(Target.safeParse({ grid: g }).success, g).toBe(true);
      expect(Target.safeParse({ grid: g, of: 'e2' }).success, g).toBe(true);
    }
  });
  it('rejects malformed grid cells (never pixel coordinates)', () => {
    for (const g of ['K1', 'A0', 'A11', 'd4', 'D', '4', 'D4 ', 'DD4', '']) {
      expect(Target.safeParse({ grid: g }).success, JSON.stringify(g)).toBe(false);
    }
  });
});

describe('Action (section 9 — discriminated union, all 8 types)', () => {
  const ok = (a: unknown) => Action.safeParse(a).success;

  it('accepts every action type with a valid anchor', () => {
    expect(ok({ type: 'circle', anchor: { target: 'e14' } })).toBe(true);
    expect(ok({ type: 'highlight', anchor: { textMatch: 'enzyme' } })).toBe(true);
    expect(ok({ type: 'arrow', from: { target: 'e1' }, to: { target: 'e2' } })).toBe(true);
    expect(ok({ type: 'badge', n: 1, anchor: { target: 'e1' } })).toBe(true);
    expect(ok({ type: 'label', text: 'saturation', anchor: { target: 'e1' } })).toBe(true);
    expect(ok({ type: 'path', of: 'e2', points: [[0.1, 0.75], [0.5, 0.35]] })).toBe(true);
    expect(ok({ type: 'diagram', svg: '<svg viewBox="0 0 320 220"></svg>', caption: 'active site' })).toBe(true);
    expect(ok({ type: 'clear' })).toBe(true);
  });
  it('anchor is optional on anchored actions (may resolve later / be dropped)', () => {
    expect(ok({ type: 'circle' })).toBe(true);
    expect(ok({ type: 'highlight' })).toBe(true);
    expect(ok({ type: 'badge', n: 2 })).toBe(true);
    expect(ok({ type: 'label', text: 'hi' })).toBe(true);
  });
  it('rejects unknown action types (dropped silently per 8.8, never thrown)', () => {
    expect(ok({ type: 'explode', anchor: { target: 'e1' } })).toBe(false);
    expect(ok({ type: 'CLICK', anchor: { target: 'e1' } })).toBe(false);
  });
  it('arrow requires BOTH endpoints', () => {
    expect(ok({ type: 'arrow', from: { target: 'e1' } })).toBe(false);
    expect(ok({ type: 'arrow', to: { target: 'e2' } })).toBe(false);
    expect(ok({ type: 'arrow', from: { target: 'e1' }, to: { textMatch: 'x'.repeat(3) } })).toBe(true);
  });
  it('badge n is an integer 1..9', () => {
    for (const n of [1, 5, 9]) expect(ok({ type: 'badge', n })).toBe(true);
    for (const n of [0, 10, 1.5, -1, '3']) expect(ok({ type: 'badge', n })).toBe(false);
  });
  it('label text is capped at 40 chars and required', () => {
    expect(ok({ type: 'label', text: 'x'.repeat(40) })).toBe(true);
    expect(ok({ type: 'label', text: 'x'.repeat(41) })).toBe(false);
    expect(ok({ type: 'label' })).toBe(false);
  });
  it('path needs an element, 2..40 in-range points', () => {
    expect(ok({ type: 'path', of: 'e2', points: [[0, 0], [1, 1]] })).toBe(true);
    expect(ok({ type: 'path', of: 'e2', points: [[0, 0]] })).toBe(false);
    expect(ok({ type: 'path', of: 'e2', points: Array.from({ length: 41 }, (_, i) => [i / 41, 0.5]) })).toBe(false);
    expect(ok({ type: 'path', of: 'e2', points: [[0, 0], [1.2, 0.5]] })).toBe(false);
    expect(ok({ type: 'path', points: [[0, 0], [1, 1]] })).toBe(false);
  });
  it('diagram svg is capped at 6000 chars; caption optional, max 80', () => {
    const svg = (n: number) => `<svg>${'x'.repeat(n)}</svg>`;
    expect(ok({ type: 'diagram', svg: svg(5900) })).toBe(true);
    expect(ok({ type: 'diagram', svg: svg(6100) })).toBe(false);
    expect(ok({ type: 'diagram', svg: '<svg/>', caption: 'c'.repeat(80) })).toBe(true);
    expect(ok({ type: 'diagram', svg: '<svg/>', caption: 'c'.repeat(81) })).toBe(false);
  });
  it('clear takes no payload but rejects unexpected extras? — no: zod strips unknown keys', () => {
    // zod objects strip unknown keys by default; the contract requirement is
    // only that unknown ACTION TYPES are dropped, so extras are tolerated.
    expect(ok({ type: 'clear', whatever: 1 })).toBe(true);
  });
});

describe('Step (section 9)', () => {
  const step = (over: Record<string, unknown>) => Step.safeParse(Object.assign({ spoken: 'ok' }, over));
  it('accepts a valid step with actions and orbTarget', () => {
    const r = Step.safeParse({
      spoken: 'Two sentences max, spoken aloud.',
      actions: [{ type: 'circle', anchor: { target: 'e1' } }],
      orbTarget: { target: 'e1' }
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.actions).toHaveLength(1);
  });
  it('defaults actions to [] and allows omitting orbTarget', () => {
    const r = Step.safeParse({ spoken: 'the caption and the speech are one string' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.actions).toEqual([]);
    expect(r.success && r.data.orbTarget).toBeUndefined();
  });
  it('spoken is required, 1..600 chars (the ONE string: caption === speech)', () => {
    expect(step({ spoken: '' }).success).toBe(false);
    expect(step({ spoken: 'x'.repeat(600) }).success).toBe(true);
    expect(step({ spoken: 'x'.repeat(601) }).success).toBe(false);
    // spoken truly required (base object without it must fail)
    expect(Step.safeParse({ actions: [] }).success).toBe(false);
    expect(Step.safeParse({}).success).toBe(false);
  });
  it('actions carry an optional cue (substring of spoken)', () => {
    expect(Step.safeParse({ spoken: 'look here', actions: [{ type: 'clear', cue: 'look' }] }).success).toBe(true);
    expect(Step.safeParse({ spoken: 'look here', actions: [{ type: 'clear', cue: 'x'.repeat(201) }] }).success).toBe(false);
  });
  it('max 6 actions per step', () => {
    const six = Array.from({ length: 6 }, () => ({ type: 'clear' }));
    const seven = Array.from({ length: 7 }, () => ({ type: 'clear' }));
    expect(step({ actions: six }).success).toBe(true);
    expect(step({ actions: seven }).success).toBe(false);
  });
  it('a step with an unknown action type fails validation as a whole (8.8: dropped silently)', () => {
    // The player must skip the WHOLE malformed step at the boundary — the
    // narration must still survive if OTHER steps parse (covered by stream
    // handling tests later). Here: safeParse, never parse-and-throw.
    const r = step({ actions: [{ type: 'explode' }] });
    expect(r.success).toBe(false);
  });
});

describe('LessonStreamLine (NDJSON transport, section 9)', () => {
  it('accepts a Step line and the {done:true} terminator', () => {
    expect(LessonStreamLine.safeParse({ spoken: 'hi', actions: [] }).success).toBe(true);
    expect(LessonStreamLine.safeParse({ done: true }).success).toBe(true);
  });
  it('rejects {done:false} and empty lines; a bare spoken line IS a valid Step (actions default [])', () => {
    expect(LessonStreamLine.safeParse({ done: false }).success).toBe(false);
    expect(LessonStreamLine.safeParse({}).success).toBe(false);
    // narration-only lines FAIL the client schema now — the proxy maps them to spoken
    expect(LessonStreamLine.safeParse({ narration: 'hi' }).success).toBe(false);
    expect(LessonStreamLine.safeParse({ spoken: 'hi' }).success).toBe(true);
  });
});

describe('LessonRequest (section 7 payload to the proxy)', () => {
  const valid = () => ({
    question: 'explain this graph',
    screenshotBase64: 'aGVsbG8=',
    pageMap: [{ id: 'e1', tag: 'h1', text: 'Title', rect: [10, 10, 200, 40], kind: 'text' }],
    viewport: [1280, 800],
    url: 'https://example.com/a',
    title: 'Example'
  });
  it('accepts a well-formed request', () => {
    expect(LessonRequest.safeParse(valid()).success).toBe(true);
  });
  it('caps pageMap at 150 items', () => {
    const r = valid();
    (r.pageMap as unknown[]).push(...Array.from({ length: 150 }, (_, i) => ({
      id: 'x' + i, tag: 'p', rect: [0, 0, 1, 1], kind: 'text'
    })));
    expect(r.pageMap.length).toBe(151);
    expect(LessonRequest.safeParse(r).success).toBe(false);
  });
  it('rejects unknown pageMap kinds and wrong viewport arity', () => {
    const bad = valid() as Record<string, unknown>;
    (bad.pageMap as unknown[])[0] = { id: 'e1', tag: 'h1', rect: [0, 0, 1, 1], kind: 'bogus' };
    expect(LessonRequest.safeParse(bad).success).toBe(false);
    const badVp = valid() as Record<string, unknown>;
    badVp.viewport = [1280];
    expect(LessonRequest.safeParse(badVp).success).toBe(false);
  });
  it('rejects an empty question and overlong titles', () => {
    const r1 = valid() as Record<string, unknown>;
    r1.question = '';
    expect(LessonRequest.safeParse(r1).success).toBe(false);
    const r2 = valid() as Record<string, unknown>;
    r2.title = 't'.repeat(201);
    expect(LessonRequest.safeParse(r2).success).toBe(false);
  });
});

describe('Msg (cross-context protocol, validated on receipt)', () => {
  it('accepts the known message types', () => {
    for (const m of [
      { type: 'TOGGLE_ORB' },
      { type: 'ASK', question: 'explain this' },
      { type: 'LESSON_STEP', step: { spoken: 'hi', actions: [] } },
      { type: 'LESSON_DONE' },
      { type: 'LESSON_ERROR', error: 'boom' },
      { type: 'INTERRUPT' },
      { type: 'CAPTURE' }
    ]) {
      expect(Msg.safeParse(m).success, JSON.stringify(m)).toBe(true);
    }
  });
  it('rejects unknown or malformed messages', () => {
    expect(Msg.safeParse({ type: 'NAVIATE', url: 'https://evil' }).success).toBe(false);
    expect(Msg.safeParse({ type: 'ASK' }).success).toBe(false);
    expect(Msg.safeParse({}).success).toBe(false);
    // no pixel-coordinate or arbitrary-payload smuggling through the pipe
    expect(Msg.safeParse({ type: 'LESSON_STEP', step: { spoken: 'hi', actions: [{ type: 'px', x: 412 }] } }).success).toBe(false);
  });
});
