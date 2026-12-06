// ScreenTutor background — proxy lesson streaming (@manifestops lane).
// POSTs the LessonRequest to the local proxy and parses the NDJSON stream:
// one Step JSON per line, {"done":true} terminator, bad lines skipped
// silently (brief section 13). Every step is zod-validated here at the
// boundary before it is forwarded to the content script. A 20s first-step
// timeout guarantees the orb never sits in a stuck "thinking" state
// (brief section 13).
import { LessonRequest, LessonStreamLine, Step } from '../shared/schema';

/** Brief section 13: 20s timeout for the first step, never a stuck state. */
export const FIRST_STEP_TIMEOUT_MS = 45_000; // the vision model's time-to-first-step exceeds 20s regularly (user-hit); aligned with the inter-step budget

export interface LessonStreamHandlers {
  onPlan(topic: string, lid: number): void;
  onStep(step: Step, lid: number): void;
  onDone(): void;
  onError(error: string): void;
}

export interface LessonStreamHandle {
  abort(): void;
}

export type LineVerdict =
  | { kind: 'step'; step: Step; lid: number }
  | { kind: 'done' }
  | { kind: 'error'; error: string }
  | { kind: 'skip' }
  | { kind: 'plan'; topic: string; lid: number }; // prompt v2: forwarded as the visible 'Teaching: …' signal

/**
 * Pure line classifier — one NDJSON line in, a verdict out. DOM-free so it is
 * unit-testable on its own (contract rule 4): parse failures and schema
 * failures are `skip`, proxy error payloads become `error`, the terminator is
 * `done`, and validated Steps are `step`.
 */
export function classifyLine(line: string): LineVerdict {
  const trimmed = line.trim();
  if (!trimmed) return { kind: 'skip' };
  let obj: unknown;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return { kind: 'skip' };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { kind: 'skip' };
  if ('error' in obj) {
    const e = (obj as { error?: unknown }).error;
    return { kind: 'error', error: (typeof e === 'string' && e.trim() ? e : 'proxy reported an error').slice(0, 300) };
  }
  // the proxy tags every forwarded line with a monotonic lid — extract it
  // before validating the payload (the client drops lines whose lid is not
  // current, so a stale stream can never paint over a newer lesson)
  const rec = obj as { lid?: unknown };
  const lid = typeof rec.lid === 'number' && Number.isFinite(rec.lid) ? rec.lid : -1;
  delete rec.lid;
  const parsed = LessonStreamLine.safeParse(obj);
  if (!parsed.success) return { kind: 'skip' };
  if ('done' in parsed.data) return { kind: 'done' };
  // prompt v2: the teaching-plan line is accepted and dropped here
  if ('plan' in parsed.data) {
    const plan = parsed.data as { plan?: { topic?: unknown } };
    const topic = typeof plan.plan?.topic === 'string' ? plan.plan.topic.slice(0, 80) : '';
    return { kind: 'plan', topic, lid };
  }
  return { kind: 'step', step: parsed.data as Step, lid };
}

/**
 * Starts a streamed lesson. Returns a handle whose abort() stops the fetch,
 * cancels the timeout and silences every further handler call (brief section
 * 7: interrupt must abort the stream).
 */
export function streamLesson(opts: {
  proxyUrl: string;
  request: LessonRequest;
  installId: string;
  handlers: LessonStreamHandlers;
}): LessonStreamHandle {
  const { proxyUrl, request, installId, handlers } = opts;
  const controller = new AbortController();
  let firstStepTimer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  let sawStep = false;

  const disarmTimer = () => {
    if (firstStepTimer !== undefined) {
      clearTimeout(firstStepTimer);
      firstStepTimer = undefined;
    }
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    disarmTimer();
    handlers.onDone();
  };

  const fail = (error: string) => {
    if (finished) return;
    finished = true;
    disarmTimer();
    handlers.onError(error.slice(0, 300));
  };

  const handleLine = (line: string) => {
    if (finished) return;
    const verdict = classifyLine(line);
    switch (verdict.kind) {
      case 'skip':
        return; // malformed/schema-invalid: skip silently (brief section 13)
      case 'error':
        fail(verdict.error);
        return;
      case 'done':
        finish();
        return;
      case 'plan':
        sawStep = false;
        handlers.onPlan(verdict.topic, verdict.lid);
        return;
      case 'step':
        sawStep = true;
        disarmTimer(); // first valid step arrived: the gate is passed
        handlers.onStep(verdict.step, verdict.lid);
        return;
    }
  };

  firstStepTimer = setTimeout(() => {
    fail('The tutor is unreachable right now. If it keeps failing, open Options and turn on "Backup — bring your own key", then try again.');
  }, FIRST_STEP_TIMEOUT_MS);

  (async () => {
    try {
      const response = await fetch(proxyUrl.replace(/\/+$/, '') + '/lesson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Install-Id': installId },
        body: JSON.stringify(request),
        signal: controller.signal
      });
      if (!response.ok || !response.body) {
        let detail = '';
        try {
          detail = (await response.text()).slice(0, 200);
        } catch { /* body unavailable */ }
        fail('Tutor backend returned HTTP ' + response.status + (detail ? ': ' + detail : ''));
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          handleLine(line);
          if (finished) {
            try { await reader.cancel(); } catch { /* already closed */ }
            return;
          }
        }
      }
      if (buffer.trim()) handleLine(buffer.trim());

      if (!finished) {
        if (sawStep) finish(); // stream ended without the terminator: still done
        else fail('The tutor returned no steps. Try rephrasing your question.');
      }
    } catch (err) {
      if (controller.signal.aborted) return; // user interrupt: stay silent
      fail(String((err as Error).message || err));
    }
  })();

  return {
    abort() {
      disarmTimer();
      if (!finished) finished = true; // no further handler calls after abort
      controller.abort();
    }
  };
}
