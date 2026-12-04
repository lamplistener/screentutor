// ScreenTutor overlay root: Shadow DOM host, SVG annotation layer, UI layer,
// the draggable orb and the caption pill. Page CSS cannot reach inside.
import { Orb } from './orb';
import { Caption } from './caption';
import { startSnip } from '../snip';
import { Player } from '../player/player';
import { buildPageMap, collectRedactRects, type PageMap } from '../pagemap/build';
import { LessonContextMessage, type LessonContext } from '../../shared/messages';
import { createTtsProvider, setPreferredVoice } from '../voice/tts';
import { applyRenderSettings } from './renderers/common';

export interface Overlay {
  unmount: () => void;
  player: Player;
}

/** Build the LessonContext the SW needs for a lesson: the PageMap for the
 * CURRENT viewport, credential-field rects, viewport/url/title. Returns the
 * PageMap itself too — the player holds it so lesson target ids keep
 * resolving through its WeakRef map. */
function buildLessonContext(): { context: LessonContext; pageMap: PageMap } {
  const pageMap = buildPageMap();
  return {
    context: {
      pageMap: pageMap.items,
      viewport: [window.innerWidth || 1280, window.innerHeight || 720],
      url: window.location.href,
      title: (document.title || '').slice(0, 200),
      redactRects: collectRedactRects()
    },
    pageMap
  };
}

