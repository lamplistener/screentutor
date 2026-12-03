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


## Renderer → DOM shape table (E2E selector contract — @chalk, Phase 5)

Every ink annotation lives in the Shadow DOM of `#screentutor-root`, appended to the fixed
`<svg>` layer as `<g data-st="ink">`. roughjs emits `<path>` elements (with `d`) — there is
NO `<ellipse>`, `<circle>` or `<polyline>` in the output, despite the action names. Test
selectors must match THIS table, not the Phase-0 skeleton's shapes:

| Action | Emitted DOM (inside the shadow svg layer) | Stable selector |
|---|---|---|
| circle | `<g data-st="ink"><path d="…"/>…</g>` (roughjs ellipse → 1-2 paths) | `g[data-st="ink"] > path` |
| highlight | `<g data-st="ink"><rect/>…</g>` — one plain `<rect>` PER TEXT LINE | `g[data-st="ink"] > rect` |
| arrow | `<g><g><path/>…</g><g><path/><path/></g></g>` — roughjs curve + two head strokes | `g g > path` |
| badge | `<g><rect rx="6"/><text>n</text></g>` — plain rect + number | `g > text` |
| label | `<g><text/><path/></g>` — Caveat text + optional connector curve | `g > text` |
| path | `<g><path d="…"/></g>` — roughjs smoothed curve | `g[data-st="ink"] > path` |
| diagram | `<div class="st-diagram-card">…<svg>…</svg>…</div>` in the UI layer (NOT the svg layer) | `.st-diagram-card` |
| clear | removes every `g[data-st="ink"]` node and `.st-diagram-card` | (assert absence) |

Also in the svg layer: `<defs><filter id="st-halo">` (white halo, always first) — ignore it in
ink counts. Opacity tiers: previous steps fade to `0.35` (options `fadeOpacity`); redraws replace
nodes in place ATOMICALLY (a failed redraw keeps the old node — never assert on a node surviving
a frame where its target is fully clipped). Caption pill: `.st-caption` (hidden when no narration).
Orb: `.st-orb` with `data-state` = idle/thinking/speaking.
