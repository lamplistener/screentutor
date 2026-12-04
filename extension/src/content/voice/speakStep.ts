// Sentence-by-sentence speech (one clock, one run id).
//
// The step's spoken text is THE one string: each sentence becomes one
// utterance, the caption is set in the utterance's onstart (so the caption
// always equals exactly what the TTS reads — unit-tested), the current word
// highlights ONLY when the engine fires real boundary events, and every
// callback is dropped if the run id moved (stopAll/interrupt/new question).
import type { TtsUtterance } from './tts';
import { devLog } from '../devlog';

export interface SentenceSpan {
  text: string;
  start: number; // char offset in the step's spoken text
  end: number;
}

/** Split into sentences; the char spans stay aligned with the ORIGINAL
 * spoken string so cue indexes map cleanly. */
export function splitSentences(spoken: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  const re = /[^.!?]+(?:[.!?]+["')\]]*|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(spoken)) !== null) {
    const raw = m[0];
    if (!raw.trim()) continue;
    // keep leading whitespace attached visually but trim the spoken text
    const start = m.index + (raw.length - raw.trimStart().length);
    const end = m.index + raw.length;
    const text = spoken.slice(start, end).trim();
    if (text) spans.push({ text, start, end });
    if (re.lastIndex === m.index) re.lastIndex++; // zero-length guard
  }
  if (!spans.length && spoken.trim()) spans.push({ text: spoken.trim(), start: 0, end: spoken.length });
  return spans;
}

export interface SpeakHandlers {
  /** Speech reached this char index of the step's spoken text (cue firing). */
  onProgress(charIndex: number): void;
  /** A sentence STARTED being spoken — set the caption to span.text. */
  onSentence(span: SentenceSpan): void;
  /** A real word boundary: the word containing this char index. */
  onWord(charIndex: number): void;
  /** The whole step finished speaking. */
  onDone(): void;
}

export interface SpeakEngine {
  /** Synthesize one sentence. Null = no TTS available (timed fallback). */
  getUtterance(text: string): Promise<TtsUtterance | null>;
}

/** Watchdog pad over the engine's own duration estimate (ms). */
const SENTENCE_PAD_MS = 4000;
/** The timed fallback per sentence when no TTS engine is available. */
const NO_TTS_MS_PER_WORD = 280;

/**
 * Speak `spoken` sentence by sentence. Every callback checks `stale()` (the
 * run id moved → drop). Resolves when the step finished speaking OR the run
 * went stale (the caller checks stale() again after await).
 */
export async function speakStep(
  engine: SpeakEngine,
  spoken: string,
  runId: number,
  stale: () => boolean,
  handlers: SpeakHandlers
): Promise<void> {
  const spans = splitSentences(spoken);
  devLog(`run=${runId} speakStep: ${spans.length} sentence(s), ${spoken.length} chars`);
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (stale()) return;
    const utter = await engine.getUtterance(span.text);
    if (stale()) {
      utter?.stop();
      return;
    }
    if (!utter) {
      // no TTS: timed fallback — the caption + cues run on the estimate
      const dur = Math.max(1600, span.text.split(/\s+/).filter(Boolean).length * NO_TTS_MS_PER_WORD);
      await new Promise<void>((resolve) => {
        setTimeout(() => {
          if (stale()) { resolve(); return; }
          handlers.onSentence(span);
          handlers.onProgress(span.start);
          setTimeout(() => resolve(), dur);
        }, i === 0 ? 0 : 120);
      });
      continue;
    }
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      let started = false;
      utter.onstart(() => {
        if (stale()) { finish(); return; }
        started = true;
        devLog(`run=${runId} sentence[${i}] start: "${span.text.slice(0, 48)}"`);
        handlers.onSentence(span);
        handlers.onProgress(span.start);
      });
      utter.onBoundary((charIndex) => {
        if (stale() || !started) return;
        const abs = span.start + charIndex;
        handlers.onProgress(abs);
        handlers.onWord(abs);
      });
      utter.onEnd(() => {
        if (stale()) { finish(); return; }
        devLog(`run=${runId} sentence[${i}] end`);
        finish();
      });
      // onend watchdog: even if the engine never fires onEnd/onerror, the
      // step keeps moving after the estimate + pad
      const watchdog = Math.max(utter.durationEstimateMs + SENTENCE_PAD_MS, 6000);
      setTimeout(() => {
        if (stale()) { finish(); return; }
        if (!started) {
          // never started (engine swallowed onstart): show the caption anyway
          handlers.onSentence(span);
          handlers.onProgress(span.start);
        }
        devLog(`run=${runId} sentence[${i}] watchdog fired`);
        finish();
      }, watchdog);
      utter.play();
    });
    utter.stop();
  }
  if (!stale()) handlers.onDone();
}
