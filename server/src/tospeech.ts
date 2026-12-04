// Pronunciation normalization for spoken text — THE pronunciation dictionary
// lives HERE (the proxy), not the client: normalize spoken and every
// action.cue before forwarding, so the client never rewrites text and the
// caption always equals what the TTS reads (one string, one clock).
//
// The prompt already teaches the model to write speakable text; this is the
// safety net for symbols and numbers that slip through.

const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight',
  'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen',
  'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'
];

const ONE_TO_NINETYNINE = (n: number): string => {
  if (n <= 20) return NUMBER_WORDS[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  const tensWord = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'][tens];
  return ones ? tensWord + '-' + NUMBER_WORDS[ones] : tensWord;
};

/** Expand integers up to 9999 to words (years/prices like 2024 read digit-ish
 * are fine left alone — this handles the small counts a lesson actually says). */
function expandNumbers(s: string): string {
  return s.replace(/\d+/g, (m) => {
    const n = parseInt(m, 10);
    if (n <= 20) return NUMBER_WORDS[n];
    if (n < 100) return ONE_TO_NINETYNINE(n);
    if (n === 100) return 'a hundred';
    if (n < 1000) {
      const hundreds = Math.floor(n / 100);
      const rest = n % 100;
      return NUMBER_WORDS[hundreds] + ' hundred' + (rest ? ' and ' + ONE_TO_NINETYNINE(rest) : '');
    }
    if (n === 1000) return 'a thousand';
    if (n < 10000) {
      const thousands = Math.floor(n / 1000);
      const rest = n % 1000;
      return NUMBER_WORDS[thousands] + ' thousand' + (rest ? ' ' + expandNumbers(String(rest)) : '');
    }
    return m; // too big — leave for the engine
  });
}

/** Symbol/abbreviation expansions, longest-first so compound matches win. */
const SYMBOLS: Array<[RegExp, string]> = [
  [/\bO\(([^)]{1,12})\)/g, 'order $1'],
  [/\^2\b/g, ' squared '],
  [/\^/g, ' to the power of '],
  [/<=/g, ' less than or equal to '],
  [/>=/g, ' greater than or equal to '],
  [/!=/g, ' not equal to '],
  [/===/g, ' is exactly '],
  [/==/g, ' equals '],
  [/[=]/g, ' equals '],
  [/=>/g, ' gives '],
  [/<</g, ' much less than '],
  [/>>/g, ' much greater than '],
  [/</g, ' less than '],
  [/>/g, ' greater than '],
  [/<=/g, ' less than or equal to '],
  [/\*\*/g, ' to the power of '],
  [/\bO\(([^)]{1,12})\)/g, 'order $1'],
  [/\blog₂?\b/gi, 'log'],
  [/\bsqrt\b/gi, 'square root of'],
  [/\bkm\/h\b/gi, 'kilometers per hour'],
  [/\bkm\b/g, 'kilometers'],
  [/\bkg\b/g, 'kilograms'],
  [/°C/g, ' degrees Celsius'],
  [/%/g, ' percent'],
  [/×/g, ' times '],
  [/÷/g, ' divided by '],
  [/≈/g, ' approximately '],
  [/→/g, ' becomes '],
  [/\be\.g\.,?/gi, 'for example,'],
  [/\bi\.e\.,?/gi, 'that is,'],
  [/\betc\./gi, 'and so on']
];

/** Normalize a spoken/cue string for the TTS engine. Idempotent on text the
 * model already wrote speakably (it only touches digits and symbols). */
export function toSpeech(s: string): string {
  let out = s;
  for (const [re, rep] of SYMBOLS) out = out.replace(re, rep);
  out = expandNumbers(out);
  return out.replace(/\s{2,}/g, ' ').trim();
}
