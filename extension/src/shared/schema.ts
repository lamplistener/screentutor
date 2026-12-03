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
export const Msg = z.discriminatedUnion('type', [
  z.object({ type: z.literal('TOGGLE_ORB') }),
  z.object({ type: z.literal('ASK'), question: z.string().min(1).max(500) }),
  z.object({ type: z.literal('LESSON_STEP'), step: Step }),
  z.object({ type: z.literal('LESSON_DONE') }),
  z.object({ type: z.literal('LESSON_ERROR'), error: z.string().max(300) }),
  z.object({ type: z.literal('INTERRUPT') }),
  z.object({ type: z.literal('CAPTURE') })
]);
export type Msg = z.infer<typeof Msg>;
