// ScreenTutor background SW (@manifestops lane): message router, hotkey,
// capture + proxy lesson streaming (NDJSON), offscreen STT relay, popup state.
// Every message is zod-validated on receipt (contract rule 2). Lesson flow
// (brief section 7): ASK -> pull LessonContext from the tab -> captureVisibleTab
// (activeTab granted by the user gesture) -> downscale + redact -> POST the
// validated LessonRequest to the proxy -> forward each validated Step to the
// tab -> LESSON_DONE / LESSON_ERROR. New questions and INTERRUPT abort the
// current stream cleanly; a 20s first-step timeout prevents stuck states.
import { LessonRequest, Step } from '../shared/schema';
import {
  TtsSpeak,
  AskMessage,
  CaptureReply,
  InterruptMessage,
  LessonContext,
  LessonContextMessage,
  StateReply,
  SttError,
  SttResult,
  SttStart,
  SttStop,
  GetState,
  requestTab,
  postTab
} from '../shared/messages';
import { captureScreenshot, captureFromBase64 } from './capture';
import { streamLesson, type LessonStreamHandle } from './llm';
import { proxyAlive } from '../shared/direct';

const DEFAULT_BACKEND_URL = 'https://screentutor-proxy.screentutor-proxy.workers.dev'; // the Cloudflare Worker — HTTPS, key in the Worker's secrets
const CONTEXT_TIMEOUT_MS = 3000;

type Phase = 'idle' | 'preparing' | 'streaming';
let phase: Phase = 'idle';
let lastError: string | undefined;
let lessonTabId: number | undefined;
let currentStream: LessonStreamHandle | undefined;
let directControllers: AbortController[] = [];
let fixtureActive = false;
let sttTabId: number | undefined;
let offscreenCreating: Promise<void> | null = null;
/** ONE run id per lesson ask: every forwarded LESSON_* message carries it and
 * the client drops messages (and timers/speech events) from older runs. A new
 * question increments it AND aborts the old stream. */
let lessonRunId = 0;

/* ---------- settings ---------- */

async function getBackendUrl(): Promise<string> {
  const stored = await chrome.storage.local.get('backendUrl');
  return typeof stored.backendUrl === 'string' && stored.backendUrl.trim()
    ? stored.backendUrl.trim()
    : DEFAULT_BACKEND_URL;
}

async function getInstallId(): Promise<string> {
  const stored = await chrome.storage.local.get('installId');
  if (typeof stored.installId === 'string' && stored.installId) return stored.installId;
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ installId: id });
  return id;
}

async function isFixtureMode(): Promise<boolean> {
  const stored = await chrome.storage.local.get('fixtureMode');
  return stored.fixtureMode === true;
}

const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
type LessonLevel = (typeof LEVELS)[number];

/** Lesson depth for the proxy prompt (schema.ts LessonRequest.level). */
async function getLessonLevel(): Promise<LessonLevel> {
  const stored = await chrome.storage.local.get('lessonLevel');
  const value = stored.lessonLevel;
  return typeof value === 'string' && (LEVELS as readonly string[]).includes(value)
    ? (value as LessonLevel)
    : 'beginner';
}

/* ---------- lesson lifecycle ---------- */

function interruptLesson(): void {
  lessonRunId++;
  currentStream?.abort();
  currentStream = undefined;
  for (const c of directControllers) { try { c.abort(); } catch { /* noop */ } }
  directControllers = [];
  fixtureActive = false;
  phase = 'idle';
}

function finishLesson(tabId: number | undefined, error?: string): void {
  currentStream = undefined;
  phase = 'idle';
  if (error !== undefined) lastError = error;
  if (error === undefined) {
    postTab(tabId, { type: 'LESSON_DONE', runId: lessonRunId });
  } else {
    postTab(tabId, { type: 'LESSON_ERROR', error: error.slice(0, 300), runId: lessonRunId });
  }
}

/**
 * ASK, from the popup (no sender.tab) or the content script (sender.tab).
 * Resolves the target tab, pulls missing LessonContext, captures, streams.
 */
