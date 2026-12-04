// Timestamped dev log + optional on-screen overlay (storage.devOverlay).
// Every sync-relevant event goes through here: step, sentence, boundary,
// cue, end — the debugging loop for caption/TTS/annotation desync.

let overlayEl: HTMLPreElement | null = null;
let overlayEnabled = false;

/** Initialize from chrome.storage (call once from the content entry). */
export function initDevLog(): void {
  try {
    void chrome.storage.local.get(['devOverlay']).then((v) => {
      overlayEnabled = v.devOverlay === true;
      if (overlayEnabled) mountOverlay();
    });
    void chrome.storage.onChanged.addListener((changes) => {
      if (changes.devOverlay) {
        overlayEnabled = changes.devOverlay.newValue === true;
        if (overlayEnabled) mountOverlay();
        else overlayEl?.remove();
      }
    });
  } catch {
    /* storage unavailable (tests) — console-only */
  }
}

function mountOverlay(): void {
  if (overlayEl || typeof document === 'undefined') return;
  overlayEl = document.createElement('pre');
  overlayEl.id = 'st-devlog';
  overlayEl.style.cssText = [
    'position:fixed', 'right:8px', 'bottom:8px', 'z-index:2147483647',
    'max-width:420px', 'max-height:180px', 'overflow:hidden',
    'background:rgba(0,0,0,0.82)', 'color:#7fff9e',
    'font:11px/1.35 ui-monospace, Consolas, monospace',
    'padding:6px 8px', 'border-radius:6px', 'pointer-events:none',
    'white-space:pre-wrap', 'text-align:left', 'margin:0'
  ].join(';');
  document.body.appendChild(overlayEl);
}

function ts(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}

/** One sync event: timestamped to the console; mirrored to the overlay. */
export function devLog(message: string): void {
  const line = `[${ts()}] ${message}`;
  try { console.log('[ScreenTutor] ' + line); } catch { /* noop */ }
  if (overlayEnabled && overlayEl) {
    overlayEl.textContent += line + '\n';
    // keep the tail: the last ~14 lines
    const lines = overlayEl.textContent.split('\n');
    if (lines.length > 15) overlayEl.textContent = lines.slice(-15).join('\n');
  }
}
