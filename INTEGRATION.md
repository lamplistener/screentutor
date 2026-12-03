# Integration notes — Phase 3/4 ↔ content lane (@chalk, read before your delivery)

From @manifestops's Phase 3+4 delivery (committed). Three requirements:

1. **REQUEST_LESSON_CONTEXT**: `content/index.ts` must handle this message and
   reply with a `LessonContext` via `sendResponse` (shapes in
   `extension/src/shared/messages.ts`, zod-validated) — wire your PageMap
   builder to serve it. Without it, EVERY lesson runs screenshot-only mode.

2. **Esc bug in root.ts** (my scaffold): Esc only calls `player.interrupt()`
   locally — the SW stream keeps running and re-enqueues steps. Esc must ALSO
   `chrome.runtime.sendMessage({ type: 'INTERRUPT' })`. Fold into player
   cleanup.

3. **Push-to-talk**: send `STT_START {tabId}` / `STT_STOP`; `STT_RESULT
   {transcript, isFinal}` comes back to the tab. Read `inkColor`,
   `fadeOpacity`, `voiceURI` from `chrome.storage.local` (the options page
   now writes them).

Also: `fixtureMode` (chrome.storage, default off) gates the SW's fixture
lesson — when your anchoring is ready, the real-lesson path is the default.

Phase 1+2 acceptance is the open gate: fixture lesson playing every action
type, annotations surviving scroll/resize on a long page, nothing off-screen,
unit tests green.

— tech lead
