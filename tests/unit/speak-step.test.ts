// The ONE-STRING contract: the caption set at each sentence's onstart must
// equal EXACTLY the text given to the TTS engine (utterance.text). Also:
// the cue mapping, the stale-run drops, and the sentence splitting.
import { describe, it, expect } from 'vitest';
import { splitSentences, speakStep, type SpeakEngine } from '../../extension/src/content/voice/speakStep';
import type { TtsUtterance } from '../../extension/src/content/voice/tts';

/** Captures what the engine was asked to speak and what the caption showed. */
function makeEngine() {
  const spoken: string[] = [];
  const captionsAtStart: Array<{ utterance: string; caption: string }> = [];
  let next: ((u: { text: string }) => TtsUtterance | null) | null = null;
  const engine: SpeakEngine = {
    getUtterance: async (text) => {
      spoken.push(text);
      const factory = next;
      if (!factory) return null;
      const u = factory({ text });
      return u;
    }
  };
  return { engine, spoken, captionsAtStart, setFactory: (f: typeof next) => { next = f; } };
}

function fakeUtterance(text: string, opts: { boundaries?: number[]; autoStart?: boolean } = {}): TtsUtterance {
  const startCbs: Array<() => void> = [];
  const boundaryCbs: Array<(c: number) => void> = [];
  const endCbs: Array<() => void> = [];
  return {
    durationEstimateMs: 2000,
    play() {
      if (opts.autoStart !== false) startCbs.forEach((cb) => cb());
      for (const at of opts.boundaries || []) boundaryCbs.forEach((cb) => cb(at));
      endCbs.forEach((cb) => cb());
    },
    stop() { /* noop */ },
    onstart(cb) { startCbs.push(cb); },
    onBoundary(cb) { boundaryCbs.push(cb); },
    onEnd(cb) { endCbs.push(cb); }
  };
}

describe('splitSentences', () => {
  it('splits on . ! ? and keeps char spans aligned with the original', () => {
    const spoken = 'First one. Second one! Third?';
    const spans = splitSentences(spoken);
    expect(spans.map((s) => s.text)).toEqual(['First one.', 'Second one!', 'Third?']);
    for (const s of spans) expect(spoken.slice(s.start, s.end).trim()).toBe(s.text);
  });
  it('never returns empty for non-empty input', () => {
    expect(splitSentences('just words here')).toHaveLength(1);
    expect(splitSentences('')).toHaveLength(0);
  });
});

describe('speakStep — the one-string contract', () => {
  it('caption === utterance.text for EVERY sentence (item 8)', async () => {
    const spoken = 'First sentence here. Second one follows! Third and final.';
    const { engine, spoken: asked, captionsAtStart } = makeEngine();
    engine.getUtterance = async (text) => {
      asked.push(text);
      return fakeUtterance(text);
    };
    const captions: string[] = [];
    await speakStep(engine, spoken, 1, () => false, {
      onProgress: () => { /* noop */ },
      onSentence: (span) => {
        captions.push(span.text);
        // the caption MUST be exactly the text the engine speaks
        captionsAtStart.push({ utterance: asked[asked.length - 1], caption: span.text });
      },
      onWord: () => { /* noop */ },
      onDone: () => { /* noop */ }
    });
    expect(captions).toEqual(['First sentence here.', 'Second one follows!', 'Third and final.']);
    for (const pair of captionsAtStart) expect(pair.caption).toBe(pair.utterance);
    expect(asked).toEqual(['First sentence here.', 'Second one follows!', 'Third and final.']);
  });

  it('no-TTS fallback still sets the caption to the exact sentence text', async () => {
    const { engine } = makeEngine(); // getUtterance returns null
    const captions: string[] = [];
    await speakStep(engine, 'Only one sentence.', 1, () => false, {
      onProgress: () => { /* noop */ },
      onSentence: (span) => captions.push(span.text),
      onWord: () => { /* noop */ },
      onDone: () => { /* noop */ }
    });
    expect(captions).toEqual(['Only one sentence.']);
  });

  it('stale run: nothing speaks and nothing is captioned (runId, item 5)', async () => {
    const spoken: string[] = [];
    const captions: string[] = [];
    const { engine } = makeEngine();
    engine.getUtterance = async (text) => { spoken.push(text); return fakeUtterance(text); };
    await speakStep(engine, 'Sentence one. Sentence two.', 7, () => true, {
      onProgress: () => { /* noop */ },
      onSentence: (span) => captions.push(span.text),
      onWord: () => { /* noop */ },
      onDone: () => { /* noop */ }
    });
    expect(spoken).toEqual([]);
    expect(captions).toEqual([]);
  });

  it('cue progress fires in char order (item 3 mapping shape)', async () => {
    const spoken = 'Draw the arrow now. Then highlight the phrase.';
    const { engine } = makeEngine();
    engine.getUtterance = async (text) => fakeUtterance(text);
    const progress: number[] = [];
    await speakStep(engine, spoken, 1, () => false, {
      onProgress: (ci) => progress.push(ci),
      onSentence: () => { /* noop */ },
      onWord: () => { /* noop */ },
      onDone: () => { /* noop */ }
    });
    // the first sentence's start lands before the second's (monotonic)
    expect(progress.length).toBeGreaterThanOrEqual(2);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    // a cue at 'highlight the phrase' would fire only after that char index
    const cueAt = spoken.indexOf('highlight the phrase');
    expect(progress.some((p) => p <= cueAt)).toBe(true);
  });
});
