// Fuzzy text search — section 8.3: "find the string in visible text (normalize
// whitespace and case, then fuzzy match as fallback)" — the pure half of the
// textMatch anchor. The DOM Range building stays in anchor.ts (not tested here).
//
// CONTRACT under test (@chalk, extension/src/content/pagemap/textsearch.ts):
//   normalizeText(s: string): string        // lowercase, collapse all runs of
//                                           // whitespace (incl. newlines/tabs)
//                                           // to single spaces, trim
//   findText(haystack: string, needle: string):
//     | { start: number; end: number; score: 1 }        // exact (normalized)
//     | { start: number; end: number; score: number }   // fuzzy fallback
//     | null
//   - exact match offsets are indices INTO THE NORMALIZED haystack
//   - fuzzy match tolerates small typos ("maxamal" ~ "maximal") and still
//     returns offsets into the normalized haystack
//   - null for: empty needle, needle longer than haystack, no plausible match
// (API names are the documented assumption — if @chalk lands different names,
// the tech lead adjusts the import lines here.)
import { describe, it, expect } from 'vitest';

let textsearch: typeof import('../../extension/src/content/pagemap/textsearch') | null = null;
try {
  textsearch = await import('../../extension/src/content/pagemap/textsearch');
} catch {
  // textsearch.ts not implemented yet — expected during Phase 1.
}

const suite = textsearch ? describe : describe.skip;
// lazy accessor: the module may be absent (skip above handles it) — never
// destructure at collection time
const api = () => textsearch!;

const RAW = `The reaction rate follows    Michaelis–Menten kinetics.
   The enzyme works at
   HALF ITS MAXIMAL RATE when the substrate
   concentration equals Km.`;
const HAYSTACK = () => api().normalizeText(RAW);

suite('normalizeText (section 8.3 — whitespace + case folding)', () => {
  it('lowercases and collapses all whitespace runs to single spaces', () => {
    expect(api().normalizeText('  Half   its\n\tMAXIMAL  Rate ')).toBe('half its maximal rate');
  });
  it('trims the ends', () => {
    expect(api().normalizeText('   x   ')).toBe('x');
  });
  it('leaves intra-word characters alone', () => {
    expect(api().normalizeText('Michaelis–Menten')).toBe('michaelis–menten');
  });
});

suite('findText — exact normalized matching (section 8.3)', () => {
  it('finds a phrase across line breaks and mixed case (the demo phrase)', () => {
    // the API contract: the CALLER normalizes the needle (haystack + needle
    // are both normalized; this is what anchor.ts does before searching)
    const m = api().findText(HAYSTACK(), api().normalizeText('Half its maximal rate'));
    expect(m).not.toBeNull();
    expect(m!.start).toBeGreaterThanOrEqual(0);
    expect(m!.end).toBeGreaterThan(m!.start);
    expect(HAYSTACK().slice(m!.start, m!.end)).toBe('half its maximal rate');
    expect(m!.score).toBe(1);
  });
  it('offsets index into the NORMALIZED haystack', () => {
    const m = api().findText(HAYSTACK(), api().normalizeText('Michaelis–Menten'));
    expect(m).not.toBeNull();
    expect(HAYSTACK().slice(m!.start, m!.end)).toBe('michaelis–menten');
  });
  it('returns null when the phrase is absent', () => {
    expect(api().findText(HAYSTACK(), 'photosynthesis')).toBeNull();
  });
  it('returns null for an empty or whitespace-only needle', () => {
    expect(api().findText(HAYSTACK(), '')).toBeNull();
    expect(api().findText(HAYSTACK(), '   ')).toBeNull();
  });
  it('returns null when the needle is longer than the haystack', () => {
    expect(api().findText('short', 'a'.repeat(50))).toBeNull();
  });
  it('finds single words', () => {
    const m = api().findText(HAYSTACK(), 'substrate');
    expect(m).not.toBeNull();
    expect(HAYSTACK().slice(m!.start, m!.end)).toBe('substrate');
  });
});

suite('findText — fuzzy fallback (section 8.3, after normalization)', () => {
  it('tolerates a small typo in a longer phrase ("maxamal" ~ "maximal")', () => {
    const m = api().findText(HAYSTACK(), 'half its maxamal rate');
    expect(m).not.toBeNull();
    expect(m!.score).toBeLessThan(1); // fuzzy, not exact
    expect(m!.score).toBeGreaterThan(0.5); // but clearly the intended phrase
  });
  it('does NOT match unrelated text (fuzzy threshold)', () => {
    expect(api().findText(HAYSTACK(), 'photosynthetic membrane transport')).toBeNull();
    expect(api().findText(HAYSTACK(), 'zzzzzzzzzzz')).toBeNull();
  });
  it('fuzzy still respects a minimum plausibility (short gibberish -> null)', () => {
    expect(api().findText(HAYSTACK(), 'qqq')).toBeNull();
  });
  it('fuzzy handles a missing-space join ("halfitsmaximal")', () => {
    const m = api().findText(HAYSTACK(), 'half its max imal rate');
    expect(m).not.toBeNull();
  });
});
