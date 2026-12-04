// TTS provider layer (section 11): the cloud voice (SW proxies /tts, returns
// base64 audio via TTS_REPLY) with local speechSynthesis as the fallback, both
// behind one interface so the player never knows which is active. Caption sync
// comes from real boundary events when the engine provides them (local), and
// is estimated against the audio clock when it does not (cloud).
import { TtsReply } from '../../shared/messages';

export interface TtsUtterance {
  /** Start playback. Never throws. */
  play(): void;
  /** Stop immediately (interruption). Never throws. */
  stop(): void;
  /** Speech actually started (caption set here — one clock). */
  onstart(cb: () => void): void;
  /** Speech reached this char index of the utterance text (real word
   * boundaries when the engine provides them, an audio-clock estimate when
   * it does not). */
  onBoundary(cb: (charIndex: number) => void): void;
  /** Playback finished (end, error, or the engine gave up). */
  onEnd(cb: () => void): void;
  /** Best-known duration in ms before playback starts (real audio duration
   * when the engine exposes it, an estimate otherwise). */
  readonly durationEstimateMs: number;
}

export interface TtsProvider {
  readonly name: string;
  /** Synthesize; null means "unavailable, fall back". Never throws. */
  synthesize(text: string, stepIndex: number): Promise<TtsUtterance | null>;
}

let preferredVoiceURI: string | null = null;

/** Options-page voice picker (chrome.storage voiceURI). */
export function setPreferredVoice(uri: string | null): void {
  preferredVoiceURI = uri || null;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length || 1;
}

/* ---------- cloud voice (SW /tts proxy) ---------- */

class CloudTtsProvider implements TtsProvider {
  readonly name = 'cloud';

  async synthesize(text: string, stepIndex: number): Promise<TtsUtterance | null> {
    let reply: unknown;
    try {
      reply = await chrome.runtime.sendMessage({
        type: 'TTS_SPEAK',
        text: text.slice(0, 1200),
        stepIndex
      });
    } catch {
      return null; // SW unreachable — fall back
    }
    const parsed = TtsReply.safeParse(reply);
    if (!parsed.success || !parsed.data.ok || !parsed.data.audioBase64) return null;
    const audio = new Audio(
      'data:' + (parsed.data.mimeType || 'audio/mpeg') + ';base64,' + parsed.data.audioBase64
    );
    const total = wordCount(text);
    let endFired = false;
    const fireEnd = (cb: () => void) => {
      if (endFired) return;
      endFired = true;
      cb();
    };
    const utterance: TtsUtterance = {
      durationEstimateMs: (Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : Math.max(2.4, total * 0.3)) * 1000,
      play() {
        try {
          void audio.play().catch(() => {});
        } catch {
          /* already playing/failed */
        }
      },
      stop() {
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          /* noop */
        }
      },
      onstart(cb) {
        let fired = false;
        const fire = () => { if (!fired) { fired = true; cb(); } };
        audio.addEventListener('playing', fire);
        // some engines skip 'playing' — the first clock tick also counts
        audio.addEventListener('timeupdate', fire);
      },
      onBoundary(cb) {
        // no word boundaries on HTMLAudioElement — estimate from the clock,
        // WEIGHTED by word length (uniform timing lagged and skipped: long
        // words take longer to say than short ones). Each word fires exactly
        // one boundary when its time window starts — stable, no jumps. The
        // callback is the word's CHAR offset (the universal boundary shape).
        const words = text.split(/\s+/).filter(Boolean);
        const weights = words.map((w) => w.length + 1.5);
        const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
        const cum: number[] = [];
        let acc = 0;
        for (const w of weights) { acc += w; cum.push(acc); }
        // the char offset of each word's start (whitespace-normalized scan)
        const charStarts: number[] = [];
        let ci = 0;
        for (const w of words) {
          const at = text.indexOf(w, ci);
          charStarts.push(at >= 0 ? at : ci);
          ci = (at >= 0 ? at : ci) + w.length;
        }
        let lastSpoken = -1;
        audio.addEventListener('timeupdate', () => {
          const d = audio.duration;
          if (!(d > 0)) return;
          // the audio's fractional position -> the word whose cumulative
          // weight window contains it (weighted, not uniform)
          const f = (audio.currentTime / d) * totalWeight;
          let idx = words.length - 1;
          for (let i = 0; i < words.length; i++) {
            if (f < cum[i]) { idx = i; break; }
          }
          if (idx > lastSpoken) {
            lastSpoken = idx;
            cb(charStarts[idx] ?? 0);
          }
        });
      },
      onEnd(cb) {
        audio.addEventListener('ended', () => fireEnd(cb));
        audio.addEventListener('error', () => fireEnd(cb));
      }
    };
    return utterance;
  }
}

/* ---------- local speechSynthesis fallback ---------- */

/** Pick a local voice: the user's stored pick, else a localService English
 * voice (built-in, no network, reliable boundaries), else any English voice,
 * else the engine default. */
function pickLocalVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  if (preferredVoiceURI) {
    const pick = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (pick) return pick;
  }
  const english = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
  const localEnglish = english.filter((v) => v.localService);
  if (localEnglish.length) {
    // prefer natural-sounding common defaults over robotic minis
    return (
      localEnglish.find((v) => /natural|neural|google|premium|enhanced/i.test(v.name)) ||
      localEnglish.find((v) => /female|samantha|zira|aria|jenny/i.test(v.name)) ||
      localEnglish[0]
    );
  }
  return english[0] || voices[0];
}

class LocalTtsProvider implements TtsProvider {
  readonly name = 'local';

  synthesize(text: string, _stepIndex: number): Promise<TtsUtterance | null> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve(null);
        return;
      }
      try {
        const u = new SpeechSynthesisUtterance(text);
        const voice = pickLocalVoice();
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        }
        const total = wordCount(text);
        let endFired = false;
        const fireEnd = (cb: () => void) => {
          if (endFired) return;
          endFired = true;
          cb();
        };
        resolve({
          // local engines rarely expose duration — estimate from word count
          durationEstimateMs: Math.max(2400, total * 300),
          play() {
            try {
              window.speechSynthesis.cancel(); // clear any stale queue
              window.speechSynthesis.speak(u);
            } catch {
              /* noop */
            }
          },
          stop() {
            try {
              window.speechSynthesis.cancel();
            } catch {
              /* noop */
            }
          },
          onstart(cb) {
            u.onstart = () => cb();
          },
          onBoundary(cb) {
            u.onboundary = (event) => cb(event.charIndex);
          },
          onEnd(cb) {
            u.onend = () => fireEnd(cb);
            u.onerror = () => fireEnd(cb);
          }
        });
      } catch {
        resolve(null);
      }
    });
  }
}

/** Cloud first, local fallback — the composite never throws. */
class CompositeTtsProvider implements TtsProvider {
  readonly name = 'composite';
  private cloud = new CloudTtsProvider();
  private local = new LocalTtsProvider();

  async synthesize(text: string, stepIndex: number): Promise<TtsUtterance | null> {
    const cloud = await this.cloud.synthesize(text, stepIndex).catch(() => null);
    if (cloud) return cloud;
    return this.local.synthesize(text, stepIndex).catch(() => null);
  }
}

export function createTtsProvider(): TtsProvider {
  return new CompositeTtsProvider();
}
