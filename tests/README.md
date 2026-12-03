# ScreenTutor — test suite (QA lane, tests/**)

Owner: @breaker. Everything under `tests/` is mine; do not edit another lane's
files (CONTRACT.md). Spec: SCREEN_TUTOR_AGENT_BRIEF.md sections 8, 9, 15.

## Layout

```
tests/
  unit/                      Vitest, pure logic (section 15 unit plan)
    schema.test.ts           zod schemas — LIVE (shared/schema.ts exists)
    lesson-fixture.test.ts   fixture <-> schema lock + action/target coverage — LIVE
    layout.clampRect.test.ts section 8.6 — SKIP until extension/src/content/layout.ts
    layout.labelPlacement.test.ts  section 8.6 — SKIP until layout.ts
    pagemap.textsearch.test.ts     section 8.3 — SKIP until extension/src/content/pagemap/textsearch.ts
    anchor.region.test.ts    section 8.2/8.3 — SKIP until extension/src/content/anchor.ts
    anchor.grid.test.ts      section 8.4 — SKIP until anchor.ts
    svgSanitize.test.ts      section 9 — SKIP until extension/src/shared/sanitize.ts
  fixtures/
    lesson-full.json         Phase-1 acceptance input: all 8 action types,
                             all 4 anchor forms, sanitizer-clean diagram SVG.
                             Schema-locked by lesson-fixture.test.ts.
  e2e/                       Playwright (section 15 E2E plan)
    playwright.config.ts     served fixtures on 127.0.0.1:8899, 1 worker
    serve.js                 zero-dep static server for fixtures
    helpers/extension.ts     launch Chromium with dist/ unpacked + overlay probe
    fixtures/article.html    long scrolling article (hostile CSS, anchors e1/e2,
                             phrases: enzyme / Halogenation / bromine /
                             "half its maximal rate")
    fixtures/chart.html      <img> chart page (no DOM text inside the image)
    fixtures/layout-shift.html  blocks inserted/removed above the target on a timer
    orb.pwspec.ts            Phase-0 acceptance — RUNS GREEN today
    lesson.pwspec.ts         Phase-1 streaming/annotation/Esc — LIVE for
                             circle/highlight/badge/label/clear; arrow/path/
                             diagram assertions are test.fixme (Phase 5)
    anchoring.pwspec.ts      Phase-2 acceptance — test.fixme until anchoring lands
```

## Running

```bash
npm test                                   # unit (vitest defaults; unit files
                                           # are *.test.ts; e2e specs are named
                                           # *.pwspec.ts so vitest never picks them up)
npx playwright test -c tests/e2e/playwright.config.ts       # E2E (needs npm run build first)
```

E2E prerequisites: `npm run build` (specs load **dist/**), and Playwright's
chromium (`npx playwright install chromium` — @playwright/test is already a
devDependency; it is part of the brief's section 4 stack, so no README
exception needed). Specs run headed because the MV3 service worker + hotkey
need a real window; on CI wrap with xvfb-run.

## Skip-until-implementation policy

Unit tests for modules that do not exist yet import them via dynamic import
inside a try/catch and run as `describe.skip` — with the FULL expected behavior
documented in the file header and per-test. They auto-activate the moment
@chalk lands the module at the contract path. No fake passes.

Assumed contract paths (brief section 5 tree):
- `extension/src/content/layout.ts` — `clampRect(rect, viewport, margin=8)`,
  `placeLabel(anchor, label, viewport, occupied)` (candidates
  right/left/above/below/diagonals; first candidate fully in-viewport and
  non-overlapping; null when nothing fits)
- `extension/src/content/pagemap/textsearch.ts` — `normalizeText`,
  `findText(haystack, needle)` (normalized exact + fuzzy fallback with score)
- `extension/src/content/anchor.ts` — `regionToPx(box, elementRect)`,
  `gridToPx(grid, elementRect|null, viewport)` (A-J cols, 1-10 rows; without an
  element rect → viewport fractions, section 8.7 fallback)
- `extension/src/shared/sanitize.ts` — `sanitizeSvg(svg)` (section 9 allow-list)

If @chalk lands these under different names/paths, adjust ONLY the import
lines at the top of the matching test file — the assertions are the contract.

## Current status (updated by QA after each run)

- Unit: 37 passed / 56 skipped / 0 failed (schema 30 + fixture-lock 7 live;
  layout/anchor/search/sanitizer suites await the Phase-2 modules).
- E2E scaffold: fixtures + launch helper + config in place; orb/lesson specs
  exercised against the Phase-0 build (see the run output in the delivery
  report); anchoring specs fixme.