async function handleAsk(msg: AskMessage, senderTabId: number | undefined): Promise<void> {
  interruptLesson(); // a new question always interrupts (brief section 7)
  const tabId = senderTabId ?? (await activeTabId());
  if (tabId == null) return;
  lessonTabId = tabId;
  phase = 'preparing';
  lastError = undefined;
  // visible progress from the first second: the tab shows the thinking state
  // while the context pull + capture + the model's first plan all run
  lessonRunId++;
  postTab(tabId, { type: 'LESSON_START', runId: lessonRunId });

  if (await isFixtureMode()) {
    runFixtureLesson(tabId, msg.question);
    return;
  }

  try {
    // 1. Lesson context — prefer the consolidated ASK shape (schema.ts Msg:
    //    {question, context}), fall back to legacy flat fields, else pull from
    //    the tab. A missing context degrades to screenshot-only mode (brief
    //    section 8.7), it never blocks the lesson.
    let context: LessonContext | null = null;
    if (msg.context) {
      context = msg.context; // validated on receipt by AskMessage
    } else if (msg.pageMap || msg.viewport || msg.url || msg.title || msg.redactRects) {
      const merged = LessonContext.safeParse({
        pageMap: msg.pageMap ?? [],
        viewport: msg.viewport ?? [1280, 800],
        url: msg.url ?? '',
        title: msg.title ?? '',
        redactRects: msg.redactRects ?? []
      });
      if (merged.success) context = merged.data;
    }
    if (!context) {
      const pulled = await requestTab(tabId, { type: 'REQUEST_LESSON_CONTEXT' }, LessonContextMessage, CONTEXT_TIMEOUT_MS);
      context = pulled?.context ?? null;
    }

    // 2. Capture + downscale + credential masking (throws with a friendly
    //    message when activeTab was not granted). Redact rects arrive as
    //    [x, y, w, h] tuples from the protocol; capture wants objects.
    //    DEV BYPASS: storage 'devScreenshot' (base64) replaces the live
    //    capture so the pipeline can be exercised from automation without
    //    an activeTab gesture (tech-lead integration aid; production flow
    //    is unchanged).
    // Region snip: crop the capture to the focus rect and scope EVERYTHING to
    // it — the PageMap items intersect the rect and shift to crop-local
    // coords, redact rects shift, grid targets shift; the capture pipeline
    // then runs on the crop exactly as on a full page, so the burned grid
    // cells and the model's grid arrows land on the cropped diagram.
    const focus = msg.focusRect;
    if (focus && context) {
      const [fx, fy, fw, fh] = focus;
      const intersects = (r: [number, number, number, number]) =>
        r[0] < fx + fw && r[0] + r[2] > fx && r[1] < fy + fh && r[1] + r[3] > fy;
      context = {
        ...context,
        pageMap: context.pageMap
          .filter((p) => intersects(p.rect))
          .map((p) => ({ ...p, rect: [p.rect[0] - fx, p.rect[1] - fy, p.rect[2], p.rect[3]] as [number, number, number, number] })),
        viewport: [Math.round(fw), Math.round(fh)],
        redactRects: context.redactRects
          .filter((r) => intersects(r))
          .map((r) => [r[0] - fx, r[1] - fy, r[2], r[3]] as [number, number, number, number])
      };
    }
    const redactRects = (context?.redactRects ?? []).map(([x, y, w, h]) => ({ x, y, w, h }));
    // Grid burn targets: chart/image PageMap items (brief section 8.4) — the
    // model references them with {"grid":"D4","of":"<id>"}; capped to keep
    // the screenshot readable and the payload sane.
    const gridTargets = (context?.pageMap ?? [])
      .filter((p) => p.kind === 'chart' || p.kind === 'image')
      .slice(0, 8)
      .map((p) => ({ id: p.id, rect: p.rect }));
    // DEV BYPASS: storage 'devScreenshot' (base64/data URL) replaces the live
    // capture so automation can exercise the pipeline without an activeTab
    // gesture (tech-lead integration aid) — routed through the SAME
    // downscale/redact/grid-burn pipeline as production.
    // DEV BYPASS: only when BOTH devMode and devScreenshot are set — a stale
    // devScreenshot alone hijacked a REAL user snip once (the capture cropped
    // the OLD automation screenshot instead of the live tab). The QA harness
    // sets both; production never does.
    const devStored = await chrome.storage.local.get(['devScreenshot', 'devMode']);
    const shot = devStored.devMode === true &&
      typeof devStored.devScreenshot === 'string' && devStored.devScreenshot.length > 500
      ? await captureFromBase64(
          devStored.devScreenshot,
          { w: context?.viewport[0] ?? 0, h: context?.viewport[1] ?? 0 },
          redactRects,
          gridTargets,
          focus
        )
      : await captureScreenshot(
          { w: context?.viewport[0] ?? 0, h: context?.viewport[1] ?? 0 },
          redactRects,
          gridTargets,
          focus
        );

    // 3. Validate the full wire payload before it leaves the extension.
    const candidate = LessonRequest.safeParse({
      question: msg.question,
      level: await getLessonLevel(),
      screenshotBase64: shot.base64,
      pageMap: context?.pageMap ?? [],
      viewport: context?.viewport ?? [1280, 800],
      url: context?.url ?? '',
      title: context?.title ?? ''
    });
    if (!candidate.success) {
      throw new Error('Internal: lesson request failed validation — ' +
        candidate.error.issues.slice(0, 3).map((i) => i.message).join('; '));
    }

    // 4. Stream: the hosted proxy first; if it is unreachable AND the user
    // configured their own key (BYO), fall back to the direct LLM call.
    const streamRun = lessonRunId;
    phase = 'streaming';
    const [proxyUrl, installId, byok] = await Promise.all([
      getBackendUrl(), getInstallId(), chrome.storage.local.get(['byok'])
    ]);
    const byokCfg = (byok.byok as { enabled?: boolean; apiKey?: string; baseUrl?: string; model?: string; ttsModel?: string; ttsVoice?: string } | undefined);
    const useDirect = !await proxyAlive(proxyUrl) && byokCfg?.enabled === true && typeof byokCfg.apiKey === 'string' && byokCfg.apiKey.length > 10;
    const handlers = {
      onPlan: (topic: string) => {
        if (streamRun !== lessonRunId) return; // stale stream line: drop
        postTab(tabId, { type: 'LESSON_PLAN', topic, runId: streamRun });
      },
      onStep: (step: import('../shared/schema').Step) => {
        if (streamRun !== lessonRunId) return; // stale stream line: drop
        postTab(tabId, { type: 'LESSON_STEP', step, runId: streamRun });
      },
      onDone: () => {
        if (streamRun !== lessonRunId) return;
        finishLesson(tabId);
      },
      onError: (error: string) => {
        if (streamRun !== lessonRunId) return;
        finishLesson(tabId, error);
      }
    };
    if (useDirect && byokCfg) {
      const controller = new AbortController();
      directControllers.push(controller);
      const { streamLessonDirect } = await import('../shared/direct');
      void streamLessonDirect(
        {
          enabled: true,
          apiKey: byokCfg.apiKey!,
          baseUrl: byokCfg.baseUrl || 'https://api.ilmu.ai/v1',
          model: byokCfg.model || 'ilmu-glm-5.3-flash',
          ttsModel: byokCfg.ttsModel,
          ttsVoice: byokCfg.ttsVoice
        },
        candidate.data,
        handlers,
        controller.signal
      ).finally(() => {
        directControllers = directControllers.filter((c) => c !== controller);
        if (streamRun === lessonRunId && phase === 'streaming') finishLesson(tabId);
      });
      return;
    }
    currentStream = streamLesson({
      proxyUrl,
      request: candidate.data,
      installId,
      handlers: {
        onPlan: (topic, lid) => {
          if (streamRun !== lessonRunId) return; // stale stream line: drop
          postTab(tabId, { type: 'LESSON_PLAN', topic, runId: streamRun });
        },
        onStep: (step, lid) => {
          if (streamRun !== lessonRunId) return; // stale stream line: drop
          postTab(tabId, { type: 'LESSON_STEP', step, runId: streamRun });
        },
        onDone: () => {
          if (streamRun !== lessonRunId) return;
          finishLesson(tabId);
        },
        onError: (error) => {
          if (streamRun !== lessonRunId) return;
          finishLesson(tabId, error);
        }
      }
    });
  } catch (err) {
    finishLesson(tabId, String((err as Error).message || err));
  }
}

