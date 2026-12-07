// ScreenTutor — shared schema (single source of truth for LLM output and
// cross-context messages). All LLM output validates through zod; unknown
// action types and unresolvable anchors are dropped silently (never throw
// into the player).
import { z } from 'zod';

export const Target = z.union([
  z.object({ target: z.string().min(1) }),
  z.object({ textMatch: z.string().min(2).max(160) }),
  z.object({ region: z.object({
    of: z.string().min(1),
    box: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)])
  }) }),
  z.object({ grid: z.string().regex(/^[A-J]([1-9]|10)$/), of: z.string().optional() })
]);
export type Target = z.infer<typeof Target>;

/** Action.cue: a verbatim substring of the step's spoken text. The player
 * fires the action when speech reaches the cue's char index; without word
 * events it fires at the start of the sentence containing the cue.
 * max 200: the proxy's pronunciation normalization may expand a <=120 input. */
const CueField = z.string().max(200).optional();

const AnchorFields = { anchor: Target.optional(), cue: CueField };

// --- teaching-card visuals (prompt v2) — the client renders the diff
// between consecutive visuals; indices clamp to values.length - 1 ---
export const ArrayVisual = z.object({
  values: z.array(z.union([z.number(), z.string().max(8)])).min(1).max(16),
  pointers: z.record(z.string().max(10), z.number().int().min(0)).optional(),
  target: z.union([z.number(), z.string().max(8)]).optional(),
  focus: z.array(z.number().int().min(0)).max(16).optional(),
  dim: z.array(z.number().int().min(0)).max(16).optional(),
  found: z.number().int().min(0).nullable().optional(),
  note: z.string().max(60).optional()
});
export type ArrayVisual = z.infer<typeof ArrayVisual>;

export const PlaneVisual = z.object({
  // the world bounds of the drawn Cartesian plane: [xMin, yMin, xMax, yMax]
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  // draw the z axis (a skewed projection) — for 3D vectors/dot products
  zAxis: z.boolean().optional(),
  // vectors drawn as arrows from `from` (default [0,0]) to x,y — labeled.
  // z is optional: with z set the renderer projects it onto the skewed axis
  vectors: z.array(z.object({
    name: z.string().max(12),
    x: z.number(),
    y: z.number(),
    z: z.number().optional(),
    from: z.tuple([z.number(), z.number(), z.number().optional()]).optional(),
    color: z.enum(['blue', 'red', 'green', 'yellow', 'purple']).optional()
  })).max(6).optional(),
  // labeled points
  points: z.array(z.object({
    name: z.string().max(12),
    x: z.number(),
    y: z.number(),
    z: z.number().optional(),
    color: z.enum(['blue', 'red', 'green', 'yellow', 'purple']).optional()
  })).max(6).optional(),
  // a shaded polygon (the parallelogram/triangle a cross product spans);
  // each point is [x, y] or [x, y, z]
  fill: z.object({
    points: z.array(z.union([
      z.tuple([z.number(), z.number()]),
      z.tuple([z.number(), z.number(), z.number()])
    ])).min(3).max(8),
    color: z.enum(['blue', 'red', 'green', 'yellow', 'purple']),
    label: z.string().max(24).optional()
  }).optional(),
  // an angle arc drawn between two NAMED vectors at their shared origin,
  // labeled (e.g. "cos θ = d1·d2 / |d1||d2|") — for dot-product lessons
  angle: z.object({
    between: z.tuple([z.string().max(12), z.string().max(12)]),
    label: z.string().max(40).optional(),
    color: z.enum(['blue', 'red', 'green', 'yellow', 'purple']).optional()
  }).optional(),
  // the flowing dot travels this world-space path, looping (e.g. the
  // perpendicular hop from a point to the line); each point [x,y] or [x,y,z]
  trace: z.object({
    path: z.array(z.union([
      z.tuple([z.number(), z.number()]),
      z.tuple([z.number(), z.number(), z.number()])
    ])).min(2).max(12),
    color: z.enum(['blue', 'red', 'green', 'yellow', 'purple']).optional()
  }).optional(),
  note: z.string().max(80).optional()
});
export type PlaneVisual = z.infer<typeof PlaneVisual>;

export const VisualAction = z.object({
  type: z.literal('visual'),
  kind: z.enum(['array', 'plane']), // new kinds ONLY after the client has a renderer
  data: z.union([ArrayVisual, PlaneVisual])
});

export const Action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('circle'), ...AnchorFields }),
  z.object({ type: z.literal('highlight'), ...AnchorFields }),
  z.object({ type: z.literal('arrow'), from: Target, to: Target, cue: CueField }),
  // the flowing dot: a glowing dot travels from -> to (straight), or ALONG A
  // VECTOR PATH (of + points in element-relative fractions) so it FOLLOWS the
  // actual shape of the wire/pipe on the diagram. One of the two forms required.
  z.object({ type: z.literal('flow'), from: Target.optional(), to: Target.optional(),
    of: z.string().min(1).optional(),
    points: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(2).max(40).optional(),
    cue: CueField }),
  z.object({ type: z.literal('badge'), n: z.number().int().min(1).max(9), ...AnchorFields }),
  z.object({ type: z.literal('label'), text: z.string().max(40), ...AnchorFields }),
  z.object({ type: z.literal('path'), of: z.string().min(1), cue: CueField,
    points: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(2).max(40) }),
  z.object({ type: z.literal('diagram'), svg: z.string().max(6000), caption: z.string().max(80).optional(), cue: CueField }),
  z.object({ type: z.literal('visual'), kind: z.literal('array'), data: ArrayVisual, cue: CueField }),
  z.object({ type: z.literal('clear'), cue: CueField })
]);
export type Action = z.infer<typeof Action>;