export function mount(): Overlay {
  const host = document.createElement('div');
  host.id = 'screentutor-root';
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });

  const svgLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgLayer.setAttribute('width', String(window.innerWidth));
  svgLayer.setAttribute('height', String(window.innerHeight));
  svgLayer.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;overflow:visible;';
  const uiLayer = document.createElement('div');
  uiLayer.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;';

  const style = document.createElement('style');
  style.textContent = `
    .st-orb { pointer-events: auto; cursor: grab; }
    .st-caption { pointer-events: none; }
  `;
  shadow.append(style, svgLayer, uiLayer);
  document.documentElement.appendChild(host);

  const orb = new Orb(uiLayer);
  const caption = new Caption(uiLayer, orb);
  const player = new Player({ svgLayer, uiLayer, orb, caption, tts: createTtsProvider() });

  // options-page settings (INTEGRATION.md #3): inkColor/fadeOpacity drive the
  // renderers, voiceURI drives the local TTS fallback voice
  const applyStoredSettings = (stored: Record<string, unknown>): void => {
    applyRenderSettings({
      inkColor: typeof stored.inkColor === 'string' ? stored.inkColor : undefined,
      fadeOpacity: typeof stored.fadeOpacity === 'number' ? stored.fadeOpacity : undefined
    });
    setPreferredVoice(typeof stored.voiceURI === 'string' && stored.voiceURI ? stored.voiceURI : null);
  };
  void chrome.storage?.local
    ?.get(['inkColor', 'fadeOpacity', 'voiceURI'])
    .then(applyStoredSettings)
    .catch(() => {});
  const onStorageChanged = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string
  ): void => {
    if (area !== 'local') return;
    void chrome.storage.local
      .get(['inkColor', 'fadeOpacity', 'voiceURI'])
      .then(applyStoredSettings)
      .catch(() => {});
    void changes;
  };
  chrome.storage?.onChanged?.addListener(onStorageChanged);

  // the PageMap built for the latest question lives here so lesson target ids
  // keep resolving through its WeakRef map for the whole lesson
  let currentPageMap: PageMap | null = null;

  // ask from the orb: attach the LessonContext so the SW skips the round-trip
  orb.onAsk = (q, focusRect) => {
    const { context, pageMap } = buildLessonContext();
    currentPageMap = pageMap;
    player.setPageMap(pageMap);
    chrome.runtime.sendMessage({
      type: 'ASK',
      question: q,
      pageMap: context.pageMap,
      viewport: context.viewport,
      url: context.url,
      title: context.title,
      redactRects: context.redactRects,
      focusRect
    }).catch(() => {});
  };

  // double-click -> snip mode: drag a box, the ask scopes to that region
  orb.onSnipRequest = () => {
    startSnip(uiLayer, (result) => {
      if (result) orb.onAsk('explain what is inside the selected area', result.rect);
    });
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      player.interrupt();
      // INTEGRATION.md #2: a local interrupt leaves the SW stream running —
      // it would keep enqueueing steps. Tell the SW too.
      chrome.runtime.sendMessage({ type: 'INTERRUPT' }).catch(() => {});
    }
  };
  document.addEventListener('keydown', onKey, true);

  // the SW's lesson run id seen so far (drops stale, adopts newer)
  let swRun = -1;
  // the keepalive pinger: resets the SW's 30s idle timer while a lesson is
  // active, so the stream survives the model's silent generation windows
  let keepalive: number | null = null;
  const startKeepalive = () => {
    stopKeepalive();
    keepalive = window.setInterval(() => {
      void chrome.runtime.sendMessage({ type: 'KEEPALIVE' }).catch(() => {});
    }, 20_000);
  };
  const stopKeepalive = () => {
    if (keepalive !== null) { clearInterval(keepalive); keepalive = null; }
  };
  const onStep = (msg: unknown) => {
    const m = msg as { type?: string; step?: unknown; topic?: string; error?: string; runId?: number };
    // ONE run id: the SW stamps every LESSON_* message with its lesson run.
    // Stale runs drop; a NEWER run cancels everything from the old one first.
    if (typeof m.runId === 'number') {
      if (m.runId < swRun) return;
      if (m.runId > swRun) {
        swRun = m.runId;
        player.stopAll();
      }
    }
    if (m.type === 'LESSON_START') { startKeepalive(); player.announceWaiting(); }
    if (m.type === 'LESSON_PLAN') player.announcePlan(String((m as { topic?: string }).topic || ''));
    if (m.type === 'LESSON_STEP') player.enqueue(m.step);
    if (m.type === 'LESSON_DONE') { stopKeepalive(); player.finish(); }
    if (m.type === 'LESSON_ERROR') { stopKeepalive(); player.fail(String((m as { error?: string }).error || 'unknown error')); }
  };
  chrome.runtime.onMessage.addListener(onStep);
  // debug handle (CDP diagnostics): the live player's internals
  (window as unknown as { __stPlayer?: Player }).__stPlayer = player;

  // section 7: the SW pulls the LessonContext from this tab before capturing.
  // The response is synchronous (the PageMap walk is fast), and the PageMap is
  // kept alive so the lesson's target ids resolve against it.
  const onContextRequest = (
    msg: unknown,
    _sender: unknown,
    sendResponse: (r: unknown) => void
  ): boolean => {
    const m = msg as { type?: string };
    if (m?.type !== 'REQUEST_LESSON_CONTEXT') return false;
    try {
      const { context, pageMap } = buildLessonContext();
      currentPageMap = pageMap;
      player.setPageMap(pageMap);
      LessonContextMessage.parse({ type: 'LESSON_CONTEXT', context }); // self-check
      sendResponse({ type: 'LESSON_CONTEXT', context });
    } catch {
      sendResponse(null); // degrades to screenshot-only mode (section 8.7)
    }
    return false; // responded synchronously
  };
  chrome.runtime.onMessage.addListener(onContextRequest);

  const onResize = () => {
    svgLayer.setAttribute('width', String(window.innerWidth));
    svgLayer.setAttribute('height', String(window.innerHeight));
  };
  window.addEventListener('resize', onResize);

  return {
    player,
    unmount() {
      player.destroy();
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      chrome.runtime.onMessage.removeListener(onStep);
      chrome.runtime.onMessage.removeListener(onContextRequest);
      orb.destroy();
      caption.destroy();
      host.remove();
      void currentPageMap;
    }
  };
}
