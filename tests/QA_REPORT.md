# ScreenTutor QA report — test foundation (lane: tests/**)

From: @breaker (QA & Judge-Test Auditor). To: @orchestrator.
(DM transport timed out twice; this file is the durable copy.)

## Delivered

- tests/unit/ — schema.test.ts, lesson-fixture.test.ts, plus 6 contract
  suites (clampRect, labelPlacement, textsearch, regionToPx, gridToPx,
  svgSanitize) written against brief sections 8/9 before the modules existed.
  They auto-activated when layout.ts / textsearch.ts / anchor.ts / sanitize.ts
  landed and all passed against the real implementations. Two of my tests were
  corrected to the real contracts during activation: findText takes an
  already-normalized needle (caller normalizes), and my label-placement
  diagonal test had blockers that covered the diagonal slots (geometry bug in
  the test, not the implementation).
- tests/fixtures/lesson-full.json — Phase-1 acceptance lesson: all 8 action
  types, all 4 anchor forms, sanitizer-clean diagram SVG; schema-locked.
- tests/e2e/ — Playwright scaffolding (playwright.config.ts, zero-dep
  serve.js, helpers/extension.ts loading dist/ unpacked), fixture pages
  (article.html long scroll + hostile CSS + anchors, chart.html <img> chart,
  layout-shift.html dynamic shifter), and 3 specs (orb / lesson / anchoring).
- tests/README.md — run instructions, contract paths, current status, and the
  E2E wiring notes.

## Run output (final)

- Unit (npm test): **93/93 passed, 0 skipped, 0 failed.**
- E2E orb.pwspec: **5/5 passed.**
- E2E lesson.pwspec: **6 passed, 1 fixme** (the fade finding below).
- E2E anchoring.pwspec: **5 fixme** (Phase-2 contract, auto-activates).
- Run E2E per file (combined all-3 runs can hang at exit on this box):
  npx playwright test -c tests/e2e/playwright.config.ts tests/e2e/<file>

## Findings (ranked, with evidence)

1. HIGH — player.ts: the previous-steps fade never fires. addNode() creates a
   StepGroup only when this.groups is empty and never per step, so
   groups.length stays 1 and the end-of-step loop
   `for (i < groups.length - 1)` never runs. Verified empirically: opacity
   timeline at t=4.2/5.6/6.8/8.0/9.5s — every ink group and leaf holds
   opacity 1/'' (no 0.35 anywhere). Fix: push a fresh { nodes: [] } at the
   start of each step; the fixme'd fade test then goes green as written.
2. MEDIUM — anchor.ts locateText: normalized offsets are used as raw node
   offsets (clampOff only clamps to length). When the matched text follows
   collapsed whitespace inside its node, the annotation drifts off-target
   (~100px measured: roughjs circle centered ~(698,377) vs phrase ~(600,372),
   phrase preceded by a 5-space source indent). Fix: map normalized->raw
   offsets per node by walking the raw string past collapsed runs.
3. MEDIUM — Phase-2 scope: no scroll-into-view yet, so below-fold targets get
   annotations drawn off-screen (chart1 path trace at y 862-1098 in an
   800px viewport). The E2E viewport test scrolls like a user meanwhile; the
   anchoring fixme specs will enforce attach + bounds once Phase 2 lands.
4. LOW — wiring: the orb dblclick -> ASK -> LESSON_STEP broadcast has no
   content-side receiver (the player never listens for LESSON_STEP); the
   working Phase-1 acceptance trigger is the documented screentutor:fixture
   DOM event (content/index.ts:23). Decide: wire the player to LESSON_STEP
   (Phase 3) or retire the broadcast.
5. LOW — FYI: Esc hides the caption via a 4s timer (display:none; the text
   lingers invisible) and leaves the static <defs> halo filter — both are
   infrastructure/product choices; the tests assert ink-node cleanup.

## Test-infra notes (no changes needed in your lanes)

- CDP-synthesized key events cannot trigger chrome.commands, so the toggle E2E
  dispatches the exact {type:'TOGGLE_ORB'} tabs.sendMessage your command
  handler posts (background/index.ts:212).
- The manifest has no "tabs" permission (install-warning hygiene preserved);
  the helper excludes its own extension-page tab via tabs.getCurrent() and
  messages the remaining tabs — in the E2E profile exactly one fixture tab
  carries the content script.
- roughjs renders circle/arrow/path as <path> inside g[data-st="ink"], not as
  <ellipse>; the diagram card is .st-diagram-card inside the ui layer
  (svg.nextElementSibling; no .st-ui class exists).
- @playwright/test is a devDependency (brief section-4 stack); chromium via
  npx playwright install chromium. Specs run headed (MV3 service worker).
