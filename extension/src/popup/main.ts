// ScreenTutor popup (@manifestops lane, brief section 11 + section 14):
// text ask -> SW (ASK), stop button -> SW (INTERRUPT), status via GET_STATE,
// restricted-page detection, and the first-run privacy notice (screenshots and
// page text are sent only on a user-triggered question, never in background).
import { StateReply } from '../shared/messages';

const input = document.getElementById('q') as HTMLInputElement;
const askBtn = document.getElementById('ask') as HTMLButtonElement;
const stopBtn = document.getElementById('stop') as HTMLButtonElement;
const statusEl = document.getElementById('status') as HTMLDivElement;
const notice = document.getElementById('notice') as HTMLDivElement;
const noticeOk = document.getElementById('noticeOk') as HTMLButtonElement;

const RESTRICTED = /^(chrome|edge|about|devtools|view-source|chrome-extension):/i;
const WEBSTORE = /(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i;

let phase: 'idle' | 'preparing' | 'streaming' = 'idle';
let restricted = false;

function setStatus(text: string, kind: '' | 'error' | 'busy' = ''): void {
  statusEl.textContent = text;
  statusEl.className = kind;
}

function refreshButtons(): void {
  const busy = phase !== 'idle';
  askBtn.disabled = busy || restricted;
  stopBtn.disabled = !busy;
  input.disabled = busy;
}

async function checkRestricted(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ?? '';
  // activeTab (granted by opening the popup) makes tab.url readable here.
  if (RESTRICTED.test(url) || WEBSTORE.test(url)) {
    restricted = true;
    setStatus("ScreenTutor can't run on this page (browser-internal or store page).", 'error');
    input.placeholder = 'Not available here';
  }
  refreshButtons();
}

async function pollState(): Promise<void> {
  if (restricted) return;
  try {
    const raw = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    const parsed = StateReply.safeParse(raw);
    if (!parsed.success) return;
    const wasBusy = phase !== 'idle';
    phase = parsed.data.phase;
    if (phase === 'idle') {
      setStatus(parsed.data.lastError ? 'Last error: ' + parsed.data.lastError : '', parsed.data.lastError ? 'error' : '');
    } else {
      setStatus(phase === 'preparing' ? 'Preparing — capturing this page…' : 'Tutor is answering…', 'busy');
    }
    if (wasBusy !== (phase !== 'idle')) refreshButtons();
  } catch { /* SW unavailable briefly; ignore */ }
}

askBtn.addEventListener('click', () => {
  const q = input.value.trim();
  if (!q || restricted) return;
  chrome.runtime.sendMessage({ type: 'ASK', question: q }).catch(() => {});
  phase = 'preparing';
  setStatus('Preparing — capturing this page…', 'busy');
  refreshButtons();
  setTimeout(() => window.close(), 250); // the lesson plays on the page
});

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') askBtn.click();
});

stopBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'INTERRUPT' }).catch(() => {});
  phase = 'idle';
  setStatus('Stopped.');
  refreshButtons();
});

noticeOk.addEventListener('click', async () => {
  await chrome.storage.local.set({ privacyNoticeSeen: true });
  notice.style.display = 'none';
});

(async () => {
  const stored = await chrome.storage.local.get('privacyNoticeSeen');
  if (stored.privacyNoticeSeen !== true) notice.style.display = 'block';
  await checkRestricted();
  await pollState();
  setInterval(pollState, 800);
})();
