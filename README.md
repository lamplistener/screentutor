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

## Troubleshooting — every error message and what it means

Errors surface in two places: the caption pill (`Sorry — …`) and the popup's
"Last error". Below is every message the system can produce, why, and the fix.

### Setup & capture

| Message | Why | Fix |
|---|---|---|
| `Capture was not granted on this tab — click the ScreenTutor toolbar icon (or press Alt+Shift+A) here once, then ask again.` | Chrome only grants the `activeTab` capture right after you interact with the extension on that tab | Click the toolbar icon once on the page, then re-ask |
| `Screenshot failed: <detail>` | `captureVisibleTab` failed for another reason (protected page, discarded tab) | Reload the page and try again |

### Backend / proxy

| Message | Why | Fix |
|---|---|---|
| `The tutor is unreachable right now. If it keeps failing, open Options and turn on "Backup — bring your own key", then try again.` | The hosted proxy is down or blocked, and no backup key is configured (fires after 45 s with no first step) | Turn on the Options backup with your own key, or wait for the proxy to return |
| `invalid request: <details>` | The extension's internal payload failed validation — an internal bug, not something you did | Report it with the page URL |
| `LLM upstream HTTP 401` | The API key on the proxy is wrong or expired | The proxy operator updates `server/.env` |
| `LLM upstream HTTP 429` | The LLM provider rate-limited the key (too many requests, quota exhausted) | Wait; if it persists the operator checks the provider quota |
| `LLM upstream HTTP 5xx` | The LLM provider had a server error | Wait and retry |
| `daily cap reached` (HTTP 429) | This install used its 100 lessons/day | It resets at midnight UTC; or self-host with your own key |
| `The tutor returned no teachable steps. Try rephrasing your question.` | The model replied but produced zero schema-valid steps after the automatic retry — usually a question too vague or unrelated to the page | Rephrase; ask about something actually on the page |

### Direct mode (the BYO-key backup)

| Message | Why | Fix |
|---|---|---|
| `Direct mode: LLM upstream HTTP <status>` | Your key was rejected (401 = wrong key), rate-limited (429), or the provider errored (5xx) | Check the key/base URL in Options |
| `Direct mode: the tutor returned no teachable steps. Try rephrasing your question.` | Same as above, in direct mode | Rephrase |
| `Direct mode: <fetch error>` | Network problem reaching the endpoint directly | Check the base URL in Options and your connection |

### Voice

| Message | Why | Fix |
|---|---|---|
| `TTS upstream HTTP <status>` (popup only, silent on the page) | The cloud voice failed; the lesson falls back to the browser's built-in voice automatically | Nothing needed; check the voice settings if it persists |

### Why some failures look like "nothing happened"

The lesson streams step-by-step. If the model stalls mid-generation, the
orb sits in its **thinking** state with the caption showing the progress
("Step N done — thinking about the next part…"); a 45 s gap ends the lesson
gracefully with what already played. If you see the plan ("Teaching: …")
and then an immediate end, the model returned no steps — see the
"no teachable steps" row above.

## License

MIT