/* ---------- fixture lesson (QA path, off by default) ---------- */

const FIXTURE_STEPS: Array<Record<string, unknown>> = [
  { spoken: 'Here is your page. Watch this line — it is the key part.',
    actions: [{ type: 'highlight', anchor: { textMatch: 'enzyme' } }] },
  { spoken: 'I marked the heading with a circle and numbered it.',
    actions: [{ type: 'circle', anchor: { textMatch: 'Halogenation' } }, { type: 'badge', n: 1, anchor: { textMatch: 'Halogenation' } }] },
  { spoken: 'And a label for the main idea.',
    actions: [{ type: 'label', text: 'key idea', anchor: { textMatch: 'bromine' } }] }
];

/** Old Phase-0 fixture, now behind chrome.storage 'fixtureMode' (default off)
 *  so the overlay pipeline stays testable without the proxy. */
async function runFixtureLesson(tabId: number, _question: string): Promise<void> {
  fixtureActive = true;
  phase = 'streaming';
  for (const raw of FIXTURE_STEPS) {
    const step = Step.safeParse(raw);
    if (!step.success) continue;
    postTab(tabId, { type: 'LESSON_STEP', step: step.data });
    await new Promise((r) => setTimeout(r, 3800));
    if (!fixtureActive) return; // INTERRUPT arrived
  }
  if (fixtureActive) finishLesson(tabId);
}

