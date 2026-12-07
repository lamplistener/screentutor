// ScreenTutor — typed cross-context message protocol (@manifestops lane).
// zod schemas for EVERY message that crosses a context boundary; validate on
// receipt (contract rule 2). LLM output shapes live in shared/schema.ts (the
// single source of truth) — this file imports them and adds the runtime
// protocol on top: lesson request context, capture replies, the offscreen STT
// host relay and popup state. If a schema.ts consolidation folds these into
// Msg, only the imports change here.
import { z } from 'zod';
import { Step, LessonRequest } from './schema';

export type { Step, LessonRequest };

// --- shared payload shapes ---

// Mirrors schema.ts LessonRequest.pageMap item (kept in sync; schema.ts wins
// on any disagreement — the final LessonRequest is re-validated before POST).
export const PageMapItem = z.object({
  id: z.string().min(1),
  tag: z.string().min(1),
  text: z.string().max(200).optional(),
  rect: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  kind: z.enum(['text', 'image', 'chart', 'control'])
});
export type PageMapItem = z.infer<typeof PageMapItem>;

export const Rect4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export type Rect4 = z.infer<typeof Rect4>;

// What the content script knows about the page: sent with ASK when available,
// pulled by the SW via REQUEST_LESSON_CONTEXT otherwise. redactRects are
// viewport-CSS-px rects of credential fields (password inputs etc.) that the
// SW masks out of the screenshot before upload (brief section 14).
export const LessonContext = z.object({
  pageMap: z.array(PageMapItem).max(150),
  viewport: z.tuple([z.number(), z.number()]),
  url: z.string().min(1),
  title: z.string().max(200),
  redactRects: z.array(Rect4).max(50).default([])
});
export type LessonContext = z.infer<typeof LessonContext>;

// --- messages ---

// content/popup -> SW. Context fields are optional: the SW pulls them from the
// tab when missing (keeps the popup path trivial and lets @chalk's PageMap
// land incrementally).
export const AskMessage = z.object({
  type: z.literal('ASK'),
  question: z.string().min(1).max(500),
  // Region snip (ChalkOverlay-style drag): crop the capture to this
  // viewport-CSS-px rect and scope the lesson to it. The SW remaps the
  // PageMap/redact/grid rects to the crop before the pipeline.
  focusRect: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  // Consolidated protocol shape (schema.ts Msg.ASK): the full LessonContext.
  // Validated here on receipt; the SW uses it directly when present.
  context: LessonContext.optional(),
  // Legacy flat fields (kept until @chalk's content + popup all send context).
  pageMap: z.array(PageMapItem).max(150).optional(),
  viewport: z.tuple([z.number(), z.number()]).optional(),
  url: z.string().optional(),
  title: z.string().max(200).optional(),
  redactRects: z.array(Rect4).max(50).optional()
});
export type AskMessage = z.infer<typeof AskMessage>;

// SW -> content: build the LessonContext now. Reply via sendResponse with a
// LessonContext (validated by the SW on receipt).
export const RequestLessonContext = z.object({ type: z.literal('REQUEST_LESSON_CONTEXT') });

// content -> SW (reply payload to REQUEST_LESSON_CONTEXT, or unsolicited with
// the same shape after a PageMap rebuild).
export const LessonContextMessage = z.object({
  type: z.literal('LESSON_CONTEXT'),
  context: LessonContext
});

// SW -> content (reply payload for CAPTURE: captureVisibleTab happens in the
// SW because activeTab is granted there).
export const CaptureReply = z.object({
  ok: z.boolean(),
  base64: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  error: z.string().max(300).optional()
});
export type CaptureReply = z.infer<typeof CaptureReply>;

// popup -> SW -> popup: lesson lifecycle status for the popup UI.
export const GetState = z.object({ type: z.literal('GET_STATE') });
export const StateReply = z.object({
  phase: z.enum(['idle', 'preparing', 'streaming']),
  lastError: z.string().max(300).optional()
});
export type StateReply = z.infer<typeof StateReply>;

// Phase 4 voice plumbing (brief section 11): the offscreen document hosts
// SpeechRecognition so the mic permission is granted once for the extension
// origin, not per website. Content (push-to-talk) -> SW -> offscreen; results
// relay back to the originating tab.
export const SttStart = z.object({ type: z.literal('STT_START'), tabId: z.number().int() });
export const SttStop = z.object({ type: z.literal('STT_STOP') });
export const SttResult = z.object({
  type: z.literal('STT_RESULT'),
  transcript: z.string().max(500),
  isFinal: z.boolean()
});
export const SttError = z.object({
  type: z.literal('STT_ERROR'),
  error: z.string().max(300),
  tabId: z.number().int().optional()
});
export type SttStart = z.infer<typeof SttStart>;
export type SttStop = z.infer<typeof SttStop>;
export type SttResult = z.infer<typeof SttResult>;
export type SttError = z.infer<typeof SttError>;

// TTS via the proxy (server POST /tts -> ilmu /audio/speech). Content asks
// the SW so the API key never reaches the extension (tech lead addition —
// schema.ts Msg carries the matching TTS_SPEAK/TTS_REPLY entries).
export const LessonPlanMessage = z.object({
  type: z.literal('LESSON_PLAN'),
  topic: z.string().max(80)
});
export type LessonPlanMessage = z.infer<typeof LessonPlanMessage>;

export const TtsSpeak = z.object({
  type: z.literal('TTS_SPEAK'),
  text: z.string().min(1).max(1200),
  stepIndex: z.number().int().min(0),
  // 'ilmu:*' — the cloud voice id passed to the TTS endpoint; absent = the
  // proxy/server default voice
  voice: z.string().max(40).optional()
});
export const TtsReply = z.object({
  type: z.literal('TTS_REPLY'),
  ok: z.boolean(),
  stepIndex: z.number().int().min(0),
  audioBase64: z.string().optional(),
  mimeType: z.string().optional(),
  error: z.string().max(200).optional()
});
export type TtsSpeak = z.infer<typeof TtsSpeak>;
export type TtsReply = z.infer<typeof TtsReply>;

// Content -> SW: user interrupted (Esc, orb click, new question). Aborts the
// stream + cancels timers; the content side clears drawings/audio itself.
export const InterruptMessage = z.object({ type: z.literal('INTERRUPT') });

// --- helpers ---

export function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * sendMessage to a tab with a sendResponse-style reply and a timeout. Resolves
 * with the parsed reply or null (no listener / timeout / runtime error).
 */
export function requestTab<T extends z.ZodTypeAny>(
  tabId: number,
  message: unknown,
  replySchema: T,
  timeoutMs = 3000
): Promise<z.infer<T> | null> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; resolve(null); }
    }, timeoutMs);
    chrome.tabs.sendMessage(tabId, message).then((raw) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const parsed = replySchema.safeParse(raw);
      resolve(parsed.success ? parsed.data : null);
    }).catch(() => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(null);
    });
  });
}

/** Fire-and-forget send to a tab; silently swallows "no receiver" errors. */
export function postTab(tabId: number | undefined, message: unknown): void {
  if (tabId == null) return;
  chrome.tabs.sendMessage(tabId, message).catch(() => {});
}

/** Fire-and-forget send over the runtime (SW <-> popup/offscreen). */
export function postRuntime(message: unknown): void {
  chrome.runtime.sendMessage(message).catch(() => {});
}
