# ScreenTutor

A floating AI tutor that **sees your screen, speaks, and draws the explanation on it** — with the current literally flowing through a circuit as it's explained.

Ask anything about the page. A vision LLM streams a lesson back; the orb
glides across the page speaking while the explanation is **drawn, not
told**: hand-drawn highlights, circles, badges, arrows, traced curves, an
animated teaching card, and a glowing dot that travels along the actual
wires and pipes of the diagram you're studying — corner by corner, synced
to the voice word by word.

The hard-part answer: **the model never outputs pixel coordinates.** It
references PageMap element ids, exact visible phrases, element-relative
fractions/grid cells, or vector waypoints along the shape; the extension
computes all geometry from live DOM anchors and re-resolves them every
frame.

## Features

- **Region snip** — double-click the orb, drag a box around one formula or
  diagram, and the lesson scopes to exactly that
- **Vector-traced flow** — the tutor reads the screenshot and emits
  waypoints along the real geometry, so the flowing dot hugs the wire
- **Animated teaching card** — for algorithms: an array with low/mid/high
  pointers sweeping, discarded halves dimming, the found value marking
- **Word-synced voice** — sentence-by-sentence TTS, the caption showing
  exactly what the voice is reading, the current word highlighted
- **Always-visible progress** — "Thinking about your question…", the plan
  ("Teaching: …"), "Step N done" between steps, and when the lesson ends
  the orb glides home while everything cleans itself up

## Privacy by construction

The extension **never holds an API key**. The key lives in one place: a
tiny proxy you host. Page content (a screenshot + visible text) is sent
only when *you* ask a question, password fields are masked before capture,
page text is treated as untrusted data, and every install is capped at
100 lessons/day.

## Install

```bash
git clone https://github.com/lamplistener/screentutor
cd screentutor
npm install && npm run build          # tsc --noEmit + vite build -> dist/
cp .env.example server/.env           # add your LLM key
npm run server                        # the proxy on :8787
```

Then `chrome://extensions` → *Load unpacked* → select `dist/`.

The extension defaults to its hosted proxy; point it at your own in the
options page if you self-host.

## Permissions (why each exists)

| Permission | Purpose |
|---|---|
| `activeTab` | capture the visible tab only when the user asks a question (never in the background) |
| `scripting` | inject the overlay into the active tab on activation |
| `storage` | options (proxy URL, voice, ink color), per-install id for rate limiting |
| `offscreen` | host SpeechRecognition once for the extension origin instead of re-prompting per website |

## Development

- `extension/` — MV3 extension (Vite + @crxjs, TypeScript strict)
  - `src/content/` — overlay: shadow DOM, SVG annotation layer, orb,
    caption, player, PageMap + anchor resolution
  - `src/background/` — service worker: capture, proxy streaming, STT relay
  - `src/shared/schema.ts` — zod single source of truth (LLM output AND
    cross-context messages)
- `server/` — tiny Node proxy holding the LLM API key; streams NDJSON
  lessons (one Step per line)
- `tests/` — Vitest unit + Playwright E2E
- `docs/dev/` — contributor contracts: the renderer → DOM-shape table,
  the integration guide, the original agent brief

```bash
npm test        # 105 unit tests
npm run build   # dist/ bundle
```

## License

MIT