/* ---------- offscreen STT host (Phase 4 plumbing) ---------- */

async function ensureOffscreenDocument(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length > 0) return;
  if (!offscreenCreating) {
    offscreenCreating = chrome.offscreen.createDocument({
      url: 'background/offscreen/stt.html',
      reasons: ['USER_MEDIA'],
      justification: 'Host SpeechRecognition so the microphone permission is granted once for the extension origin, not per website (brief section 11).'
    }).then(() => { offscreenCreating = null; }).catch((err) => {
      offscreenCreating = null;
      throw err;
    });
  }
  await offscreenCreating;
}

/* ---------- router ---------- */

function activeTabId(): Promise<number | undefined> {
  return chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => tab?.id);
}

chrome.commands?.onCommand?.addListener((command) => {
  if (command === 'toggle-orb') {
    activeTabId().then((tabId) => postTab(tabId, { type: 'TOGGLE_ORB' }));
  }
});

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  const obj = (raw ?? {}) as { type?: string };
  switch (obj.type) {
    case 'ASK': {
      const msg = AskMessage.safeParse(raw);
      if (!msg.success) return false;
      handleAsk(msg.data, sender.tab?.id).catch(() => {});
      return false; // steps stream via LESSON_STEP messages
    }
    case 'KEEPALIVE': {
      // the content pings every 20s during a lesson: each message resets the
      // SW's 30s idle timer, so the stream survives the model's 60-200s
      // silent generation windows (the SW was dying mid-stream — the lesson
      // showed the plan then nothing)
      sendResponse({ ok: true });
      return false;
    }
    case 'INTERRUPT': {
      if (InterruptMessage.safeParse(raw).success) interruptLesson();
      return false;
    }
    case 'CAPTURE': {
      // Debug/QA path: hand the (downscaled) screenshot to callers.
      captureScreenshot({ w: 0, h: 0 }, []).then((shot) => {
        const reply = CaptureReply.safeParse({ ok: true, base64: shot.base64, width: shot.width, height: shot.height });
        sendResponse(reply.success ? reply.data : { ok: false, error: 'capture reply failed validation' });
      }).catch((err) => {
        sendResponse({ ok: false, error: String((err as Error).message || err).slice(0, 300) });
      });
      return true; // async sendResponse
    }
    case 'TTS_SPEAK': {
      const msg = TtsSpeak.safeParse(raw);
      if (!msg.success) return false;
      getBackendUrl().then(async (proxyUrl) => {
        const voicePref = await chrome.storage.local.get('voiceURI').then((v) => (typeof v.voiceURI === 'string' ? v.voiceURI : ''));
        const ilmuVoice = voicePref.startsWith('ilmu:') ? voicePref.slice(5) : undefined;
        const alive = await proxyAlive(proxyUrl).catch(() => false);
        const stored = await chrome.storage.local.get(['byok']);
        const cfg = stored.byok as { enabled?: boolean; apiKey?: string; baseUrl?: string; model?: string; ttsModel?: string; ttsVoice?: string } | undefined;
        if (!alive && cfg?.enabled === true && cfg.apiKey) {
          const { ttsDirect } = await import('../shared/direct');
          return ttsDirect({ enabled: true, apiKey: cfg.apiKey, baseUrl: cfg.baseUrl || 'https://api.ilmu.ai/v1', model: cfg.model || 'ilmu-glm-5.3-flash', ttsModel: cfg.ttsModel, ttsVoice: ilmuVoice || cfg.ttsVoice }, msg.data.text);
        }
        return fetch(proxyUrl.replace(/\/+$/, '') + '/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: msg.data.text, voice: ilmuVoice })
        }).then(async (r) => r.json().catch(() => ({ ok: false, error: 'bad proxy response' })));
      })
        .then(async (data) => {
          // the proxy path above already parses its response; the direct
          // path returns the parsed object too — data IS the reply
          sendResponse({
            type: 'TTS_REPLY', stepIndex: msg.data.stepIndex,
            ok: Boolean(data.ok), audioBase64: data.audioBase64,
            mimeType: data.mimeType, error: data.error ? String(data.error).slice(0, 200) : undefined
          });
        })
        .catch((err) => {
          sendResponse({ type: 'TTS_REPLY', stepIndex: msg.data.stepIndex, ok: false, error: String((err as Error).message || err).slice(0, 200) });
        });
      return true; // async sendResponse
    }
    case 'GET_STATE': {
      if (!GetState.safeParse(raw).success) return false;
      const state = StateReply.safeParse({ phase, lastError });
      sendResponse(state.success ? state.data : { phase: 'idle' });
      return false; // sync response
    }
    case 'STT_START': {
      const msg = SttStart.safeParse(raw);
      if (!msg.success) return false;
      sttTabId = msg.data.tabId;
      ensureOffscreenDocument()
        .then(() => chrome.runtime.sendMessage({ type: 'STT_START', tabId: msg.data.tabId }).catch(() => {}))
        .catch((err) => {
          postTab(sttTabId, { type: 'STT_ERROR', error: 'Voice input unavailable: ' + String((err as Error).message || err).slice(0, 200) });
        });
      return false;
    }
    case 'STT_STOP': {
      if (!SttStop.safeParse(raw).success) return false;
      chrome.runtime.sendMessage({ type: 'STT_STOP' }).catch(() => {});
      return false;
    }
    case 'STT_RESULT': {
      const msg = SttResult.safeParse(raw);
      if (!msg.success) return false;
      postTab(sttTabId, { type: 'STT_RESULT', transcript: msg.data.transcript, isFinal: msg.data.isFinal });
      return false;
    }
    case 'STT_ERROR': {
      const msg = SttError.safeParse(raw);
      if (!msg.success) return false;
      postTab(msg.data.tabId ?? sttTabId, { type: 'STT_ERROR', error: msg.data.error });
      return false;
    }
    default:
      return false;
  }
});
