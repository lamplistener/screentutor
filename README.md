# ScreenTutor

A floating AI tutor that **lives inside your browser and teaches on top of any page** — it sees your screen, speaks the explanation, and *draws it* while talking. Ask about a circuit diagram and the current literally flows through the wires as it's explained.

## Why an extension and not an app?

Because a tutor that helps you study shouldn't need an installer.

- **No .exe, no setup wizard, no 200 MB download.** It's a Chrome extension — add it and you're studying seconds later.
- **It runs on the pages you already study from.** Any website: PDF viewers, lecture slides, flipbooks, Wikipedia, your university portal. Nothing to import, nothing to upload — it works on whatever is already open.
- **Lightweight by design.** A thin layer of JavaScript and a floating orb — no background processes, no tray icon, no bloat. Close the tab and it's gone; the page is exactly as you left it.
- **Works anywhere.** Windows, Mac, a lab computer, your laptop — anywhere Chrome runs. No admin rights, no installer for school computers to block.

## How it works

1. Click the orb and ask your question — or double-click and drag a box around just the diagram or formula you're stuck on.
2. A vision LLM reads the screenshot and streams a lesson back, step by step.
3. The orb glides across the page speaking each step, and the explanation is **drawn, not told**: hand-drawn highlights, circles, arrows, an animated teaching card for algorithms, and a glowing dot that travels along the actual wires and pipes of the diagram you're studying — synced to the voice word by word.
4. When it's done, the orb glides back to its corner and everything cleans itself up.

One deliberate trick under the hood: **the model never outputs pixel coordinates.** It references element ids, exact visible phrases, grid cells, or waypoints along shapes — the extension computes all geometry from the live DOM, so drawings land in the right place on any screen size, any zoom.

## Features

- **Region snip** — scope a lesson to one formula or diagram instead of the whole page
- **Vector-traced flow** — the flowing dot hugs the real geometry of the diagram
- **Animated teaching card** — arrays with pointers sweeping, discarded halves dimming, the found value marking
- **Word-synced voice** — the caption shows exactly what the voice is reading, the current word highlighted
- **Privacy by construction** — the extension never holds an API key; a screenshot and visible text are sent only when *you* ask, and password fields are masked before capture

Fun use case :

https://github.com/user-attachments/assets/b607711f-8331-45dd-8e7b-06e8f14c9b14



## Install

Full Video Guide on Installation : https://youtu.be/8IdOdv4rVxc

```bash
git clone https://github.com/lamplistener/screentutor
cd screentutor
npm install && npm run build
```

Then `chrome://extensions` → *Load unpacked* → select `dist/`.

It connects to the hosted proxy out of the box — no keys to paste, no accounts. Self-hosting your own proxy takes one command (see `cloudflare/` and `server/`).

## Permissions (why each exists)

| Permission | Purpose |
|---|---|
| `activeTab` | capture the visible tab only when you ask a question (never in the background) |
| `scripting` | inject the overlay into the active tab on activation |
| `storage` | options (proxy URL, voice, ink color), per-install id for rate limiting |
| `offscreen` | host SpeechRecognition once instead of re-prompting per website |

## Development

- `extension/` — MV3 extension (Vite + @crxjs, TypeScript strict)
  - `src/content/` — overlay: shadow DOM, SVG annotation layer, orb, caption, player, PageMap + anchor resolution
  - `src/background/` — service worker: capture, proxy streaming, STT relay
  - `src/shared/schema.ts` — zod single source of truth (LLM output AND cross-context messages)
- `server/` — tiny Node proxy holding the LLM API key; streams NDJSON lessons
- `cloudflare/` — the same proxy as a Cloudflare Worker (HTTPS, free hosting)
- `tests/` — Vitest unit + Playwright E2E
- `docs/dev/` — contributor contracts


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
