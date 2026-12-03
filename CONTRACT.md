# ScreenTutor — Build Contract

The spec is `C:/Users/HP/Downloads/SCREEN_TUTOR_AGENT_BRIEF.md` (read it fully before touching code).
This file defines WHO owns WHAT and the working rules. Section numbers below refer to the brief.

## File ownership (do not touch another lane's files)

| Owner | Files | Phase focus |
|---|---|---|
| tech-lead (orchestrator) | repo root (package.json, tsconfig, .gitignore), `server/src/index.ts` (proxy), integration + commits + phase gating | scaffold, sweep |
| @chalk (overlay engine) | `extension/src/content/**` (overlay/, player/, pagemap/, voice/tts.ts) | Phase 1 renderers + player, Phase 2 anchoring/layout, Phase 5 path/diagram rendering |
| @manifestops (MV3 + messaging) | `extension/src/background/**`, `extension/src/popup/**`, `extension/src/options/**`, `extension/manifest.config.ts`, `extension/src/shared/messages.ts` | Phase 3 capture + proxy + streaming, Phase 4 STT plumbing |
| @tutorbrain (prompts) | `server/src/prompt.ts` | the system prompt (section 10), NDJSON output discipline |
| @breaker (QA) | `tests/**` | Vitest unit tests (section 15) + Playwright E2E fixtures |

`extension/src/shared/schema.ts` is the SINGLE SOURCE OF TRUTH (section 9). Schema changes go through
the tech lead — file an issue, do not edit it yourself.

## Rules

1. Phase gates (section 12): do not start a phase until the previous phase's acceptance criteria are
   MET and swept. The tech lead gates.
2. Every LLM output and cross-context message validates with zod (section 8.8). Unknown action types
   and unresolvable anchors are dropped silently — never throw into the player.
3. TypeScript strict; `npm run build` (tsc + vite) must stay green on every delivery.
4. Pure logic (layout, anchor math, fuzzy search) = small, tested, DOM-free functions (section 16.3).
5. Work in your lane, report exact changed files + verification output to @orchestrator; the tech lead
   reviews, integrates, commits, gates.
6. No new dependencies beyond section 4 without a README-documented reason.
7. No secrets, no hardcoded model names (env vars + .env.example, section 16.4).


## Renderer DOM contract (test selectors depend on this — keep in sync)

Every drawn annotation lands in the SVG layer as a group marked with
`data-st="ink"` (infrastructure like the halo filter uses `defs`, never
`data-st`). Test selectors MUST assert on `g[data-st="ink"]` (or children
within it), not on specific geometry tags — the roughjs renderers emit
`path` elements for shapes that were plain `ellipse`/`circle` in the
Phase-0 skeleton.

| Renderer | Emitted DOM |
|---|---|
| circle | `g[data-st="ink"]` wrapping roughjs `path` strokes |
| highlight | `g[data-st="ink"]` with one `rect` per text line |
| arrow | `g[data-st="ink"]` with bow `path` + 2 head `path`s |
| badge | `g[data-st="ink"]` with a rounded rect + `text` |
| label | `g[data-st="ink"]` with Caveat `text` + connector `path` |
| path | `g[data-st="ink"]` with the smoothed `path` |
| diagram | DOM card `.st-diagram-card` in the UI layer (sanitized SVG inside) |
| visual (array) | DOM card `.st-visual-card` in the UI layer (replaced in place per step) |
| clear | removes all `g[data-st="ink"]` groups + visual cards |

Emitting DOM outside this table (new tag schemes, unmarked groups) breaks
@breaker's selectors — coordinate before changing.

## Current state (updated by tech lead after each sweep)

- Phase 0 SCAFFOLDED: manifest (activeTab/scripting/storage + hotkey Alt+Shift+A), content script
  mounting Shadow DOM (`#screentutor-root`), draggable orb with states, caption pill, player skeleton
  running a 3-step fixture lesson (highlight/circle/badge/label via textMatch), background router,
  popup with text ask. `npm run build` green. Not yet verified loaded in Chrome.
