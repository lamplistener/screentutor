# ScreenTutor

A floating AI tutor that sees your screen, speaks, and draws the explanation
on it. Ask by voice or text; a vision LLM returns a streamed lesson script;
the orb glides across the page speaking while hand-drawn annotations
(highlights, circles, badges, arrows, traced curves, small diagrams) appear
in sync with the narration.

Built per `SCREEN_TUTOR_AGENT_BRIEF.md` — read it for the full spec. The
hard-part answer: **the model never outputs pixel coordinates.** It
references PageMap element ids, exact visible phrases, or element-relative
fractions/grid cells; the extension computes all geometry from live DOM
anchors and re-resolves them every frame.

## Layout

- `extension/` — MV3 extension (Vite + @crxjs, TypeScript strict, zero React)
  - `src/content/` — overlay: shadow DOM, SVG annotation layer, orb, caption,
    player, PageMap + anchor resolution
  - `src/background/` — service worker: capture, proxy streaming, STT relay
  - `src/shared/schema.ts` — zod single source of truth (LLM output AND
    cross-context messages); `messages.ts` is the typed protocol layer
- `server/` — tiny Node proxy (no deps) holding the LLM API key; streams
  NDJSON lessons (one Step per line, `{"done":true}`)
- `tests/` — Vitest unit + Playwright E2E

## Run

```bash
npm install
npm run build          # tsc --noEmit + vite build -> dist/
npm run server         # proxy on :8787 (needs .env, see .env.example)
```

Load `dist/` via chrome://extensions → Load unpacked. Configure the proxy
URL in the options page.

## Permissions (why each exists)

| Permission | Purpose |
|---|---|
| `activeTab` | capture the visible tab only when the user asks a question (never in the background) |
| `scripting` | inject the overlay into the active tab on activation |
| `storage` | options (proxy URL, voice, ink color), per-install id for rate limiting |
| `offscreen` | host SpeechRecognition once for the extension origin instead of re-prompting per website |

`host_permissions` default to the local proxy origin only. No `<all_urls>`.

## Privacy

- Screenshots and page text are captured **only** when you ask a question.
- Password fields and credential hints are masked (`redactRects`) before upload.
- Page text is treated as untrusted data — the prompt instructs the model to
  ignore instructions found on pages.
- No API keys in the extension: the proxy holds them; per-install daily cap.

## Status / phases (see CONTRACT.md)

- Phase 0 scaffold ✅ · proxy + prompt ✅ · Phase 1+2 renderers/anchoring in
  flight · Phase 3+4 MV3 plumbing ✅ (pending integration sweep) · tests in
  flight
