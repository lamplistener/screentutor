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

const AnchorFields = { anchor: Target.optional() };

export const Action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('circle'), ...AnchorFields }),
  z.object({ type: z.literal('highlight'), ...AnchorFields }),
  z.object({ type: z.literal('arrow'), from: Target, to: Target }),
  z.object({ type: z.literal('badge'), n: z.number().int().min(1).max(9), ...AnchorFields }),
  z.object({ type: z.literal('label'), text: z.string().max(40), ...AnchorFields }),
  z.object({ type: z.literal('path'), of: z.string().min(1),
    points: z.array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])).min(2).max(40) }),
  z.object({ type: z.literal('diagram'), svg: z.string().max(6000), caption: z.string().max(80).optional() }),
  z.object({ type: z.literal('clear') })
]);
export type Action = z.infer<typeof Action>;

export const Step = z.object({
  narration: z.string().min(1).max(280),
  actions: z.array(Action).max(6).default([]),
  orbTarget: Target.optional()
});
export type Step = z.infer<typeof Step>;

export const LessonStreamLine = z.union([Step, z.object({ done: z.literal(true) })]);

export const LessonRequest = z.object({
  question: z.string().min(1).max(500),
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
    context: LessonContext.optional() }), // SW pulls via REQUEST_LESSON_CONTEXT when absent
  z.object({ type: z.literal('REQUEST_LESSON_CONTEXT') }),
  z.object({ type: z.literal('LESSON_CONTEXT'), context: LessonContext }),
  z.object({ type: z.literal('LESSON_STEP'), step: Step }),
  z.object({ type: z.literal('LESSON_DONE') }),
  z.object({ type: z.literal('LESSON_ERROR'), error: z.string().max(300) }),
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
  z.object({ type: z.literal('TTS_SPEAK'), text: z.string().min(1).max(1200),
    stepIndex: z.number().int().min(0) }),
  z.object({ type: z.literal('TTS_REPLY'), ok: z.boolean(), stepIndex: z.number().int().min(0),
    audioBase64: z.string().optional(), mimeType: z.string().optional(), error: z.string().max(200).optional() })
]);
export type Msg = z.infer<typeof Msg>;
export type LessonContext = z.infer<typeof LessonContext>;
