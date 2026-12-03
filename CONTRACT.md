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

## Current state (updated by tech lead after each sweep)

- Phase 0 SCAFFOLDED: manifest (activeTab/scripting/storage + hotkey Alt+Shift+A), content script
  mounting Shadow DOM (`#screentutor-root`), draggable orb with states, caption pill, player skeleton
  running a 3-step fixture lesson (highlight/circle/badge/label via textMatch), background router,
  popup with text ask. `npm run build` green. Not yet verified loaded in Chrome.