export const Step = z.object({
  // ONE string: the caption IS what the TTS reads (no separate narration).
  // max 600: the proxy's pronunciation normalization may expand a <=400 input.
  spoken: z.string().min(1).max(600),
  actions: z.array(Action).max(6).default([]),
  orbTarget: Target.optional()
});
export type Step = z.infer<typeof Step>;

export const LessonStreamLine = z.union([
  Step,
  z.object({ done: z.literal(true) }),
  // prompt v2: the teaching-plan line — accepted and ignored by the client
  z.object({ plan: z.record(z.string(), z.any()) })
]);

export const LessonRequest = z.object({
  question: z.string().min(1).max(500),
  level: z.enum(['beginner', 'intermediate', 'advanced']).default('beginner'),
  screenshotBase64: z.string(),
  pageMap: z.array(z.object({
    id: z.string(),
    tag: z.string(),
    text: z.string().max(200).optional(),
    rect: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    kind: z.enum(['text', 'image', 'chart', 'control'])
  })).max(150),
  viewport: z.tuple([z.number(), z.number()]),
  url: z.string(),
  title: z.string().max(200)
});
export type LessonRequest = z.infer<typeof LessonRequest>;

// --- cross-context messages (validated on receipt) ---
// The full protocol lives HERE (single source of truth); shared/messages.ts
// is the typed protocol layer re-exporting these + helper senders.
const LessonContext = z.object({
  pageMap: z.array(z.object({
    id: z.string(),
    tag: z.string(),
    text: z.string().max(200).optional(),
    rect: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    kind: z.enum(['text', 'image', 'chart', 'control'])
  })).max(150),
  viewport: z.tuple([z.number(), z.number()]),
  url: z.string(),
  title: z.string().max(200),
  // password-field / credential-hint rects to mask out of the screenshot
  // (brief section 14 privacy rule)
  redactRects: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).max(50).default([])
});

export const Msg = z.discriminatedUnion('type', [
  z.object({ type: z.literal('TOGGLE_ORB') }),
  z.object({ type: z.literal('ASK'), question: z.string().min(1).max(500),
    context: LessonContext.optional(),
    // region snip: crop the capture to this viewport-CSS-px rect [x,y,w,h]
    // and scope the lesson to it (the PageMap remaps to the crop)
    focusRect: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional() }), // SW pulls via REQUEST_LESSON_CONTEXT when absent
  z.object({ type: z.literal('LESSON_START'), runId: z.number().int().optional() }),
  z.object({ type: z.literal('REQUEST_LESSON_CONTEXT') }),
  z.object({ type: z.literal('LESSON_CONTEXT'), context: LessonContext }),
  z.object({ type: z.literal('LESSON_STEP'), step: Step, runId: z.number().int().optional() }),
  z.object({ type: z.literal('LESSON_DONE'), runId: z.number().int().optional() }),
  z.object({ type: z.literal('LESSON_ERROR'), error: z.string().max(300), runId: z.number().int().optional() }),
  z.object({ type: z.literal('INTERRUPT') }),
  z.object({ type: z.literal('CAPTURE') }),
  z.object({ type: z.literal('CAPTURE_REPLY'), ok: z.boolean(),
    base64: z.string().optional(), width: z.number().optional(), height: z.number().optional(),
    error: z.string().max(200).optional() }),
  z.object({ type: z.literal('STT_START') }),
  z.object({ type: z.literal('STT_STOP') }),
  z.object({ type: z.literal('STT_RESULT'), transcript: z.string().max(500), final: z.boolean() }),
  z.object({ type: z.literal('STT_ERROR'), error: z.string().max(200) }),
  z.object({ type: z.literal('GET_STATE') }),
  z.object({ type: z.literal('STATE'), state: z.enum(['idle', 'preparing', 'playing', 'done', 'interrupted']),
    detail: z.string().max(200).optional() }),
  z.object({ type: z.literal('LESSON_PLAN'), topic: z.string().max(80), runId: z.number().int().optional() }),
  z.object({ type: z.literal('TTS_SPEAK'), text: z.string().min(1).max(1200),
    stepIndex: z.number().int().min(0) }),
  z.object({ type: z.literal('TTS_REPLY'), ok: z.boolean(), stepIndex: z.number().int().min(0),
    audioBase64: z.string().optional(), mimeType: z.string().optional(), error: z.string().max(200).optional() })
]);
export type Msg = z.infer<typeof Msg>;
export type LessonContext = z.infer<typeof LessonContext>;
