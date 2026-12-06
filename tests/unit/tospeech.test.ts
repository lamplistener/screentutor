// The proxy-side pronunciation dictionary: symbols/numbers become speakable
// words BEFORE forwarding — the client never rewrites text (one string).
import { describe, it, expect } from 'vitest';
import { toSpeech } from '../../extension/src/shared/tospeech';

describe('toSpeech (the pronunciation dictionary lives at the proxy)', () => {
  it('expands small integers to words', () => {
    expect(toSpeech('We check item 12.')).toBe('We check item twelve.');
    expect(toSpeech('found in 3 checks')).toBe('found in three checks');
    expect(toSpeech('roughly 100 items')).toBe('roughly a hundred items');
  });
  it('expands math symbols', () => {
    expect(toSpeech('x <= y')).toBe('x less than or equal to y');
    expect(toSpeech('12 < 23')).toBe('twelve less than twenty-three');
    expect(toSpeech('2 + 2 = 4')).toBe('two + two equals four');
    expect(toSpeech('50% of the list')).toBe('fifty percent of the list');
  });
  it('rewrites complexity notation', () => {
    expect(toSpeech('It runs in O(log n) time.')).toBe('It runs in order log n time.');
    expect(toSpeech('O(n^2) is slow')).toBe('order n squared is slow');
  });
  it('is safe on already-speakable text (idempotent-ish)', () => {
    const s = 'We cut the search area in half every single time.';
    expect(toSpeech(s)).toBe(s);
  });
  it('keeps the cue and spoken mappings consistent (cue substrings survive)', () => {
    // the SAME normalization applies to spoken and cue so a cue taken verbatim
    // from the pre-normalization spoken still matches post-normalization text
    const raw = 'We check the middle: 12 is less than 23.';
    const norm = toSpeech(raw);
    const cue = toSpeech('12 is less than 23');
    expect(norm.toLowerCase()).toContain(cue.toLowerCase());
  });
});
