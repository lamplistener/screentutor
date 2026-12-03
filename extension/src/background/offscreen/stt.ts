// ScreenTutor offscreen STT host (@manifestops lane, brief section 11).
// SpeechRecognition lives here instead of a content script so the microphone
// permission is granted once for the extension origin rather than prompting
// per website. Push-to-talk: content sends STT_START (via the SW), the
// final transcript comes back as STT_RESULT, failures as STT_ERROR. The SW
// relays both to the tab that started the session.

interface SRAlternative { transcript: string; confidence: number }
interface SRResult { isFinal: boolean; length: number; readonly [index: number]: SRAlternative }
interface SRResultList { length: number; readonly [index: number]: SRResult }
interface SREvent { resultIndex: number; results: SRResultList }
interface SRErrorEvent { error: string }

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: SRErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type SRCtor = new () => SpeechRecognitionLike;

const SR: SRCtor | undefined =
  ((globalThis as Record<string, unknown>).SpeechRecognition as SRCtor | undefined) ??
  ((globalThis as Record<string, unknown>).webkitSpeechRecognition as SRCtor | undefined);

let recognition: SpeechRecognitionLike | null = null;

function report(message: Record<string, unknown>): void {
  chrome.runtime.sendMessage(message).catch(() => {});
}

function stopListening(): void {
  if (!recognition) return;
  try { recognition.stop(); } catch { /* already stopped */ }
  recognition = null;
}

function startListening(): void {
  stopListening();
  if (!SR) {
    report({ type: 'STT_ERROR', error: 'SpeechRecognition is unavailable in this Chrome build.' });
    return;
  }
  const rec = new SR();
  rec.lang = navigator.language || 'en-US';
  rec.continuous = false;
  rec.interimResults = true;
  rec.onresult = (e: SREvent) => {
    let finalText = '';
    let interimText = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const result = e.results[i];
      const text = result[0]?.transcript ?? '';
      if (result.isFinal) finalText += text;
      else interimText += text;
    }
    if (finalText.trim()) {
      report({ type: 'STT_RESULT', transcript: finalText.trim().slice(0, 500), isFinal: true });
    } else if (interimText.trim()) {
      report({ type: 'STT_RESULT', transcript: interimText.trim().slice(0, 500), isFinal: false });
    }
  };
  rec.onerror = (e: SRErrorEvent) => {
    report({ type: 'STT_ERROR', error: 'Voice input error: ' + String(e.error || 'unknown').slice(0, 120) });
    recognition = null;
  };
  rec.onend = () => { recognition = null; };
  try {
    rec.start();
    recognition = rec;
  } catch (err) {
    recognition = null;
    report({ type: 'STT_ERROR', error: 'Could not start voice input: ' + String((err as Error).message || err).slice(0, 120) });
  }
}

chrome.runtime.onMessage.addListener((raw: unknown) => {
  const type = (raw as { type?: string } | null)?.type;
  if (type === 'STT_START') startListening();
  else if (type === 'STT_STOP') stopListening();
  return false;
});
