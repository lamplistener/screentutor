// Fuzzy text search (section 8.3) — the PURE half of the textMatch anchor:
// normalized exact matching with a typo-tolerant fallback. All offsets are
// indices INTO THE NORMALIZED haystack; the DOM Range building lives in
// anchor.ts and maps these back to nodes via the same normalization.
// DOM-free and unit-tested (tests/unit/pagemap.textsearch.test.ts).

/** Lowercase, collapse ALL runs of whitespace (spaces, newlines, tabs) to a
 * single space, trim the ends. */
export function normalizeText(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

export interface TextMatch {
  /** Inclusive start offset in the NORMALIZED haystack. */
  start: number;
  /** Exclusive end offset in the NORMALIZED haystack. */
  end: number;
  /** 1 for an exact normalized match, < 1 for fuzzy. */
  score: number;
}

/** Levenshtein distance, early-abandoned once it provably exceeds `max`. */
function boundedLevenshtein(a: string, b: string, max: number): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > max) return max + 1;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > max) return max + 1; // cannot recover below the threshold
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[n];
}

function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i <= s.length - 3; i++) out.add(s.slice(i, i + 3));
  return out;
}

/**
 * Find `needle` in the (already normalized) `haystack`.
 * - exact normalized match -> { start, end, score: 1 }
 * - fuzzy fallback tolerates small typos ("maxamal" ~ "maximal") and still
 *   returns offsets into the normalized haystack
 * - null for an empty needle, a needle longer than the haystack, or no
 *   plausible match.
 */
export function findText(haystack: string, needle: string): TextMatch | null {
  if (!needle) return null;
  if (needle.length > haystack.length) return null;
  const exact = haystack.indexOf(needle);
  if (exact >= 0) return { start: exact, end: exact + needle.length, score: 1 };

  const L = needle.length;
  const maxDist = Math.max(1, Math.floor(L * 0.45));
  const needleGrams = trigrams(needle);
  let best = maxDist + 1;
  let bestStart = -1;
  for (let start = 0; start + L <= haystack.length; start++) {
    const window = haystack.substr(start, L);
    // trigram prefilter: windows sharing no trigram with the needle cannot be
    // a near match — skip the DP for them
    let shared = 0;
    for (let i = 0; i <= L - 3; i++) {
      if (needleGrams.has(window.substr(i, 3))) { shared++; break; }
    }
    if (shared === 0 && start % 4 !== 0) continue; // sample sparse no-trigram windows
    const d = boundedLevenshtein(window, needle, best > maxDist ? maxDist : best);
    if (d < best) {
      best = d;
      bestStart = start;
      if (best === 0) break;
    }
  }
  if (bestStart < 0 || best > maxDist) return null;
  const score = 1 - best / L;
  if (score < 0.55) return null;
  return { start: bestStart, end: bestStart + L, score };
}
