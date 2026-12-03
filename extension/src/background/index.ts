// ScreenTutor background SW: message router, hotkey toggle, capture + proxy
// lesson streaming (NDJSON, one Step per line) — Phase 3 wires the real call.
import { Msg } from '../shared/schema';

chrome.commands?.onCommand?.addListener((command) => {
  if (command === 'toggle-orb') {
    chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_ORB' }).catch(() => {});
    });
  }
});

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  const parsed = Msg.safeParse(raw);
  if (!parsed.success) return false;
  const msg = parsed.data;
  switch (msg.type) {
    case 'ASK':
      handleAsk(msg.question, sender.tab?.id)
        .catch((e) => forwardError(sender.tab?.id, String((e as Error).message || e)));
      // async: keep the channel open
      return false; // steps stream via LESSON_STEP messages, not sendResponse
    default:
      return false;
  }
});

async function handleAsk(question: string, tabId: number | undefined) {
  if (!tabId) return;
  // Phase 0 fixture lesson so the overlay pipeline is exercisable end to end;
  // Phase 3 swaps in captureVisibleTab + proxy NDJSON streaming.
  const fixture: Array<{ narration: string; actions: Array<Record<string, unknown>> }> = [
    { narration: 'Here is your page. Watch this line — it is the key part.',
      actions: [{ type: 'highlight', anchor: { textMatch: 'enzyme' } }] },
    { narration: 'I marked the heading with a circle and numbered it.',
      actions: [{ type: 'circle', anchor: { textMatch: 'Halogenation' } }, { type: 'badge', n: 1, anchor: { textMatch: 'Halogenation' } }] },
    { narration: 'And a label for the main idea.',
      actions: [{ type: 'label', text: 'key idea', anchor: { textMatch: 'bromine' } }] }
  ];
  for (const step of fixture) {
    chrome.tabs.sendMessage(tabId, { type: 'LESSON_STEP', step }).catch(() => {});
    await new Promise((r) => setTimeout(r, 3800));
    if (Boolean((globalThis as Record<string, unknown>)['__st_interrupt'])) break;
  }
  chrome.tabs.sendMessage(tabId, { type: 'LESSON_DONE' }).catch(() => {});
}

function forwardError(tabId: number | undefined, error: string) {
  if (tabId) chrome.tabs.sendMessage(tabId, { type: 'LESSON_ERROR', error: error.slice(0, 300) }).catch(() => {});
}

chrome.runtime.onMessage.addListener((raw) => {
  if ((raw as { type?: string })?.type === 'INTERRUPT') {
    (globalThis as Record<string, unknown>)['__st_interrupt'] = true;
    setTimeout(() => { delete (globalThis as Record<string, unknown>)['__st_interrupt']; }, 500);
  }
  return false;
});
